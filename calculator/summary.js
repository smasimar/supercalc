function toFiniteNumber(value) {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'string' && value.trim() === '') {
    return null;
  }

  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function toPositiveNumber(value) {
  const numeric = toFiniteNumber(value);
  return numeric !== null && numeric > 0 ? numeric : null;
}

export function calculateShotsToKill(totalHealth, damagePerCycle) {
  const health = toFiniteNumber(totalHealth);
  const damage = toPositiveNumber(damagePerCycle);

  if (health === null || health < 0 || damage === null) {
    return null;
  }

  return Math.ceil(health / damage);
}

const EPSILON = 1e-9;

function transferUp(value) {
  return value > 0 ? Math.ceil(value - EPSILON) : 0;
}

function sumCycle(cycleHits, pick) {
  return cycleHits.reduce((total, hit) => total + pick(hit) * (hit.count ?? 1), 0);
}

// Shots (firing cycles) to deplete main health when the zone has MainCap.
// Each hit can pass at most the zone's remaining HP to main: ceil(min(part damage, remaining) × ToMain%).
// Once the zone is destroyed it passes nothing; explosions redirected to main (bypassesPart) still count.
function calculateCappedMainShots(mainHealth, zoneHealth, cycleHits) {
  const bypassPerCycle = sumCycle(cycleHits, (hit) => (hit.bypassesPart ? hit.mainDamage : 0));
  const partDamagePerCycle = sumCycle(cycleHits, (hit) => (hit.bypassesPart ? 0 : hit.partDamage));

  let remainingMain = mainHealth;
  let remainingZone = zoneHealth;
  let shots = 0;

  if (partDamagePerCycle > 0) {
    while (remainingZone > 0) {
      shots += 1;
      for (const hit of cycleHits) {
        for (let i = 0; i < (hit.count ?? 1); i += 1) {
          if (hit.bypassesPart) {
            remainingMain -= hit.mainDamage;
          } else if (remainingZone > 0) {
            remainingMain -= transferUp(Math.min(hit.partDamage, remainingZone) * hit.toMainPercent);
            remainingZone -= hit.partDamage;
          }

          if (remainingMain <= 0) {
            return shots;
          }
        }
      }
    }
  }

  return bypassPerCycle > 0 ? shots + Math.ceil(remainingMain / bypassPerCycle) : null;
}

export function buildKillSummary({
  zoneHealth,
  zoneCon,
  enemyMainHealth,
  totalDamagePerCycle,
  totalDamageToMainPerCycle,
  mainCap = false,
  cycleHits = null
}) {
  const normalizedZoneHealth = toFiniteNumber(zoneHealth);
  const normalizedZoneCon = toFiniteNumber(zoneCon) ?? 0;
  const normalizedEnemyMainHealth = toFiniteNumber(enemyMainHealth);

  const zoneShotsToKill = calculateShotsToKill(normalizedZoneHealth, totalDamagePerCycle);
  const zoneShotsToKillWithCon = normalizedZoneCon > 0 && normalizedZoneHealth !== null && normalizedZoneHealth >= 0
    ? calculateShotsToKill(normalizedZoneHealth + normalizedZoneCon, totalDamagePerCycle)
    : null;
  const uncappedMainShotsToKill = calculateShotsToKill(normalizedEnemyMainHealth, totalDamageToMainPerCycle);

  const capApplies = Boolean(mainCap)
    && Array.isArray(cycleHits)
    && normalizedZoneHealth !== null
    && normalizedZoneHealth > 0
    && normalizedEnemyMainHealth !== null
    && normalizedEnemyMainHealth > 0
    && uncappedMainShotsToKill !== null;

  const mainShotsToKill = capApplies
    ? calculateCappedMainShots(normalizedEnemyMainHealth, normalizedZoneHealth, cycleHits)
    : uncappedMainShotsToKill;

  return {
    zoneShotsToKill,
    zoneShotsToKillWithCon,
    mainShotsToKill,
    uncappedMainShotsToKill,
    // True when MainCap is the reason main health cannot be depleted through this zone.
    mainCapped: capApplies && mainShotsToKill === null
  };
}
