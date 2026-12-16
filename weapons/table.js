// table.js — render, grouping, sorting, filters
import { state, savePinnedWeapons, TYPE_ORDER, compareSubtypes } from './data.js';
import { classifyAtkType, atkColorClass, apColorClass, dfColorClass } from '../colors.js';

export function isNumber(v){ return v !== null && v !== '' && !isNaN(Number(v)); }

export function guessNumericColumn(key){
  let cnt = 0, ok = 0;
  for (const g of state.groups) {
    for (const r of g.rows) { cnt++; if (isNumber(r[key])) ok++; if (cnt >= 40) break; }
    if (cnt >= 40) break;
  }
  return ok >= Math.max(3, Math.floor(cnt * 0.6));
}

// The label columns (Type, Subtype, Code, Name, Traits) are shown together in one Weapon column.
export const WEAPON_COLUMN = '__weapon';

export function displayColumns(){
  const k = state.keys;
  // Atk Name is shown under the attack type tag in the Atk Type column.
  // Pellets is shown as "×N" next to the attack type tag.
  const merged = new Set([k.typeKey, k.subKey, k.codeKey, k.nameKey, k.traitsKey, k.atkNameKey, k.pelletsKey].filter(Boolean));
  return [WEAPON_COLUMN, ...state.headers.filter(h => !merged.has(h))];
}

// Short labels for the attack types; the full name is the tooltip.
const ATK_TYPE_SHORT = { projectile: 'PRJ', explosion: 'EXP', beam: 'BEAM', arc: 'ARC', spray: 'SPRAY', melee: 'MELEE' };

export function atkTypeShort(value){
  const v = String(value ?? '').trim();
  return ATK_TYPE_SHORT[v.toLowerCase()] || v.toUpperCase();
}

function renderAttack(type, name, pellets){
  const frag = document.createDocumentFragment();
  const tag = document.createElement('span');
  tag.className = 'atk-tag';
  tag.textContent = atkTypeShort(type);
  if (type) tag.title = String(type);
  frag.appendChild(tag);
  const n = parseInt(pellets, 10);
  if (n > 1) {
    const count = document.createElement('span');
    count.className = 'atk-pellets';
    count.textContent = `\u00d7${n}`;
    count.title = `${n} pellets per shot; DMG and DUR are per pellet`;
    frag.appendChild(count);
  }
  if (name) {
    const div = document.createElement('div');
    div.className = 'atk-name';
    div.textContent = String(name);
    div.title = String(name);
    frag.appendChild(div);
  }
  return frag;
}

export function wikiUrlForName(name){
  if (!name) return null;
  const clean = String(name).replace(/\s*\(.*?\)\s*/g, ' ').trim().replace(/\s+/g,' ');
  return `https://helldivers.wiki.gg/wiki/Special:Search/${encodeURIComponent(clean)}`;
}

// Weapon cell: name (wiki link), code · type / subtype, trait tags. Also used by the calculator.
export function renderWeaponCell(group){
  const td = document.createElement('td');
  td.className = 'weapon-cell';
  td.rowSpan = group.rows.length;

  const name = document.createElement('a');
  name.href = wikiUrlForName(group.name); name.target = '_blank'; name.rel = 'noreferrer noopener';
  name.className = 'name-link'; name.textContent = group.name;
  td.appendChild(name);

  const meta = [group.code && group.code !== '-' ? group.code : '', [group.type, group.sub].filter(Boolean).join(' / ')]
    .filter(Boolean).join(' \u00b7 ');
  if (meta) {
    const div = document.createElement('div');
    div.className = 'weapon-meta';
    div.textContent = meta;
    td.appendChild(div);
  }

  if (group.traits?.length) {
    const tags = document.createElement('div');
    tags.className = 'weapon-traits';
    for (const t of group.traits) {
      const tag = document.createElement('span');
      tag.className = 'trait-tag';
      tag.textContent = t;
      tags.appendChild(tag);
    }
    td.appendChild(tags);
  }
  return td;
}

export function groupSortValue(group, key, numeric){
  if (key === state.keys.nameKey) return (group.name || '').toString();
  if (numeric) {
    const vals = group.rows.map(r => Number(r[key])).filter(n => !isNaN(n));
    return vals.length ? Math.max(...vals) : Number.NEGATIVE_INFINITY;
  } else {
    for (const r of group.rows) { const v = r[key]; if (v !== null && v !== undefined && v !== '') return String(v); }
    return '';
  }
}

export function renderTable(){
  const thead = document.getElementById('thead');
  if (!thead) return;
  thead.innerHTML = '';
  const trh = document.createElement('tr');
  
  // Add pin column header
  const pinTh = document.createElement('th');
  pinTh.style.width = '30px';
  pinTh.style.textAlign = 'center';
  pinTh.style.padding = '4px';
  pinTh.title = 'Pin weapon';
  trh.appendChild(pinTh);
  
  displayColumns().forEach(col => {
    // The Weapon column sorts by name
    const h = col === WEAPON_COLUMN ? state.keys.nameKey : col;
    const th = document.createElement('th');
    th.textContent = col === WEAPON_COLUMN ? 'Weapon' : (col === state.keys.atkTypeKey ? 'Attack' : col);
    th.title = `Sort by ${th.textContent}`;
    
    // Add sort indicator if this column is being sorted
    if (state.sortKey === h) {
      th.classList.add(state.sortDir === 'asc' ? 'sort-asc' : 'sort-desc');
    }
    
    th.addEventListener('click', () => { 
      if (state.sortKey === h) { 
        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc'; 
      } else { 
        state.sortKey = h; 
        state.sortDir = 'asc'; 
      } 
      renderTable(); // Re-render to update sort indicators
    });
    trh.appendChild(th);
  });
  thead.appendChild(trh);
  sortAndRenderBody();
}

export function sortAndRenderBody(){
  const tbody = document.getElementById('tbody');
  if (!tbody) return;
  tbody.innerHTML = '';
  const source = state.filterActive ? state.filteredGroups : state.groups;
  let ordered = [...source];

  // Separate pinned and unpinned weapons
  const pinned = ordered.filter(g => state.pinnedWeapons.has(g.name));
  const unpinned = ordered.filter(g => !state.pinnedWeapons.has(g.name));

  // Sort each group separately
  const sortGroups = (groups) => {
    if (!state.sortKey) return groups;
    const numeric = guessNumericColumn(state.sortKey);
    return groups.sort((a, b) => {
      const va = groupSortValue(a, state.sortKey, numeric);
      const vb = groupSortValue(b, state.sortKey, numeric);
      if (numeric) return state.sortDir === 'asc' ? (va - vb) : (vb - va);
      return state.sortDir === 'asc' ? String(va).localeCompare(String(vb)) : String(vb).localeCompare(String(va));
    });
  };

  ordered = [...sortGroups(pinned), ...sortGroups(unpinned)];

  ordered.forEach((g) => {
    g.rows.forEach((r, idx) => {
      const tr = document.createElement('tr');
      if (idx === 0) tr.classList.add('group-start');
      
      // Pin button and weapon cell: first row of each group, spanning all its attack rows
      if (idx === 0) {
        const pinTd = document.createElement('td');
        pinTd.className = 'pin-cell';
        pinTd.rowSpan = g.rows.length;
        const pinBtn = document.createElement('button');
        pinBtn.type = 'button';
        const isPinned = state.pinnedWeapons.has(g.name);
        pinBtn.className = 'pin-btn' + (isPinned ? ' pinned' : '');
        pinBtn.title = isPinned ? 'Unpin weapon' : 'Pin weapon';
        
        pinBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (state.pinnedWeapons.has(g.name)) {
            state.pinnedWeapons.delete(g.name);
          } else {
            state.pinnedWeapons.add(g.name);
          }
          savePinnedWeapons();
          applyFilters();
          renderTable();
        });
        
        pinTd.appendChild(pinBtn);
        tr.appendChild(pinTd);
        tr.appendChild(renderWeaponCell(g));
      }
      
      displayColumns().forEach(h => {
        if (h === WEAPON_COLUMN) return;
        tr.appendChild(renderWeaponValueCell(h, r));
      });
      tbody.appendChild(tr);
    });
  });
}

// One value cell of an attack row (Attack, RPM, DMG, DUR, AP, ...) with its colors.
// Also used by the calculator.
export function renderWeaponValueCell(h, r){
        const atkClass = classifyAtkType(r, state.keys.atkTypeKey);
        const td = document.createElement('td');
        let v = r[h];

        const hl = h.toLowerCase();
        const isDamage = /^(damage|dmg)$/.test(hl);
        const isDuration = /^(dur|duration)$/.test(hl);
        if ((isDamage || isDuration) && atkClass) {
          const cls = atkColorClass(atkClass);
          if (cls) td.classList.add(cls);
        }

        if (state.keys.apKey && h === state.keys.apKey) td.classList.add(apColorClass(v));
        else if (!state.keys.apKey && (hl === 'ap' || (hl.includes('armor') && hl.includes('pen')))) td.classList.add(apColorClass(v));

        if (state.keys.atkTypeKey && h === state.keys.atkTypeKey) {
          const cls = atkColorClass(atkClass);
          if (cls) td.classList.add(cls);
          td.classList.add('atk-cell');
          td.appendChild(renderAttack(v, state.keys.atkNameKey ? r[state.keys.atkNameKey] : '',
            state.keys.pelletsKey ? r[state.keys.pelletsKey] : ''));
          return td;
        }

        if (hl === 'df') {
          const dfCls = dfColorClass(v);
          if (dfCls) td.classList.add(dfCls);
        }

        // Atk Name coloring + truncate (same color scheme as Atk Type/DMG/DUR)
        if (state.keys.atkNameKey && h === state.keys.atkNameKey) {
          const cls = atkColorClass(atkClass);
          if (cls) td.classList.add(cls);
          td.classList.add('trunc');          // <-- enables ellipsis
          if (v != null) td.title = String(v); // tooltip shows full value
        }

        if (isNumber(v)) { const n = Number(v); v = Number.isInteger(n) ? n.toString() : n.toFixed(3).replace(/\.0+$/, ''); }
        td.textContent = (v === null || v === undefined) ? '' : v;
        return td;
}

/**
 * Evaluate a search query with OR (|) and AND (&) operators.
 * Default behavior (space-separated) is AND.
 * AND has higher precedence than OR (binds tighter).
 * 
 * Examples:
 * - "rifle" -> matches if "rifle" is found
 * - "rifle pistol" -> matches if both "rifle" AND "pistol" are found
 * - "rifle | pistol" -> matches if "rifle" OR "pistol" is found
 * - "rifle & pistol" -> matches if both "rifle" AND "pistol" are found
 * - "rifle | pistol & grenade" -> matches if ("rifle" OR "pistol") AND "grenade"
 * 
 * Note: searchText is already lowercase from the index, query is converted to lowercase for matching
 */
function evaluateSearchQuery(query, searchText) {
  if (!query || !searchText) return false;
  
  const qLower = query.toLowerCase().trim();
  if (!qLower) return false;
  
  // Handle AND operators (&) first (higher precedence) - split by &, all parts must match
  if (qLower.includes('&')) {
    const andParts = qLower.split('&').map(part => part.trim()).filter(part => part.length > 0);
    // All AND parts must match
    return andParts.every(part => evaluateSearchQuery(part, searchText));
  }
  
  // Handle OR operators (|) - split by |, each part is evaluated separately
  if (qLower.includes('|')) {
    const orParts = qLower.split('|').map(part => part.trim()).filter(part => part.length > 0);
    // At least one OR part must match
    return orParts.some(part => evaluateSearchQuery(part, searchText));
  }
  
  // Default: space-separated words are AND (all must match)
  const words = qLower.split(/\s+/).filter(word => word.length > 0);
  return words.every(word => searchText.includes(word));
}

export function applyFilters(){
  const typeContainer = document.getElementById('typeFilters');
  const subContainer  = document.getElementById('subFilters');
  const traitContainer = document.getElementById('traitFilters');
  const activeTypes = typeContainer ? Array.from(typeContainer.querySelectorAll('.chip.active')).map(b => b.dataset.val) : [];
  const activeSubs  = subContainer  ? Array.from(subContainer.querySelectorAll('.chip.active')).map(b => b.dataset.val)  : [];

  const activeTraits = traitContainer ? Array.from(traitContainer.querySelectorAll('.chip.active')).map(b => b.dataset.val) : [];
  const traitMatchAll = document.querySelector('#traitMode .chip.active')?.dataset.val !== 'any';
  const apRange = getApRange();

  const typeFilterActive = !!(typeContainer && activeTypes.length);
  const subFilterActive  = !!(subContainer  && activeSubs.length);
  const traitFilterActive = !!(traitContainer && activeTraits.length);
  const apFilterActive = !!apRange;
  const hasSearch = state.searchQuery.length > 0;

  // Get pinned weapons (always included regardless of filters)
  const pinnedGroups = state.groups.filter(g => state.pinnedWeapons.has(g.name));

  if (!typeFilterActive && !subFilterActive && !traitFilterActive && !apFilterActive && !hasSearch) {
    state.filterActive = false; 
    state.filteredGroups = [];
    sortAndRenderBody(); 
    return;
  }

  const q = state.searchQuery;
  
  // Use pre-indexed data for much faster filtering
  let filteredGroups = state.groups;
  
  // Apply type filter using index
  if (typeFilterActive) {
    const typeGroups = new Set();
    for (const type of activeTypes) {
      const groups = state.typeIndex.get(type);
      if (groups) {
        for (const group of groups) {
          typeGroups.add(group);
        }
      }
    }
    filteredGroups = filteredGroups.filter(g => typeGroups.has(g));
  }
  
  // Apply sub filter using index
  if (subFilterActive) {
    const subGroups = new Set();
    for (const sub of activeSubs) {
      const groups = state.subIndex.get(sub);
      if (groups) {
        for (const group of groups) {
          subGroups.add(group);
        }
      }
    }
    filteredGroups = filteredGroups.filter(g => subGroups.has(g));
  }

  // Apply trait filter: all selected traits (AND) or any of them (OR)
  if (traitFilterActive) {
    const sets = activeTraits.map(t => state.traitIndex.get(t) || new Set());
    filteredGroups = filteredGroups.filter(g => traitMatchAll ? sets.every(s => s.has(g)) : sets.some(s => s.has(g)));
  }

  // Apply AP filter: the weapon has at least one attack with AP in the range
  if (apFilterActive) {
    filteredGroups = filteredGroups.filter(g => groupHasApInRange(g, apRange.min, apRange.max));
  }
  
  // Apply search filter using pre-built search index
  if (hasSearch) {
    filteredGroups = filteredGroups.filter(g => {
      const searchText = state.searchIndex.get(g);
      if (!searchText) return false;
      
      return evaluateSearchQuery(q, searchText);
    });
  }

  // Merge filtered groups with pinned groups (pinned weapons always visible)
  const filteredSet = new Set(filteredGroups);
  pinnedGroups.forEach(pinned => filteredSet.add(pinned));
  
  state.filteredGroups = Array.from(filteredSet);
  state.filterActive = true; 
  sortAndRenderBody();
}

export function buildTypeFilters(){
  const el = document.getElementById('typeFilters'); if (!el) return;
  const present = new Set();
  for (const g of state.groups) { const t = (g.type || '').toString().trim(); if (t) present.add(t.toLowerCase()); }
  const orderedDesired = TYPE_ORDER.map(t => t.toLowerCase());
  const defaults = new Set(['primary']);
  el.innerHTML = '';
  orderedDesired.forEach(t => {
    if (!present.has(t)) return;
    const chip = document.createElement('button'); chip.type = 'button';
    chip.className = 'chip' + (defaults.has(t) ? ' active' : '');
    chip.textContent = t.charAt(0).toUpperCase() + t.slice(1);
    chip.dataset.val = t;
    chip.addEventListener('click', () => { chip.classList.toggle('active'); applyFilters(); });
    el.appendChild(chip);
  });
  applyFilters();
}

export function buildSubFilters(){
  const el = document.getElementById('subFilters'); if (!el) return;
  const subs = new Map();
  for (const g of state.groups) { const s = (g.sub || '').toString().trim(); if (s) subs.set(s.toLowerCase(), s); }
  const ordered = Array.from(subs.values()).sort(compareSubtypes);
  el.innerHTML = '';
  ordered.forEach(s => {
    const chip = document.createElement('button'); chip.type = 'button';
    chip.className = 'chip'; // inactive by default
    chip.textContent = s;
    chip.dataset.val = s.toLowerCase();
    chip.addEventListener('click', () => { chip.classList.toggle('active'); applyFilters(); });
    el.appendChild(chip);
  });
  applyFilters();
}

export function buildTraitFilters(){
  const el = document.getElementById('traitFilters'); if (!el) return;
  const traits = new Map();
  for (const g of state.groups) { for (const t of g.traits) traits.set(t.toLowerCase(), t); }
  const ordered = Array.from(traits.values()).sort((a, b) => a.localeCompare(b));
  el.innerHTML = '';
  ordered.forEach(t => {
    const chip = document.createElement('button'); chip.type = 'button';
    chip.className = 'chip'; // inactive by default
    chip.textContent = t;
    chip.dataset.val = t.toLowerCase();
    chip.addEventListener('click', () => { chip.classList.toggle('active'); applyFilters(); });
    el.appendChild(chip);
  });

  const mode = document.getElementById('traitMode');
  if (mode) {
    mode.querySelectorAll('.chip').forEach(chip => {
      chip.addEventListener('click', () => {
        mode.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c === chip));
        applyFilters();
      });
    });
  }
  applyFilters();
}

// AP range filter. Returns null when the range covers every AP value (no filter).
function getApRange(){
  const minEl = document.getElementById('apMin');
  const maxEl = document.getElementById('apMax');
  if (!minEl || !maxEl) return null;
  const min = Number(minEl.value), max = Number(maxEl.value);
  if (min <= Number(minEl.min) && max >= Number(maxEl.max)) return null;
  return { min, max };
}

export function groupHasApInRange(group, min, max){
  const key = state.keys.apKey;
  if (!key) return true;
  return group.rows.some(r => isNumber(r[key]) && Number(r[key]) >= min && Number(r[key]) <= max);
}

export function updateApRangeLabel(){
  const minEl = document.getElementById('apMin');
  const maxEl = document.getElementById('apMax');
  const label = document.getElementById('apRangeValue');
  if (minEl && maxEl && label) label.textContent = `${minEl.value} \u2013 ${maxEl.value}`;
}

export function buildApFilter(){
  const minEl = document.getElementById('apMin');
  const maxEl = document.getElementById('apMax');
  if (!minEl || !maxEl) return;
  let top = 0;
  const key = state.keys.apKey;
  if (key) { for (const r of state.rows) { if (isNumber(r[key])) top = Math.max(top, Number(r[key])); } }
  for (const el of [minEl, maxEl]) el.max = String(top || 10);
  minEl.value = minEl.min;
  maxEl.value = maxEl.max;
  // Keep min <= max; the moved handle stops at the other one.
  minEl.addEventListener('input', () => {
    if (Number(minEl.value) > Number(maxEl.value)) minEl.value = maxEl.value;
    updateApRangeLabel(); applyFilters();
  });
  maxEl.addEventListener('input', () => {
    if (Number(maxEl.value) < Number(minEl.value)) maxEl.value = minEl.value;
    updateApRangeLabel(); applyFilters();
  });
  updateApRangeLabel();
  applyFilters();
}
