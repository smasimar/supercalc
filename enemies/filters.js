// enemies/filters.js — enemy search and filter controls
import { enemyState, SIZE_ORDER, unitMatchesQuery } from './data.js';
import { updateFilterCounts } from '../filter-collapse.js';
import { decorateTag, createIcon, sizeIconSrc } from './tags.js';
import { renderEnemyTable, toggleAllUnits } from './table.js';
import { debounce } from '../utils.js';

// Faction/Subfaction picker: a faction with active subfaction chips keeps only the units of
// those subfactions; a faction with only its faction chip active keeps all its units.
// Units of the selected factions are added together.
// The Enemy Data tab and the calculator each have their own picker (container).
export function selectedFactionUnits(container = document.getElementById('enemyFactionFilters')) {
  if (!container) return null;
  const units = new Set();
  let any = false;
  for (const block of container.querySelectorAll('.faction-block')) {
    const faction = block.dataset.faction;
    const subs = Array.from(block.querySelectorAll('.chip.subfaction-chip.active')).map(b => b.dataset.val);
    const factionActive = !!block.querySelector('.chip.faction-chip.active');
    if (subs.length) {
      any = true;
      subs.forEach(sub => (enemyState.subfactionIndex.get(sub) || [])
        .filter(u => u.faction === faction).forEach(u => units.add(u)));
    } else if (factionActive) {
      any = true;
      (enemyState.factionIndex.get(faction) || []).forEach(u => units.add(u));
    }
  }
  return any ? units : null;
}

export function applyEnemyFilters() {
  const factionUnits = selectedFactionUnits();
  const activeSizes = activeChipValues('enemySizeFilters');
  const hasSearch = enemyState.searchQuery.length > 0;
  
  if (!factionUnits && !activeSizes.length && !hasSearch) {
    enemyState.filterActive = false;
    enemyState.filteredUnits = [];
    renderEnemyTable();
    return;
  }
  
  const q = enemyState.searchQuery;
  let filteredUnits = enemyState.units;
  
  if (factionUnits) filteredUnits = filteredUnits.filter(u => factionUnits.has(u));

  // Size filter: the unit has any of the selected sizes
  if (activeSizes.length) filteredUnits = filteredUnits.filter(u => activeSizes.includes(u.size));

  // Apply search filter using pre-built search index
  if (hasSearch) {
    filteredUnits = filteredUnits.filter(u => unitMatchesQuery(u, q));
  }
  
  enemyState.filteredUnits = filteredUnits;
  enemyState.filterActive = true;
  renderEnemyTable();
}

function activeChipValues(id) {
  return activeChipValuesIn(document.getElementById(id));
}

function activeChipValuesIn(el) {
  return el ? Array.from(el.querySelectorAll('.chip.active')).map(b => b.dataset.val) : [];
}

// Filter of a faction picker and a size picker: a function unit -> true/false, or null when no chip is active
export function chipFilter(factionContainer, sizeContainer) {
  const factionUnits = selectedFactionUnits(factionContainer);
  const sizes = activeChipValuesIn(sizeContainer);
  if (!factionUnits && !sizes.length) return null;
  return (unit) => (!factionUnits || factionUnits.has(unit)) && (!sizes.length || sizes.includes(unit.size));
}

function createChip(value, className, onChange) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = className;
  chip.textContent = value;
  chip.dataset.val = value;
  chip.addEventListener('click', () => {
    chip.classList.toggle('active');
    onChange();
  });
  return chip;
}

// Subfactions of a faction, sorted by name
export function factionSubfactions(faction) {
  return [...enemyState.subfactionIndex.entries()]
    .filter(([, units]) => units.some(u => u.faction === faction))
    .map(([sub]) => sub)
    .sort((a, b) => a.localeCompare(b));
}

// Faction/Subfaction chips (one block per faction) and Size chips; onChange runs after a click
export function buildFactionChips(el, onChange) {
  if (!el) return;
  el.innerHTML = '';
  for (const faction of enemyState.factions) {
    const block = document.createElement('div');
    block.className = 'faction-block';
    block.dataset.faction = faction;
    block.appendChild(decorateTag(createChip(faction, 'chip faction-chip', onChange), faction, faction));
    for (const sub of factionSubfactions(faction)) {
      block.appendChild(decorateTag(createChip(sub, 'chip subfaction-chip', onChange), sub, faction, sub));
    }
    el.appendChild(block);
  }
}

export function buildSizeChips(el, onChange) {
  if (!el) return;
  el.innerHTML = '';
  SIZE_ORDER.filter(s => enemyState.sizeIndex.has(s)).forEach(s => {
    const chip = createChip(s, 'chip size-chip', onChange);
    chip.prepend(createIcon(sizeIconSrc(s)));
    el.appendChild(chip);
  });
}

export function buildEnemyFactionFilters() {
  buildFactionChips(document.getElementById('enemyFactionFilters'), applyEnemyFilters);
  buildSizeChips(document.getElementById('enemySizeFilters'), applyEnemyFilters);
  applyEnemyFilters();
}

// Setup search input
const enemySearchEl = document.getElementById('enemySearch');
if (enemySearchEl) {
  const debouncedApplyEnemyFilters = debounce(() => {
    applyEnemyFilters();
  }, 50); // 50ms debounce (same as weapons search)
  
  enemySearchEl.addEventListener('input', (e) => {
    enemyState.searchQuery = (e.target.value || '').trim().toLowerCase();
    debouncedApplyEnemyFilters();
  });
}

// Expand or collapse the zone rows of every listed unit
const enemyToggleAllEl = document.getElementById('enemyToggleAll');
if (enemyToggleAllEl) enemyToggleAllEl.addEventListener('click', toggleAllUnits);

// Setup reset button
const enemyResetEl = document.getElementById('enemyResetSort');
if (enemyResetEl) {
  enemyResetEl.addEventListener('click', () => {
    // Clear search field
    const searchEl = document.getElementById('enemySearch');
    if (searchEl) {
      searchEl.value = '';
      enemyState.searchQuery = '';
    }
    
    // Uncheck all faction filters
    const factionChips = document.querySelectorAll('#enemyFactionFilters .chip, #enemySizeFilters .chip');
    factionChips.forEach(chip => chip.classList.remove('active'));
    updateFilterCounts();
    
    // Clear sort state
    enemyState.sortKey = null;
    enemyState.sortDir = 'asc';
    
    // Update sort indicators
    const sortableHeaders = document.querySelectorAll('#enemyTable th.sortable');
    sortableHeaders.forEach(h => {
      h.classList.remove('sort-asc', 'sort-desc');
    });
    
    // Reapply filters to reset state
    applyEnemyFilters();
  });
}
