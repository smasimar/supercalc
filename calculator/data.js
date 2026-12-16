// calculator/data.js — calculator state management
import { state as weaponsState, compareTypes, compareSubtypes } from '../weapons/data.js';
import { enemyState } from '../enemies/data.js';
import { getAttackRowKey, getDefaultSelectedAttackKeys, getPreferredZoneIndex } from './compare-utils.js';

const DEFAULT_ENEMY_SORT = {
  key: 'zone_name',
  dir: 'asc',
  groupMode: 'none'
};

function normalizeSlot(slot) {
  return slot === 'B' ? 'B' : 'A';
}

function getWeaponStateKey(slot) {
  return normalizeSlot(slot) === 'B' ? 'weaponB' : 'weaponA';
}

// Pellets per shot of an attack row (shotguns), or null. DMG and DUR in the row are per pellet.
export function attackPellets(row) {
  const n = parseInt(row?.Pellets, 10);
  return Number.isFinite(n) && n > 1 ? n : null;
}

function findAttackRow(weapon, attackKey) {
  return weapon?.rows?.find((row) => getAttackRowKey(row) === attackKey) || null;
}

// Default hits: the full volley for pellet attacks, else 1
function defaultHitCount(weapon, attackKey) {
  return attackPellets(findAttackRow(weapon, attackKey)) || 1;
}

function buildInitialHitCounts(weapon, attackKeys = []) {
  const hitCounts = {};
  attackKeys.forEach((attackKey) => {
    hitCounts[attackKey] = defaultHitCount(weapon, attackKey);
  });
  return hitCounts;
}

export function getAttackPellets(slot, attackKey) {
  return attackPellets(findAttackRow(calculatorState[getWeaponStateKey(slot)], attackKey));
}

export const calculatorState = {
  mode: 'single',
  compareView: 'focused',
  overviewScope: 'All',
  diffDisplayMode: 'absolute',
  weaponA: null,
  weaponB: null,
  selectedEnemy: null,
  selectedZoneIndex: null,
  selectedAttackKeys: {
    A: [],
    B: []
  },
  attackHitCounts: {
    A: {},
    B: {}
  },
  enemySort: { ...DEFAULT_ENEMY_SORT }
};

export function getWeaponOptions() {
  if (!weaponsState.groups) {
    return [];
  }

  return weaponsState.groups
    .map((group) => ({
      id: group.name,
      name: group.name,
      type: group.type,
      sub: group.sub,
      traits: group.traits || [],
      code: group.code,
      rows: group.rows
    }))
    .sort((a, b) => compareTypes(a.type, b.type)
      || compareSubtypes(a.sub, b.sub)
      || (a.code || '').localeCompare(b.code || ''));
}

export function getEnemyOptions() {
  return enemyState.units || [];
}

export function getOverviewScopeOptions() {
  return ['All', ...(enemyState.factions || [])];
}

export function getWeaponForSlot(slot = 'A') {
  return calculatorState[getWeaponStateKey(slot)] || null;
}

export function getActiveWeaponSlots() {
  return calculatorState.mode === 'compare' ? ['A', 'B'] : ['A'];
}

export function setCalculatorMode(mode) {
  calculatorState.mode = mode === 'compare' ? 'compare' : 'single';
  if (calculatorState.mode !== 'compare') {
    calculatorState.compareView = 'focused';
  }
}

export function setCompareView(view) {
  calculatorState.compareView = view === 'overview' ? 'overview' : 'focused';
}

export function setOverviewScope(scope) {
  calculatorState.overviewScope = scope || 'All';
}

export function setDiffDisplayMode(mode) {
  calculatorState.diffDisplayMode = mode === 'percent' ? 'percent' : 'absolute';
}

export function setSelectedWeapon(slot, weapon) {
  const normalizedSlot = normalizeSlot(slot);
  calculatorState[getWeaponStateKey(normalizedSlot)] = weapon || null;
  calculatorState.selectedAttackKeys[normalizedSlot] = getDefaultSelectedAttackKeys(weapon);
  calculatorState.attackHitCounts[normalizedSlot] = buildInitialHitCounts(
    weapon,
    calculatorState.selectedAttackKeys[normalizedSlot]
  );
}

export function getSelectedAttackKeys(slot = 'A') {
  return [...calculatorState.selectedAttackKeys[normalizeSlot(slot)]];
}

export function setSelectedAttack(slot, attackKey, checked) {
  const normalizedSlot = normalizeSlot(slot);
  const selectedKeys = calculatorState.selectedAttackKeys[normalizedSlot];
  const existingIndex = selectedKeys.indexOf(attackKey);

  if (checked) {
    if (existingIndex === -1) {
      selectedKeys.push(attackKey);
    }

    if (calculatorState.attackHitCounts[normalizedSlot][attackKey] === undefined) {
      calculatorState.attackHitCounts[normalizedSlot][attackKey] =
        defaultHitCount(calculatorState[getWeaponStateKey(normalizedSlot)], attackKey);
    }
    return;
  }

  if (existingIndex !== -1) {
    selectedKeys.splice(existingIndex, 1);
  }

  delete calculatorState.attackHitCounts[normalizedSlot][attackKey];
}

export function toggleSelectedAttack(slot, attackKey) {
  const normalizedSlot = normalizeSlot(slot);
  const isSelected = calculatorState.selectedAttackKeys[normalizedSlot].includes(attackKey);
  setSelectedAttack(normalizedSlot, attackKey, !isSelected);
}

export function getSelectedAttacks(slot = 'A') {
  const weapon = getWeaponForSlot(slot);
  if (!weapon?.rows) {
    return [];
  }

  const selectedKeySet = new Set(getSelectedAttackKeys(slot));
  return weapon.rows.filter((row) => selectedKeySet.has(getAttackRowKey(row)));
}

export function getAttackHitCounts(slot = 'A', selectedAttacks = getSelectedAttacks(slot)) {
  const normalizedSlot = normalizeSlot(slot);
  return selectedAttacks.map((attack) => {
    const attackKey = getAttackRowKey(attack);
    return calculatorState.attackHitCounts[normalizedSlot][attackKey] ?? 1;
  });
}

export function adjustAttackHitCount(slot, attackKey, delta) {
  const normalizedSlot = normalizeSlot(slot);
  const currentValue = calculatorState.attackHitCounts[normalizedSlot][attackKey] ?? 1;
  // 0 hits: the attack misses (e.g. the projectile misses, its explosion hits).
  // Pellet attacks: at most the pellets of one shot.
  const max = getAttackPellets(normalizedSlot, attackKey) || Infinity;
  const nextValue = Math.min(max, Math.max(0, currentValue + delta));
  calculatorState.attackHitCounts[normalizedSlot][attackKey] = nextValue;
  return nextValue;
}

export function setSelectedEnemy(enemy) {
  calculatorState.selectedEnemy = enemy || null;
  calculatorState.selectedZoneIndex = getPreferredZoneIndex(enemy);
  if (enemy) {
    calculatorState.compareView = 'focused';
  }
}

export function setSelectedZoneIndex(zoneIndex) {
  if (!Number.isInteger(zoneIndex) || zoneIndex < 0) {
    calculatorState.selectedZoneIndex = null;
    return;
  }

  calculatorState.selectedZoneIndex = zoneIndex;
}

export function getSelectedZone() {
  if (!calculatorState.selectedEnemy?.zones) {
    return null;
  }

  return calculatorState.selectedEnemy.zones[calculatorState.selectedZoneIndex] || null;
}

export function toggleEnemySort(sortKey) {
  if (calculatorState.enemySort.key === sortKey) {
    calculatorState.enemySort.dir = calculatorState.enemySort.dir === 'asc' ? 'desc' : 'asc';
    return;
  }

  calculatorState.enemySort.key = sortKey;
  calculatorState.enemySort.dir = 'asc';
}

export function setEnemyGroupMode(groupMode) {
  calculatorState.enemySort.groupMode = groupMode === 'outcome' ? 'outcome' : 'none';
}

export function resetEnemySort() {
  calculatorState.enemySort = { ...DEFAULT_ENEMY_SORT };
}
