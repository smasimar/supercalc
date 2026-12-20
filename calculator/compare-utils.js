// calculator/compare-utils.js — zone metrics, sorting, overview and hall of fame for any number of weapons
import { getMainZone, getZoneDisplayedShots, getZoneOutcomeKind, summarizeZoneDamage } from './zone-damage.js';

const ATTACK_KEY_FIELDS = ['Atk Type', 'Atk Name', 'DMG', 'DUR', 'AP', 'DF', 'ST', 'PF'];
const OUTCOME_GROUP_ORDER = {
  fatal: 0,
  main: 1,
  limb: 2,
  utility: 3,
  none: 4
};
const SHOTS_SORT_PREFIX = 'shots:';

function normalizeText(value) {
  return String(value ?? '').trim().toLowerCase();
}

function getPinnedZoneOrderValue(row) {
  return normalizeText(row?.zone?.zone_name) === 'main' ? 0 : 1;
}

function toFiniteNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function isNullishSortValue(value) {
  return value === null || value === undefined || value === '';
}

function compareNullableValues(a, b, direction = 'asc') {
  const aMissing = isNullishSortValue(a);
  const bMissing = isNullishSortValue(b);

  if (aMissing && bMissing) {
    return 0;
  }

  if (aMissing) {
    return 1;
  }

  if (bMissing) {
    return -1;
  }

  let comparison = 0;
  if (typeof a === 'string' || typeof b === 'string') {
    comparison = String(a).localeCompare(String(b), undefined, {
      numeric: true,
      sensitivity: 'base'
    });
  } else if (a > b) {
    comparison = 1;
  } else if (a < b) {
    comparison = -1;
  }

  return direction === 'desc' ? -comparison : comparison;
}

// Sort key of the Shots column of one weapon slot
export function shotsSortKey(slotId) {
  return `${SHOTS_SORT_PREFIX}${slotId}`;
}

export function getShotsSortSlot(sortKey) {
  return typeof sortKey === 'string' && sortKey.startsWith(SHOTS_SORT_PREFIX)
    ? sortKey.slice(SHOTS_SORT_PREFIX.length)
    : null;
}

function summarizeZoneForSlot({ zone, mainZone, enemyMainHealth, weapon, selectedAttacks = [], hitCounts = [] }) {
  const zoneSummary = summarizeZoneDamage({
    zone,
    mainZone,
    enemyMainHealth,
    selectedAttacks,
    hitCounts
  });
  const outcomeKind = getZoneOutcomeKind({
    zone,
    totalDamagePerCycle: zoneSummary?.totalDamagePerCycle || 0,
    totalDamageToMainPerCycle: zoneSummary?.totalDamageToMainPerCycle || 0,
    killSummary: zoneSummary?.killSummary
  });

  return {
    weapon,
    selectedAttackCount: selectedAttacks.length,
    zoneSummary,
    outcomeKind,
    // The selection hurts this zone or, through it, main health (e.g. explosions redirected to main).
    damagesZone: (zoneSummary?.totalDamagePerCycle || 0) > 0 || (zoneSummary?.totalDamageToMainPerCycle || 0) > 0,
    shotsToKill: getZoneDisplayedShots(outcomeKind, zoneSummary?.killSummary),
    mainCapped: zoneSummary?.killSummary?.mainCapped ?? false
  };
}

export function getAttackRowKey(row) {
  return ATTACK_KEY_FIELDS
    .map((field) => `${field}:${String(row?.[field] ?? '')}`)
    .join('|');
}

export function getDefaultSelectedAttackKeys(weapon) {
  if (!weapon?.rows || weapon.rows.length !== 1) {
    return [];
  }

  return [getAttackRowKey(weapon.rows[0])];
}

export function getPreferredZoneIndex(enemy) {
  if (!enemy?.zones || enemy.zones.length === 0) {
    return null;
  }

  const headIndex = enemy.zones.findIndex((zone) => normalizeText(zone?.zone_name).includes('head'));
  if (headIndex >= 0) {
    return headIndex;
  }

  const fatalIndex = enemy.zones.findIndex((zone) => Boolean(zone?.IsFatal));
  if (fatalIndex >= 0) {
    return fatalIndex;
  }

  const mainIndex = enemy.zones.findIndex((zone) => normalizeText(zone?.zone_name) === 'main');
  if (mainIndex >= 0) {
    return mainIndex;
  }

  return 0;
}

// How one weapon does against the best of the other weapons on a zone.
// win: fewer shots than every other weapon (margin: shots fewer than the next best);
// only: the only weapon whose selection damages the zone.
function buildAdvantage(slotId, bySlot, slotIds) {
  const own = bySlot[slotId];
  if (!Number.isFinite(own?.shotsToKill)) {
    return null;
  }

  const others = slotIds.filter((id) => id !== slotId && bySlot[id]?.weapon);
  if (others.length === 0) {
    return null;
  }

  const otherShots = others.map((id) => bySlot[id].shotsToKill).filter(Number.isFinite);
  if (otherShots.length === 0) {
    const anyOtherSelection = others.some((id) => bySlot[id].selectedAttackCount > 0);
    return anyOtherSelection ? { kind: 'only', margin: Number.POSITIVE_INFINITY } : null;
  }

  const margin = Math.min(...otherShots) - own.shotsToKill;
  return margin > 0 ? { kind: 'win', margin } : null;
}

// slots: [{ id, weapon, selectedAttacks, hitCounts }]
export function buildZoneMetrics({
  zone,
  mainZone = null,
  enemyMainHealth,
  slots = []
}) {
  const bySlot = {};
  slots.forEach(({ id, weapon, selectedAttacks = [], hitCounts = [] }) => {
    bySlot[id] = summarizeZoneForSlot({
      zone,
      mainZone,
      enemyMainHealth,
      weapon,
      selectedAttacks,
      hitCounts
    });
  });

  const slotIds = slots.map((slot) => slot.id);
  const finiteShots = slotIds.map((id) => bySlot[id].shotsToKill).filter(Number.isFinite);
  const bestShots = finiteShots.length ? Math.min(...finiteShots) : null;
  // Best: the fewest shots; marked when another weapon needs more shots or has no result
  const bestSlots = bestShots !== null && slotIds.some((id) => bySlot[id].shotsToKill !== bestShots)
    ? slotIds.filter((id) => bySlot[id].shotsToKill === bestShots)
    : [];

  const advantageBySlot = {};
  slotIds.forEach((id) => {
    advantageBySlot[id] = buildAdvantage(id, bySlot, slotIds);
  });

  return { bySlot, bestSlots, advantageBySlot };
}

// Rows of every zone of the given units (the caller filters the units)
export function buildOverviewRows({
  units = [],
  slots = []
}) {
  return units
    .flatMap((unit) => {
      const enemyMainHealth = toFiniteNumber(unit?.health) ?? 0;
      const mainZone = getMainZone(unit?.zones);
      return (unit?.zones || []).map((zone, zoneIndex) => ({
        id: `${unit.faction}::${unit.name}::${zone?.zone_name || ''}::${zoneIndex}`,
        faction: unit.faction,
        enemyName: unit.name,
        unit,
        zone,
        zoneIndex,
        metrics: buildZoneMetrics({
          zone,
          mainZone,
          enemyMainHealth,
          slots
        })
      }));
    });
}

function isLethalHallOfFameRow(row) {
  const zoneName = normalizeText(row?.zone?.zone_name);
  return zoneName === 'main'
    || Boolean(row?.zone?.IsFatal)
    || Object.values(row?.metrics?.bySlot || {}).some((slot) =>
      slot?.outcomeKind === 'fatal' || slot?.outcomeKind === 'main');
}

// For each weapon: the zones where it beats every other weapon by the most shots.
// Lethal zones (Main, fatal parts) first; one zone per enemy and outcome before repeats.
export function buildHallOfFameEntries(rows, {
  slotIds = [],
  limit = 5
} = {}) {
  const result = {};

  slotIds.forEach((slotId) => {
    const rankedEntries = rows
      .map((row) => {
        const advantage = row?.metrics?.advantageBySlot?.[slotId];
        if (!advantage) {
          return null;
        }

        return {
          row,
          slotId,
          advantage,
          isLethal: isLethalHallOfFameRow(row),
          outcomeKind: row.metrics.bySlot[slotId]?.outcomeKind || 'none'
        };
      })
      .filter(Boolean)
      .sort((left, right) => {
        if (left.isLethal !== right.isLethal) {
          return left.isLethal ? -1 : 1;
        }

        if (left.advantage.margin !== right.advantage.margin) {
          return right.advantage.margin - left.advantage.margin;
        }

        return left.row.enemyName.localeCompare(right.row.enemyName)
          || left.row.zoneIndex - right.row.zoneIndex;
      });

    const selectedEntries = [];
    const deferredEntries = [];
    const seenEnemyOutcomeKeys = new Set();

    rankedEntries.forEach((entry) => {
      const enemyOutcomeKey = `${normalizeText(entry.row.enemyName)}::${entry.outcomeKind}`;
      if (seenEnemyOutcomeKeys.has(enemyOutcomeKey)) {
        deferredEntries.push(entry);
        return;
      }

      seenEnemyOutcomeKeys.add(enemyOutcomeKey);
      selectedEntries.push(entry);
    });

    for (const entry of deferredEntries) {
      if (selectedEntries.length >= limit) {
        break;
      }

      selectedEntries.push(entry);
    }

    result[slotId] = selectedEntries.slice(0, limit);
  });

  return result;
}

// Outcome grouping follows the weapon whose Shots column is sorted, else the first weapon
export function getOutcomeGroupingSlot(sortKey, slotIds = []) {
  return getShotsSortSlot(sortKey) || slotIds[0] || null;
}

function getOutcomeGroupValue(row, groupingSlot) {
  const outcomeKind = row?.metrics?.bySlot?.[groupingSlot]?.outcomeKind || 'none';
  return OUTCOME_GROUP_ORDER[outcomeKind] ?? OUTCOME_GROUP_ORDER.none;
}

export function getZoneSortValue(row, sortKey) {
  const shotsSlot = getShotsSortSlot(sortKey);
  if (shotsSlot) {
    return row.metrics?.bySlot?.[shotsSlot]?.shotsToKill ?? null;
  }

  switch (sortKey) {
    case 'faction':
      return normalizeText(row.faction);
    case 'enemy':
      return normalizeText(row.enemyName);
    case 'zone_name':
      // The wiki part name is shown first, so it sorts first
      return normalizeText(row.zone?.wikiPart || row.zone?.zone_name);
    case 'health':
      return toFiniteNumber(row.zone?.health);
    case 'Con':
      return toFiniteNumber(row.zone?.Con);
    case 'Dur%':
      return toFiniteNumber(row.zone?.['Dur%']);
    case 'AV':
      return toFiniteNumber(row.zone?.AV);
    case 'IsFatal':
      return row.zone?.IsFatal ? 1 : (row.zone?.FatalPair ? 0.5 : 0);
    case 'ExTarget':
      return normalizeText(row.zone?.ExTarget);
    case 'ExMult':
      return row.zone?.ExMult === '-' ? null : toFiniteNumber(row.zone?.ExMult);
    case 'ToMain%':
      return toFiniteNumber(row.zone?.['ToMain%']);
    case 'MainCap':
      return row.zone?.MainCap ? 1 : 0;
    default:
      return normalizeText(row.zone?.[sortKey]);
  }
}

export function sortEnemyZoneRows(rows, {
  slotIds = [],
  sortKey = 'zone_name',
  sortDir = 'asc',
  groupMode = 'none',
  pinMain = true
} = {}) {
  const groupingSlot = groupMode === 'outcome'
    ? getOutcomeGroupingSlot(sortKey, slotIds)
    : null;

  const sortedRows = [...rows].sort((left, right) => {
    if (pinMain) {
      const pinnedComparison = getPinnedZoneOrderValue(left) - getPinnedZoneOrderValue(right);
      if (pinnedComparison !== 0) {
        return pinnedComparison;
      }
    }

    if (groupingSlot) {
      const groupComparison = getOutcomeGroupValue(left, groupingSlot) - getOutcomeGroupValue(right, groupingSlot);
      if (groupComparison !== 0) {
        return groupComparison;
      }
    }

    const valueComparison = compareNullableValues(
      getZoneSortValue(left, sortKey),
      getZoneSortValue(right, sortKey),
      sortDir
    );
    if (valueComparison !== 0) {
      return valueComparison;
    }

    return left.zoneIndex - right.zoneIndex;
  });

  return sortedRows.map((row, index) => ({
    ...row,
    groupStart: Boolean(groupingSlot) && index > 0
      && getOutcomeGroupValue(sortedRows[index - 1], groupingSlot) !== getOutcomeGroupValue(row, groupingSlot)
  }));
}

// Overview rows grouped by unit: [{ unit, rows }]. The zones of a unit are sorted like the zones of
// one enemy (Main first). Units keep the roster order for the Zone sort; for any other sort a unit
// comes as high as its best zone.
export function groupOverviewRowsByUnit(rows, {
  slotIds = [],
  sortKey = 'zone_name',
  sortDir = 'asc',
  groupMode = 'none'
} = {}) {
  const byUnit = new Map();
  rows.forEach((row) => {
    if (!byUnit.has(row.unit)) byUnit.set(row.unit, []);
    byUnit.get(row.unit).push(row);
  });

  let units = [...byUnit.keys()];
  if (sortKey && sortKey !== 'zone_name') {
    const rank = new Map();
    sortEnemyZoneRows(rows, { slotIds, sortKey, sortDir, groupMode: 'none', pinMain: false })
      .forEach((row, index) => { if (!rank.has(row.unit)) rank.set(row.unit, index); });
    units = units.sort((left, right) => rank.get(left) - rank.get(right));
  }

  return units.map((unit) => ({
    unit,
    rows: sortEnemyZoneRows(byUnit.get(unit), { slotIds, sortKey, sortDir, groupMode, pinMain: true })
  }));
}
