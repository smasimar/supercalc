// calculator/data.js — calculator state management
import { state as weaponsState, compareTypes, compareSubtypes } from '../weapons/data.js';
import { enemyState } from '../enemies/data.js';
import { getAttackRowKey, getDefaultSelectedAttackKeys, getPreferredZoneIndex } from './compare-utils.js';

const DEFAULT_ENEMY_SORT = {
  key: 'zone_name',
  dir: 'asc',
  groupMode: 'none'
};

// Weapons in the calculator: any number, each in a slot with a stable id.
// Slot labels are letters by position (A, B, C, ..., Z, AA, ...).
let nextSlotNumber = 1;

function findSlot(slotId) {
  return calculatorState.weapons.find((slot) => slot.id === slotId) || null;
}

export function slotLabel(slotId) {
  let index = calculatorState.weapons.findIndex((slot) => slot.id === slotId);
  if (index < 0) return '?';
  let label = '';
  do {
    label = String.fromCharCode(65 + (index % 26)) + label;
    index = Math.floor(index / 26) - 1;
  } while (index >= 0);
  return label;
}

export function slotColorIndex(slotId) {
  return Math.max(0, calculatorState.weapons.findIndex((slot) => slot.id === slotId)) % 6;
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

export function getAttackPellets(slotId, attackKey) {
  return attackPellets(findAttackRow(getWeaponForSlot(slotId), attackKey));
}

export const calculatorState = {
  // focused: one enemy; overview: every zone of every enemy that the enemy filter chips keep
  enemyView: 'focused',
  // unit -> true/false from the Faction / Subfaction and Size chips; null keeps every enemy
  overviewFilter: null,
  // Overview units that show all their zones (faction::name)
  overviewExpanded: new Set(),
  // [{ id, weapon, selectedAttackKeys: [], attackHitCounts: { [attackKey]: hits } }]
  weapons: [],
  selectedEnemy: null,
  selectedZoneIndex: null,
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

// Enemies of the Overview: the ones that the enemy filter chips keep
export function getOverviewUnits() {
  const filter = calculatorState.overviewFilter;
  return getEnemyOptions().filter((unit) => !filter || filter(unit));
}

export function getWeaponForSlot(slotId) {
  return findSlot(slotId)?.weapon || null;
}

export function getWeaponSlotIds() {
  return calculatorState.weapons.map((slot) => slot.id);
}

export function findWeaponSlot(weaponName) {
  return calculatorState.weapons.find((slot) => slot.weapon?.name === weaponName)?.id || null;
}

// Add a weapon (once); returns its slot id
export function addWeapon(weapon) {
  if (!weapon) return null;
  const existing = findWeaponSlot(weapon.name);
  if (existing) return existing;
  const selectedAttackKeys = getDefaultSelectedAttackKeys(weapon);
  const slot = {
    id: `w${nextSlotNumber++}`,
    weapon,
    selectedAttackKeys,
    attackHitCounts: buildInitialHitCounts(weapon, selectedAttackKeys)
  };
  calculatorState.weapons.push(slot);
  return slot.id;
}

export function removeWeapon(slotId) {
  calculatorState.weapons = calculatorState.weapons.filter((slot) => slot.id !== slotId);
  if (calculatorState.enemySort.key === `shots:${slotId}`) {
    resetEnemySort();
  }
}

export function clearWeapons() {
  calculatorState.weapons = [];
  resetEnemySort();
}

export function setEnemyView(view) {
  calculatorState.enemyView = view === 'overview' ? 'overview' : 'focused';
}

export function overviewUnitKey(unit) {
  return `${unit?.faction}::${unit?.name}`;
}

export function toggleOverviewUnit(unit) {
  const key = overviewUnitKey(unit);
  if (calculatorState.overviewExpanded.has(key)) calculatorState.overviewExpanded.delete(key);
  else calculatorState.overviewExpanded.add(key);
}

// Expand every listed unit, or collapse them all when all are open
export function toggleAllOverviewUnits(units) {
  const allOpen = units.length > 0 && units.every((unit) => calculatorState.overviewExpanded.has(overviewUnitKey(unit)));
  units.forEach((unit) => {
    if (allOpen) calculatorState.overviewExpanded.delete(overviewUnitKey(unit));
    else calculatorState.overviewExpanded.add(overviewUnitKey(unit));
  });
}

export function setOverviewFilter(filter) {
  calculatorState.overviewFilter = typeof filter === 'function' ? filter : null;
}

export function getSelectedAttackKeys(slotId) {
  return [...(findSlot(slotId)?.selectedAttackKeys || [])];
}

export function setSelectedAttack(slotId, attackKey, checked) {
  const slot = findSlot(slotId);
  if (!slot) return;
  const existingIndex = slot.selectedAttackKeys.indexOf(attackKey);

  if (checked) {
    if (existingIndex === -1) {
      slot.selectedAttackKeys.push(attackKey);
    }

    if (slot.attackHitCounts[attackKey] === undefined) {
      slot.attackHitCounts[attackKey] = defaultHitCount(slot.weapon, attackKey);
    }
    return;
  }

  if (existingIndex !== -1) {
    slot.selectedAttackKeys.splice(existingIndex, 1);
  }

  delete slot.attackHitCounts[attackKey];
}

export function getSelectedAttacks(slotId) {
  const slot = findSlot(slotId);
  if (!slot?.weapon?.rows) {
    return [];
  }

  const selectedKeySet = new Set(slot.selectedAttackKeys);
  return slot.weapon.rows.filter((row) => selectedKeySet.has(getAttackRowKey(row)));
}

export function getAttackHitCounts(slotId, selectedAttacks = getSelectedAttacks(slotId)) {
  const slot = findSlot(slotId);
  return selectedAttacks.map((attack) => slot?.attackHitCounts[getAttackRowKey(attack)] ?? 1);
}

export function adjustAttackHitCount(slotId, attackKey, delta) {
  const slot = findSlot(slotId);
  if (!slot) return 0;
  const currentValue = slot.attackHitCounts[attackKey] ?? 1;
  // 0 hits: the attack misses (e.g. the projectile misses, its explosion hits).
  // Pellet attacks: at most the pellets of one shot.
  const max = getAttackPellets(slotId, attackKey) || Infinity;
  const nextValue = Math.min(max, Math.max(0, currentValue + delta));
  slot.attackHitCounts[attackKey] = nextValue;
  return nextValue;
}

// Inputs of the damage math for every weapon slot
export function getSlotInputs() {
  return calculatorState.weapons.map((slot) => {
    const selectedAttacks = getSelectedAttacks(slot.id);
    return {
      id: slot.id,
      weapon: slot.weapon,
      selectedAttacks,
      hitCounts: getAttackHitCounts(slot.id, selectedAttacks)
    };
  });
}

export function setSelectedEnemy(enemy) {
  calculatorState.selectedEnemy = enemy || null;
  calculatorState.selectedZoneIndex = getPreferredZoneIndex(enemy);
  if (enemy) {
    calculatorState.enemyView = 'focused';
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
