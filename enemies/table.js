// enemies/table.js — enemy table rendering and sorting
import { enemyState, unitKey } from './data.js';
import { decorateTag } from './tags.js';
import { durPercentageColor, armorValueColor, damageMultiplierColor } from '../colors.js';

export function setupEnemyTableSorting() {
  const sortableHeaders = document.querySelectorAll('#enemyTable th.sortable');
  
  sortableHeaders.forEach(header => {
    header.style.cursor = 'pointer';
    header.title = `Sort zones by ${header.textContent}`;
    
    header.addEventListener('click', () => {
      const sortKey = header.dataset.sort;
      
      // Toggle sort direction if clicking the same column
      if (enemyState.sortKey === sortKey) {
        enemyState.sortDir = enemyState.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        enemyState.sortKey = sortKey;
        enemyState.sortDir = 'asc';
      }
      
      // Update visual indicators
      sortableHeaders.forEach(h => {
        h.classList.remove('sort-asc', 'sort-desc');
        if (h.dataset.sort === enemyState.sortKey) {
          h.classList.add(enemyState.sortDir === 'asc' ? 'sort-asc' : 'sort-desc');
        }
      });
      
      // Re-render table with new sorting
      renderEnemyTable();
    });
  });
}

// The zone shown when a unit is collapsed: "Main", or the first zone.
export function mainZone(unit) {
  return unit.zones.find(z => z.zone_name === 'Main') || unit.zones[0] || null;
}

export function sortZones(zones) {
  if (!enemyState.sortKey) return [...zones];
  const key = enemyState.sortKey, dir = enemyState.sortDir === 'asc' ? 1 : -1;
  return [...zones].sort((a, b) => {
    const aVal = a[key], bVal = b[key];
    if (aVal === null || aVal === undefined) return 1;
    if (bVal === null || bVal === undefined) return -1;
    if (typeof aVal === 'number' && typeof bVal === 'number') return (aVal - bVal) * dir;
    return String(aVal).toLowerCase().localeCompare(String(bVal).toLowerCase()) * dir;
  });
}

function pct(value) {
  return `${Math.round(Number(value || 0) * 100)}%`;
}

function muted(td, text) {
  td.textContent = text;
  td.classList.add('cell-muted');
}

function tag(text, cls, title) {
  const span = document.createElement('span');
  span.className = `zone-tag ${cls || ''}`.trim();
  span.textContent = text;
  if (title) span.title = title;
  return span;
}

function renderUnitCell(unit, rowSpan, expanded) {
  const td = document.createElement('td');
  td.className = 'unit-cell';
  td.rowSpan = rowSpan;
  const name = document.createElement('div');
  name.className = 'unit-name';
  if (unit.wikiPage) {
    const link = document.createElement('a');
    link.href = `https://helldivers.wiki.gg/wiki/${encodeURIComponent(unit.wikiPage.replace(/ /g, '_'))}`;
    link.target = '_blank';
    link.rel = 'noreferrer noopener';
    link.className = 'name-link';
    link.textContent = unit.name;
    link.title = `Wiki: ${unit.wikiPage}`;
    link.addEventListener('click', (e) => e.stopPropagation()); // do not toggle the zones
    name.appendChild(link);
  } else {
    name.textContent = unit.name;
  }
  td.appendChild(name);
  const tags = document.createElement('div');
  tags.className = 'unit-tags';
  tags.appendChild(decorateTag(document.createElement('span'), unit.faction, unit.faction));
  (unit.subfactions || []).forEach(sub => {
    tags.appendChild(decorateTag(document.createElement('span'), sub, unit.faction, sub));
  });
  td.appendChild(tags);
  const meta = document.createElement('div');
  meta.className = 'unit-meta';
  meta.textContent = [unit.size, `${unit.zoneCount} zone${unit.zoneCount === 1 ? '' : 's'}`]
    .filter(Boolean).join(' · ');
  td.appendChild(meta);
  if (unit.zoneCount > 1) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'unit-toggle';
    btn.textContent = expanded ? '▾ Hide zones' : '▸ Show zones';
    btn.setAttribute('aria-expanded', String(expanded));
    // The click bubbles to the row, which toggles the zones.
    td.appendChild(btn);
  }
  return td;
}

function appendZoneCells(tr, zone) {
  const zoneTd = document.createElement('td');
  zoneTd.className = 'zone-name';
  zoneTd.textContent = zone.zone_name || '';
  tr.appendChild(zoneTd);

  // Fatal: kills or downs the unit; Pair: only together with its paired zone (e.g. Hulk legs).
  // The zone cells of the row get a light tint of the tag color.
  const fatalTd = document.createElement('td');
  if (zone.IsFatal) {
    fatalTd.appendChild(tag('Fatal', 'tag-fatal'));
    tr.classList.add('row-fatal');
  } else if (zone.FatalPair) {
    fatalTd.appendChild(tag('Pair', 'tag-pair', 'Downs or kills only when its paired zone is also destroyed'));
    tr.classList.add('row-pair');
  }
  tr.appendChild(fatalTd);

  const healthTd = document.createElement('td');
  if (zone.health === -1) muted(healthTd, '-'); else healthTd.textContent = zone.health;
  tr.appendChild(healthTd);

  // AV with the AP color scheme
  const armorTd = document.createElement('td');
  const av = zone.AV || 0;
  armorTd.textContent = av;
  armorTd.style.color = armorValueColor(av);
  tr.appendChild(armorTd);

  const durTd = document.createElement('td');
  const dur = zone['Dur%'] || 0;
  durTd.textContent = pct(dur);
  durTd.style.color = durPercentageColor(dur);
  tr.appendChild(durTd);

  const conTd = document.createElement('td');
  if (!zone.Con) muted(conTd, '-'); else conTd.textContent = zone.Con;
  tr.appendChild(conTd);

  // Explosion: multiplier, and the target of explosion damage (ExTarget)
  const exTd = document.createElement('td');
  if (zone.ExMult === '-' || zone.ExMult === 0 || zone.ExMult === undefined || zone.ExMult === null) {
    exTd.appendChild(tag('Immune', 'tag-immune', 'Takes no explosion damage'));
  } else {
    const value = document.createElement('span');
    value.textContent = pct(zone.ExMult);
    value.style.color = damageMultiplierColor(zone.ExMult);
    exTd.appendChild(value);
  }
  if (zone.ExTarget) {
    const target = document.createElement('span');
    target.className = 'cell-sub';
    target.textContent = ` → ${zone.ExTarget}`;
    target.title = 'ExTarget: where explosion damage goes';
    exTd.appendChild(target);
  }
  tr.appendChild(exTd);

  // To Main: share of damage passed to main health; "cap" when limited by the zone's health
  const toMainTd = document.createElement('td');
  // 0%: nothing reaches main health, shown muted like Con 0
  if (!Number(zone['ToMain%'])) muted(toMainTd, pct(zone['ToMain%']));
  else {
    const value = document.createElement('span');
    value.textContent = pct(zone['ToMain%']);
    value.style.color = damageMultiplierColor(zone['ToMain%']);
    toMainTd.appendChild(value);
  }
  if (zone.MainCap) toMainTd.appendChild(tag('cap', 'tag-cap', "Main health damage is capped by the zone's health"));
  tr.appendChild(toMainTd);
}

function toggleUnit(unit) {
  const key = unitKey(unit);
  if (enemyState.expandedUnits.has(key)) enemyState.expandedUnits.delete(key);
  else enemyState.expandedUnits.add(key);
  renderEnemyTable();
}

export function renderEnemyTable() {
  const tbody = document.getElementById('enemyTableBody');
  if (!tbody) return;

  tbody.innerHTML = '';

  const source = enemyState.filterActive ? enemyState.filteredUnits : enemyState.units;

  for (const unit of source) {
    const expanded = enemyState.expandedUnits.has(unitKey(unit));
    const main = mainZone(unit);
    const zones = expanded ? sortZones(unit.zones) : (main ? [main] : []);
    if (!zones.length) continue;

    zones.forEach((zone, zoneIndex) => {
      const tr = document.createElement('tr');
      // A closed unit opens on a click anywhere in its row.
      // An open unit closes only on a click in its Unit cell, so the zone rows can be read and selected.
      if (unit.zoneCount > 1 && !expanded) {
        tr.classList.add('unit-row-toggle');
        tr.addEventListener('click', () => toggleUnit(unit));
      }
      if (zoneIndex === 0) {
        tr.classList.add('group-start');
        const unitCell = renderUnitCell(unit, zones.length, expanded);
        if (unit.zoneCount > 1 && expanded) {
          unitCell.classList.add('unit-cell-toggle');
          unitCell.addEventListener('click', () => toggleUnit(unit));
        }
        tr.appendChild(unitCell);
      }
      appendZoneCells(tr, zone);
      tbody.appendChild(tr);
    });
  }
  updateToggleAllLabel();
}

export function updateToggleAllLabel() {
  const btn = document.getElementById('enemyToggleAll');
  if (!btn) return;
  const source = enemyState.filterActive ? enemyState.filteredUnits : enemyState.units;
  const allOpen = source.length > 0 && source.every(u => u.zoneCount <= 1 || enemyState.expandedUnits.has(unitKey(u)));
  btn.textContent = allOpen ? 'Collapse all' : 'Expand all';
}

export function toggleAllUnits() {
  const source = enemyState.filterActive ? enemyState.filteredUnits : enemyState.units;
  const allOpen = source.every(u => u.zoneCount <= 1 || enemyState.expandedUnits.has(unitKey(u)));
  for (const u of source) {
    if (allOpen) enemyState.expandedUnits.delete(unitKey(u));
    else enemyState.expandedUnits.add(unitKey(u));
  }
  renderEnemyTable();
}
