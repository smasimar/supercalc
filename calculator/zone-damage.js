import { buildKillSummary } from './summary.js';

// Small tolerance so float noise (e.g. 0.29 * 100 = 28.999999999999996) does not cost a point.
const ROUNDING_EPSILON = 1e-9;

function toNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

// Hits of an attack per cycle: 0 or more (0: the attack misses, e.g. a projectile that misses
// while its explosion still reaches the target)
function toHitCount(value, fallback = 1) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? Math.floor(numeric) : fallback;
}

export function roundDamageDown(value) {
  return value > 0 ? Math.floor(value + ROUNDING_EPSILON) : 0;
}

export function roundTransferUp(value) {
  return value > 0 ? Math.ceil(value - ROUNDING_EPSILON) : 0;
}

export function getArmorMultiplier(ap, av) {
  if (ap < av) {
    return 0;
  }

  return ap === av ? 0.65 : 1.0;
}

export function isMainZone(zone) {
  return String(zone?.zone_name ?? '').trim().toLowerCase() === 'main';
}

export function getMainZone(zones) {
  return Array.isArray(zones) ? zones.find(isMainZone) || null : null;
}

function getExplosionModifier(zone) {
  // "-" (dump value -1), 0 and a missing ExMult all mean the zone takes no explosion damage.
  if (zone?.ExMult === '-' || zone?.ExMult === null || zone?.ExMult === undefined) {
    return 0;
  }

  return toNumber(zone.ExMult, 1.0);
}

// Damage for one hit of one attack against a zone.
//  - Part damage is the blended normal/durable damage × armor factor × explosion factor, rounded down.
//  - Damage passed to main is ceil(part damage × ToMain%) (MainCap is applied per hit in summary.js).
//  - Explosions do not hit parts with ExTarget "Main" (the part is not affected by explosions).
//    The game resolves them through the default zone instead, so they are calculated against the
//    Main zone's armor, durability and ExMult and go straight to main health.
export function calculateAttackAgainstZone(attack, zone, hits = 1, mainZone = null) {
  const attackType = String(attack?.['Atk Type'] || '');
  const isExplosion = attackType.toLowerCase().includes('explosion');
  const fallbackToMain = isExplosion
    && zone?.ExTarget === 'Main'
    && Boolean(mainZone)
    && mainZone !== zone
    && !isMainZone(zone);
  const resolvingZone = fallbackToMain ? mainZone : zone;

  const ap = toNumber(attack?.AP);
  const av = toNumber(resolvingZone?.AV);
  const damageMultiplier = getArmorMultiplier(ap, av);
  const explosionModifier = isExplosion ? getExplosionModifier(resolvingZone) : 1.0;

  const dmg = toNumber(attack?.DMG);
  const dur = toNumber(attack?.DUR);
  const durPercent = toNumber(resolvingZone?.['Dur%']);
  const rawBaseDamage = (dmg * (1 - durPercent)) + (dur * durPercent);
  const unroundedDamage = rawBaseDamage * damageMultiplier * explosionModifier;
  const resolvedDamage = roundDamageDown(unroundedDamage);

  const toMainPercent = fallbackToMain ? 1 : toNumber(zone?.['ToMain%']);
  const damage = fallbackToMain ? 0 : resolvedDamage;
  const damageToMain = fallbackToMain
    ? resolvedDamage
    : roundTransferUp(resolvedDamage * toMainPercent);

  return {
    name: attack?.['Atk Name'] || attack?.Name || 'Unknown',
    damage,
    damageToMain,
    resolvedDamage,
    unroundedDamage,
    dmg,
    dur,
    durPercent,
    ap,
    av,
    damageMultiplier,
    explosionModifier,
    isExplosion,
    fallbackToMain,
    rawBaseDamage,
    toMainPercent,
    exTarget: zone?.ExTarget || '',
    hits: toHitCount(hits)
  };
}

export function buildZoneAttackDetails(zone, selectedAttacks = [], hitCounts = [], mainZone = null) {
  if (!zone || !Array.isArray(selectedAttacks) || selectedAttacks.length === 0) {
    return [];
  }

  return selectedAttacks.map((attack, index) =>
    calculateAttackAgainstZone(attack, zone, hitCounts[index], mainZone)
  );
}

export function summarizeZoneDamage({
  zone,
  enemyMainHealth,
  selectedAttacks = [],
  hitCounts = [],
  mainZone = null
}) {
  if (!zone) {
    return null;
  }

  const attackDetails = buildZoneAttackDetails(zone, selectedAttacks, hitCounts, mainZone);
  let totalDamagePerCycle = 0;
  let totalDamageToMainPerCycle = 0;

  attackDetails.forEach((attack) => {
    totalDamagePerCycle += attack.damage * attack.hits;
    totalDamageToMainPerCycle += attack.damageToMain * attack.hits;
  });

  const zoneHealth = toNumber(zone.health, -1);
  const zoneCon = toNumber(zone.Con);
  const normalizedEnemyMainHealth = toNumber(enemyMainHealth);

  return {
    attackDetails,
    totalDamagePerCycle,
    totalDamageToMainPerCycle,
    zoneHealth,
    zoneCon,
    enemyMainHealth: normalizedEnemyMainHealth,
    hasSelectedAttacks: selectedAttacks.length > 0,
    killSummary: buildKillSummary({
      zoneHealth,
      zoneCon,
      enemyMainHealth: normalizedEnemyMainHealth,
      totalDamagePerCycle,
      totalDamageToMainPerCycle,
      mainCap: Boolean(zone.MainCap),
      cycleHits: attackDetails.map((attack) => ({
        partDamage: attack.damage,
        mainDamage: attack.damageToMain,
        toMainPercent: attack.toMainPercent,
        bypassesPart: attack.fallbackToMain,
        count: attack.hits
      }))
    })
  };
}

export function getZoneOutcomeKind({ zone, totalDamagePerCycle, totalDamageToMainPerCycle, killSummary }) {
  if (!(totalDamagePerCycle > 0)) {
    // Explosions redirected to main can still kill through main health without hurting the part.
    return totalDamageToMainPerCycle > 0 && killSummary?.mainShotsToKill != null ? 'main' : null;
  }

  if (zone?.IsFatal) {
    return 'fatal';
  }

  if (totalDamageToMainPerCycle > 0 && killSummary?.mainShotsToKill !== null) {
    if (
      killSummary?.zoneShotsToKill !== null &&
      killSummary.zoneShotsToKill < killSummary.mainShotsToKill
    ) {
      return 'limb';
    }

    return 'main';
  }

  return 'utility';
}

export function getZoneOutcomeLabel(kind) {
  if (kind === 'fatal') {
    return 'Kill';
  }

  if (kind === 'main') {
    return 'Main';
  }

  if (kind === 'limb') {
    return 'Limb';
  }

  if (kind === 'utility') {
    return 'Part';
  }

  return null;
}

export function getZoneOutcomeDescription(kind) {
  if (kind === 'fatal') {
    return 'Killing this part kills the enemy';
  }

  if (kind === 'main') {
    return 'This path kills through main health';
  }

  if (kind === 'limb') {
    return 'This part can be removed before main would die';
  }

  if (kind === 'utility') {
    return 'This part can be removed, but destroying it does not kill the enemy';
  }

  return null;
}

function minShots(...values) {
  const finite = values.filter((value) => Number.isFinite(value));
  return finite.length > 0 ? Math.min(...finite) : null;
}

// Shots for the outcome this zone gives: the fastest kill for fatal zones
// (zone destroyed or main health depleted), main shots for main kills,
// and zone shots for parts that only break.
export function getZoneDisplayedShots(kind, killSummary) {
  if (!killSummary) {
    return null;
  }

  if (kind === 'fatal') {
    return minShots(killSummary.zoneShotsToKill, killSummary.mainShotsToKill);
  }

  if (kind === 'main') {
    return killSummary.mainShotsToKill;
  }

  if (kind === 'limb' || kind === 'utility') {
    return killSummary.zoneShotsToKill;
  }

  return null;
}
