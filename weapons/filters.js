// weapons/filters.js — search and reset controls
import { state, savePinnedWeapons } from './data.js';
import { applyFilters, sortAndRenderBody, renderTable, updateApRangeLabel } from './table.js';
import { debounce } from '../utils.js';
import { initCollapsibleRows, updateFilterCounts } from '../filter-collapse.js';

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
    updateFilterCounts();
    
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

initCollapsibleRows();
