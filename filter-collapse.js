// filter-collapse.js — collapsible filter rows (Weapon Data and Enemy Data tabs)
// The label button of a ".row.collapsible" hides or shows its chips. The open/closed state is
// kept in localStorage. A closed row shows how many of its chips are active.
const COLLAPSE_STORAGE_KEY = 'weaponFilterCollapsed';

function loadCollapsed() {
  try { return new Set(JSON.parse(localStorage.getItem(COLLAPSE_STORAGE_KEY) || '[]')); } catch { return new Set(); }
}

function saveCollapsed(keys) {
  try { localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify([...keys])); } catch { /* ignore */ }
}

export function updateFilterCount(row) {
  const count = row.querySelector('.filter-count');
  if (!count) return;
  const active = row.querySelectorAll('.chiprow:not(.trait-mode) .chip.active').length;
  count.textContent = row.classList.contains('collapsed') && active ? `(${active})` : '';
}

export function updateFilterCounts() {
  document.querySelectorAll('.filters .row.collapsible').forEach(updateFilterCount);
}

export function initCollapsibleRows() {
  const collapsed = loadCollapsed();
  document.querySelectorAll('.filters .row.collapsible').forEach(row => {
    if (row.dataset.collapseReady) return;
    row.dataset.collapseReady = '1';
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
}
