// calculator/ui.js — calculator UI components
import {
  addWeapon,
  calculatorState,
  clearWeapons,
  findWeaponSlot,
  getEnemyOptions,
  getWeaponOptions,
  removeWeapon,
  setOverviewFilter,
  setEnemyView,
  setSelectedEnemy
} from './data.js';
import { getEnemyDropdownQueryState } from './selector-utils.js';
import { state as weaponsState, weaponMatchesQuery } from '../weapons/data.js';
import { unitMatchesQuery } from '../enemies/data.js';
import { buildFactionChips, buildSizeChips, chipFilter } from '../enemies/filters.js';
import { updateFilterCounts } from '../filter-collapse.js';
import { renderWeaponDetails, renderEnemyDetails } from './rendering.js';
import { renderCalculation } from './calculation.js';

let calculatorSetup = false;
// Callbacks that rebuild open dropdowns after weapon or enemy data arrives.
const dataRefreshHandlers = [];

export function setupCalculator() {
  if (calculatorSetup) {
    return;
  }
  calculatorSetup = true;

  setupWeaponSelector();
  setupEnemySelector();
  document.getElementById('calculator-clear-weapons')?.addEventListener('click', () => {
    clearWeapons();
    renderAll();
  });

  syncPendingSelections();
  renderAll();
}

function renderAll() {
  document.getElementById('calculator-clear-weapons')
    ?.classList.toggle('hidden', calculatorState.weapons.length < 2);
  syncEnemyInputValue();
  renderWeaponDetails();
  renderEnemyDetails();
  renderCalculation();
}

// Weapons and the enemy picked on the Weapon Data and Enemy Data tabs
// (pinned weapons, the last unit opened). They can arrive before the calculator data.
const pendingWeaponNames = new Set();
let pendingEnemy = null;

function weaponOptionByName(name) {
  return getWeaponOptions().find((weapon) => weapon.name === name) || null;
}

function syncPendingSelections() {
  for (const name of [...pendingWeaponNames]) {
    const weapon = weaponOptionByName(name);
    if (weapon) {
      addWeapon(weapon);
      pendingWeaponNames.delete(name);
    }
  }
  if (pendingEnemy) {
    setSelectedEnemy(pendingEnemy);
    pendingEnemy = null;
  }
}

// Pinning a weapon adds it to the calculator; unpinning removes it
let knownPins = new Set();

export function syncCalculatorPins(pinnedNames) {
  const pins = new Set(pinnedNames);
  for (const name of pins) {
    if (!knownPins.has(name)) pendingWeaponNames.add(name);
  }
  for (const name of knownPins) {
    if (pins.has(name)) continue;
    pendingWeaponNames.delete(name);
    const slotId = findWeaponSlot(name);
    if (slotId) removeWeapon(slotId);
  }
  knownPins = pins;
  if (!calculatorSetup) return;
  syncPendingSelections();
  renderAll();
}

// Opening a unit on the Enemy Data tab selects it in the calculator
export function setCalculatorEnemy(unit) {
  pendingEnemy = unit || null;
  if (!calculatorSetup) return;
  syncPendingSelections();
  renderAll();
}

// Call when weapon or enemy data finishes loading.
export function refreshCalculatorData() {
  if (!calculatorSetup) {
    return;
  }

  dataRefreshHandlers.forEach((handler) => handler());
  syncPendingSelections();
  renderAll();
}

function getEnemyInputDisplayValue() {
  if (calculatorState.enemyView === 'overview') {
    return 'Overview';
  }

  return calculatorState.selectedEnemy?.name || '';
}

function syncEnemyInputValue() {
  const enemyInput = document.getElementById('calculator-enemy-input');
  if (enemyInput) {
    enemyInput.value = getEnemyInputDisplayValue();
  }
}

// The weapon search adds the chosen weapon to the calculator
function setupWeaponSelector() {
  const weaponInput = document.getElementById('calculator-weapon-input');
  const weaponDropdown = document.getElementById('calculator-weapon-dropdown');

  if (!weaponInput || !weaponDropdown) {
    console.warn('[calculator] Weapon selector DOM missing');
    return;
  }

  let isOpen = false;

  function populateDropdown(query = '') {
    const options = getWeaponOptions();

    if (!options || options.length === 0) {
      weaponDropdown.innerHTML = '';
      const noResults = document.createElement('div');
      noResults.className = 'dropdown-item';
      noResults.textContent = 'Loading weapon data...';
      weaponDropdown.appendChild(noResults);
      return;
    }

    // Same search as the Weapon Data tab ("|", "&", "apX")
    const groupsByName = new Map(weaponsState.groups.map((group) => [group.name, group]));
    const filteredOptions = query.trim()
      ? options.filter((weapon) => {
        const group = groupsByName.get(weapon.name);
        return group ? weaponMatchesQuery(group, query) : false;
      })
      : options;

    weaponDropdown.innerHTML = '';

    if (filteredOptions.length === 0) {
      const noResults = document.createElement('div');
      noResults.className = 'dropdown-item';
      noResults.textContent = 'No weapons found';
      weaponDropdown.appendChild(noResults);
      return;
    }

    filteredOptions.forEach((weapon) => {
      const item = document.createElement('div');
      item.className = 'dropdown-item';

      const type = weapon.type || '';
      const sub = weapon.sub || '';
      // Stratagems without a code have "-" in the data: show no code
      const code = weapon.code && weapon.code !== '-' ? weapon.code : '';
      const name = weapon.name || '';
      const displayText = `[${type}]${sub ? `[${sub}]` : ''}${[code, name].filter(Boolean).join(' ')}`;

      const added = Boolean(findWeaponSlot(weapon.name));
      item.textContent = displayText;
      if (added) {
        item.classList.add('dropdown-item-added');
        item.title = 'Already in the calculator';
      }
      item.addEventListener('click', () => {
        addWeapon(weapon);
        weaponInput.value = '';
        closeDropdown();
        renderAll();
      });
      weaponDropdown.appendChild(item);
    });
  }

  function openDropdown() {
    isOpen = true;
    weaponDropdown.classList.remove('hidden');
    populateDropdown(weaponInput.value);
  }

  function closeDropdown() {
    isOpen = false;
    weaponDropdown.classList.add('hidden');
  }

  weaponInput.addEventListener('focus', () => {
    if (!isOpen) {
      openDropdown();
    }
  });

  weaponInput.addEventListener('input', (event) => {
    if (!isOpen) {
      openDropdown();
    }

    populateDropdown(event.target.value);
  });

  document.addEventListener('click', (event) => {
    if (!weaponInput.contains(event.target) && !weaponDropdown.contains(event.target)) {
      closeDropdown();
    }
  });

  populateDropdown();

  dataRefreshHandlers.push(() => {
    if (isOpen) {
      populateDropdown(weaponInput.value);
    }
  });
}

function appendDropdownLabel(item, label, hint) {
  item.appendChild(document.createTextNode(`${label} `));
  const hintSpan = document.createElement('span');
  hintSpan.className = 'dropdown-item-hint';
  hintSpan.textContent = hint;
  item.appendChild(hintSpan);
}

function setupEnemySelector() {
  const enemyInput = document.getElementById('calculator-enemy-input');
  const enemyDropdown = document.getElementById('calculator-enemy-dropdown');
  const enemySelector = enemyInput?.parentElement;

  if (!enemyInput || !enemyDropdown || !enemySelector) {
    console.warn('[calculator] Enemy selector DOM missing');
    return;
  }

  const clearButton = document.createElement('button');
  clearButton.className = 'calculator-clear-btn';
  clearButton.textContent = '×';
  clearButton.type = 'button';
  clearButton.addEventListener('click', (event) => {
    event.stopPropagation();
    setEnemyView('focused');
    setSelectedEnemy(null);
    renderAll();
    populateDropdown('');
  });
  enemySelector.appendChild(clearButton);

  let isOpen = false;

  // Faction/Subfaction and Size chips above the enemy search: they filter the dropdown
  const factionChips = document.getElementById('calculator-enemy-faction-filters');
  const sizeChips = document.getElementById('calculator-enemy-size-filters');
  // They also choose the enemies of the Overview
  const onChipChange = () => {
    updateFilterCounts();
    setOverviewFilter(chipFilter(factionChips, sizeChips));
    if (calculatorState.enemyView === 'overview') renderAll();
    if (isOpen) populateDropdown(enemyInput.value);
  };
  function buildChips() {
    if (factionChips && !factionChips.children.length) buildFactionChips(factionChips, onChipChange);
    if (sizeChips && !sizeChips.children.length) buildSizeChips(sizeChips, onChipChange);
  }
  buildChips();

  function populateDropdown(query = '') {
    const passesChips = chipFilter(factionChips, sizeChips);
    const options = getEnemyOptions().filter((enemy) => !passesChips || passesChips(enemy));
    const {
      effectiveQuery,
      showOverviewOption
    } = getEnemyDropdownQueryState(query, {
      enemyView: calculatorState.enemyView
    });

    if (getEnemyOptions().length === 0) {
      enemyDropdown.innerHTML = '';
      const noResults = document.createElement('div');
      noResults.className = 'dropdown-item';
      noResults.textContent = 'Loading enemy data...';
      enemyDropdown.appendChild(noResults);
      return;
    }

    // Same search as the Enemy Data tab (name, faction, subfaction, size, zones; "|", "&")
    const filteredOptions = effectiveQuery
      ? options.filter((enemy) => unitMatchesQuery(enemy, effectiveQuery))
      : options;

    enemyDropdown.innerHTML = '';

    if (showOverviewOption) {
      const overviewItem = document.createElement('div');
      overviewItem.className = 'dropdown-item';
      appendDropdownLabel(overviewItem, 'Overview', '(every enemy the chips keep)');
      overviewItem.addEventListener('click', () => {
        setEnemyView('overview');
        closeDropdown();
        renderAll();
      });
      enemyDropdown.appendChild(overviewItem);
    }

    if (filteredOptions.length === 0 && enemyDropdown.children.length === 0) {
      const noResults = document.createElement('div');
      noResults.className = 'dropdown-item';
      noResults.textContent = 'No enemies found';
      enemyDropdown.appendChild(noResults);
      return;
    }

    filteredOptions.forEach((enemy) => {
      const item = document.createElement('div');
      item.className = 'dropdown-item';
      appendDropdownLabel(item, enemy.name, `(${[enemy.faction, ...(enemy.subfactions || []), enemy.size].filter(Boolean).join(' \u00b7 ')})`);
      item.addEventListener('click', () => {
        setSelectedEnemy(enemy);
        closeDropdown();
        renderAll();
      });
      enemyDropdown.appendChild(item);
    });
  }

  function openDropdown() {
    isOpen = true;
    enemyDropdown.classList.remove('hidden');
    populateDropdown(enemyInput.value);
  }

  function closeDropdown() {
    isOpen = false;
    enemyDropdown.classList.add('hidden');
  }

  enemyInput.addEventListener('focus', () => {
    if (!isOpen) {
      openDropdown();
    }
  });

  enemyInput.addEventListener('input', (event) => {
    if (!isOpen) {
      openDropdown();
    }

    populateDropdown(event.target.value);
  });

  document.addEventListener('click', (event) => {
    // A click on the filter chips keeps the dropdown open (it updates)
    const onChips = factionChips?.contains(event.target) || sizeChips?.contains(event.target);
    if (!onChips && !enemyInput.contains(event.target) && !enemyDropdown.contains(event.target)) {
      closeDropdown();
    }
  });

  populateDropdown();

  dataRefreshHandlers.push(() => {
    buildChips();
    if (isOpen) {
      populateDropdown(enemyInput.value);
    }
  });
}
