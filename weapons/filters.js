// weapons/filters.js — search and reset controls
import { state, savePinnedWeapons } from './data.js';
import { applyFilters, sortAndRenderBody, renderTable, updateApRangeLabel } from './table.js';
import { debounce } from '../utils.js';

const searchEl = document.getElementById('search');
if (searchEl) {
  const debouncedApplyFilters = debounce(() => {
    applyFilters();
  }, 50); // 50ms debounce
  
  searchEl.addEventListener('input', (e) => {
    state.searchQuery = (e.target.value || '').trim();
    debouncedApplyFilters();
  });
}

const resetEl = document.getElementById('resetSort');
if (resetEl) {
  resetEl.addEventListener('click', () => {
    // Clear search field
    const searchEl = document.getElementById('search');
    if (searchEl) {
      searchEl.value = '';
      state.searchQuery = '';
    }
    
    // Uncheck all type filters
    const typeChips = document.querySelectorAll('#typeFilters .chip');
    typeChips.forEach(chip => chip.classList.remove('active'));
    
    // Uncheck all sub filters
    const subChips = document.querySelectorAll('#subFilters .chip');
    subChips.forEach(chip => chip.classList.remove('active'));

    // Uncheck all trait filters
    const traitChips = document.querySelectorAll('#traitFilters .chip');
    traitChips.forEach(chip => chip.classList.remove('active'));

    // Reset the AP range to all values
    const apMin = document.getElementById('apMin');
    const apMax = document.getElementById('apMax');
    if (apMin && apMax) { apMin.value = apMin.min; apMax.value = apMax.max; updateApRangeLabel(); }
    document.querySelectorAll('.filters .row.collapsible').forEach(updateFilterCount);
    
    // Clear sort state
    state.sortKey = null;
    state.sortDir = 'asc';
    
    // Remove sort indicators from headers
    const sortableHeaders = document.querySelectorAll('#weaponsTable th');
    sortableHeaders.forEach(h => {
      h.classList.remove('sort-asc', 'sort-desc');
    });
    
    // Reapply filters to reset state
    applyFilters();
    renderTable();
  });
}

// Clear all pins button
const clearPinsEl = document.getElementById('clearPins');
if (clearPinsEl) {
  clearPinsEl.addEventListener('click', () => {
    state.pinnedWeapons.clear();
    savePinnedWeapons();
    applyFilters();
    renderTable();
  });
}

// Collapsible filter rows. The open/closed state is kept in localStorage.
// A closed row shows how many of its chips are active.
const COLLAPSE_STORAGE_KEY = 'weaponFilterCollapsed';

function loadCollapsed() {
  try { return new Set(JSON.parse(localStorage.getItem(COLLAPSE_STORAGE_KEY) || '[]')); } catch { return new Set(); }
}

function saveCollapsed(keys) {
  try { localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify([...keys])); } catch { /* ignore */ }
}

function updateFilterCount(row) {
  const count = row.querySelector('.filter-count');
  if (!count) return;
  const active = row.querySelectorAll('.chiprow:not(.trait-mode) .chip.active').length;
  count.textContent = row.classList.contains('collapsed') && active ? `(${active})` : '';
}

const collapsed = loadCollapsed();
document.querySelectorAll('.filters .row.collapsible').forEach(row => {
  const key = row.dataset.collapseKey;
  const toggle = row.querySelector('.filter-toggle');
  const setCollapsed = (value) => {
    row.classList.toggle('collapsed', value);
    toggle?.setAttribute('aria-expanded', String(!value));
    updateFilterCount(row);
  };
  setCollapsed(collapsed.has(key));
  toggle?.addEventListener('click', () => {
    const value = !row.classList.contains('collapsed');
    if (value) collapsed.add(key); else collapsed.delete(key);
    saveCollapsed(collapsed);
    setCollapsed(value);
  });
  // Chips are built later and change on click: keep the count current.
  row.addEventListener('click', () => updateFilterCount(row));
});
