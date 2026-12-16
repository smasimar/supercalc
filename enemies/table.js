// enemies/table.js — enemy table rendering and sorting
import { enemyState, unitKey, zoneDisplayName, UNKNOWN_ZONE } from './data.js';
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
  const value = (z) => key === 'zone_name' ? zoneDisplayName(z) : z[key];
  return [...zones].sort((a, b) => {
    const aVal = value(a), bVal = value(b);
    if (aVal === null || aVal === undefined) return 1;
    if (bVal === null || bVal === undefined) return -1;
    if (typeof aVal === 'number' && typeof bVal === 'number') return (aVal - bVal) * dir;
    return String(aVal).toLowerCase().localeCompare(String(bVal).toLowerCase()) * dir;
  });
}

// Merge zones with the same values into one row ("Legs ×2"):
// zones that got the same wiki part when that part has a count ("Legs (2)"), and
// zones whose game names differ only by "left"/"right" (left_arm, right_arm).
// A merged zone keeps the values of the first zone; mergedNames lists the game zone names.
const MERGE_FIELDS = ['health', 'AV', 'Dur%', 'Con', 'IsFatal', 'FatalPair', 'ExMult', 'ExTarget', 'ToMain%', 'MainCap'];
const SIDE_WORD = /(^|_)(left|right)(?=_|$)/gi;

function sideFreeName(name) {
  const base = String(name || '').replace(SIDE_WORD, '$1').replace(/__+/g, '_').replace(/^_|_$/g, '');
  return base !== String(name || '') && base ? base : null;
}

function mergeKey(zone) {
  const values = MERGE_FIELDS.map(f => String(zone[f] ?? '')).join('|');
  if (/\(\d+\)\s*$/.test(zone.wikiPart || '')) return `wiki:${zone.wikiPart}|${values}`;
  if (zone.zone_name === UNKNOWN_ZONE) return null;
  const base = sideFreeName(zone.zone_name);
  return base ? `name:${base}|${values}` : null;
}

export function mergeSideZones(zones) {
  const groups = new Map();
  const out = [];
  for (const zone of zones) {
    const key = mergeKey(zone);
    if (key && groups.has(key)) {
      groups.get(key).mergedNames.push(zone.zone_name);
      continue;
    }
    const entry = key ? { ...zone, mergedNames: [zone.zone_name] } : zone;
    if (key) groups.set(key, entry);
    out.push(entry);
  }
  return out.map(z => {
    if (!z.mergedNames || z.mergedNames.length < 2) {
      if (!z.mergedNames) return z;
      const { mergedNames, ...single } = z;
      return single;
    }
    const base = z.zone_name === UNKNOWN_ZONE ? null : sideFreeName(z.zone_name);
    return base && z.mergedNames.every(n => sideFreeName(n) === base) ? { ...z, zone_name: base } : z;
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

// Unit cell: name (wiki link), faction and subfaction tags, size and zone count.
// Also used by the calculator (without the zones toggle).
export function renderUnitCell(unit, rowSpan, expanded, { toggle = true } = {}) {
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
  if (toggle && unit.zoneCount > 1) {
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

// Zone picture popup: the wiki anatomy pictures of the zone, shown on hover over the zone name
let zonePreview = null;

function getZonePreview() {
  if (!zonePreview) {
    zonePreview = document.createElement('div');
    zonePreview.className = 'zone-preview';
    zonePreview.hidden = true;
    document.body.appendChild(zonePreview);
  }
  return zonePreview;
}

function placeZonePreview(event) {
  const el = getZonePreview();
  const pad = 14;
  const { innerWidth: w, innerHeight: h } = window;
  const rect = el.getBoundingClientRect();
  let x = event.clientX + pad;
  let y = event.clientY + pad;
  if (x + rect.width > w - 4) x = Math.max(4, event.clientX - rect.width - pad);
  if (y + rect.height > h - 4) y = Math.max(4, h - rect.height - 4);
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
}

function showZonePreview(event, unit, info) {
  const el = getZonePreview();
  el.textContent = '';
  const title = document.createElement('div');
  title.className = 'zone-preview-title';
  title.textContent = `${unit.name} \u2014 ${info.part}`;
  el.appendChild(title);
  const pics = document.createElement('div');
  pics.className = 'zone-preview-images';
  info.images.forEach(path => {
    const img = document.createElement('img');
    img.src = enemyState.zoneImageBase + path;
    img.alt = info.part;
    img.loading = 'eager';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('load', () => placeZonePreview(event));
    pics.appendChild(img);
  });
  el.appendChild(pics);
  const credit = document.createElement('div');
  credit.className = 'zone-preview-credit';
  credit.textContent = 'Picture: Helldivers Wiki';
  el.appendChild(credit);
  el.hidden = false;
  placeZonePreview(event);
}

export function hideZonePreview() {
  if (zonePreview) zonePreview.hidden = true;
}

// Zone columns of the enemy table; the calculator shows the same columns.
// key: the zone field the column sorts on.
export const ZONE_COLUMNS = [
  { key: 'zone_name', label: 'Zone' },
  { key: 'IsFatal', label: 'Fatal' },
  { key: 'health', label: 'Health' },
  { key: 'AV', label: 'AV' },
  { key: 'Dur%', label: 'Dur%' },
  { key: 'Con', label: 'Con' },
  { key: 'ExMult', label: 'Explosion', title: 'Explosion damage multiplier, and where explosion damage goes' },
  { key: 'ToMain%', label: 'To Main', title: "Share of zone damage that also goes to main health; cap: limited by the zone's health" }
];

function appendZoneCells(tr, zone, unit) {
  ZONE_COLUMNS.forEach(column => tr.appendChild(renderZoneCell(column.key, zone, unit, tr)));
}

// One zone cell. The Fatal cell also tints its row (tr).
export function renderZoneCell(key, zone, unit, tr) {
  switch (key) {
    case 'zone_name': return zoneNameCell(zone, unit);
    case 'IsFatal': return fatalCell(zone, tr);
    case 'health': { const td = document.createElement('td'); if (zone.health === -1) muted(td, '-'); else td.textContent = zone.health; return td; }
    case 'AV': return armorCell(zone);
    case 'Dur%': return durCell(zone);
    case 'Con': { const td = document.createElement('td'); if (!zone.Con) muted(td, '-'); else td.textContent = zone.Con; return td; }
    case 'ExMult': return explosionCell(zone);
    case 'ToMain%': return toMainCell(zone);
    default: { const td = document.createElement('td'); td.textContent = zone[key] ?? ''; return td; }
  }
}

function zoneNameCell(zone, unit) {
  const zoneTd = document.createElement('td');
  zoneTd.className = 'zone-name';
  // Wiki part name first; the game zone name(s) after it, muted
  const display = zoneDisplayName(zone);
  zoneTd.textContent = display;
  if (zone.mergedNames) {
    const count = document.createElement('span');
    count.className = 'cell-sub';
    count.textContent = ` \u00d7${zone.mergedNames.length}`;
    zoneTd.appendChild(count);
  }
  const gameNames = [...new Set(zone.mergedNames || [zone.zone_name])].filter(n => n && n !== UNKNOWN_ZONE);
  const plain = (n) => n.replace(/_/g, ' ').toLowerCase();
  const sameName = (n) => plain(n) === plain(display);
  if (gameNames.length && !(gameNames.length === 1 && sameName(gameNames[0]))) {
    const game = document.createElement('span');
    game.className = 'zone-game-name';
    // Long lists (Bile Titan leg armor: 12 zones) show the first name and a count; the tooltip has all
    game.textContent = gameNames.length > 2
      ? `${gameNames[0]} +${gameNames.length - 1} more`
      : gameNames.join(', ');
    zoneTd.appendChild(game);
  }
  zoneTd.title = [
    zone.wikiPart ? `Wiki: ${zone.wikiPart}` : 'Not on the wiki anatomy table',
    `Game: ${(zone.mergedNames || [zone.zone_name]).join(', ')}`
  ].join('\n');
  const info = zone.wikiImages?.length ? { part: zone.wikiPart, images: zone.wikiImages } : null;
  if (info) {
    zoneTd.classList.add('has-preview');
    zoneTd.addEventListener('mouseenter', (e) => showZonePreview(e, unit, info));
    zoneTd.addEventListener('mousemove', placeZonePreview);
    zoneTd.addEventListener('mouseleave', hideZonePreview);
  }
  return zoneTd;
}

function fatalCell(zone, tr) {
  // Fatal: kills or downs the unit; Pair: only together with its paired zone (e.g. Hulk legs).
  // The zone cells of the row get a light tint of the tag color.
  const fatalTd = document.createElement('td');
  if (zone.IsFatal) {
    fatalTd.appendChild(tag('Fatal', 'tag-fatal'));
    tr.classList.add('row-fatal');
  } else if (zone.FatalPair) {
    fatalTd.appendChild(tag('Pair', 'tag-pair', zone.mergedNames
      ? `Downs or kills only when both are destroyed (${zone.mergedNames.join(' + ')})`
      : 'Downs or kills only when its paired zone is also destroyed'));
    tr.classList.add('row-pair');
  }
  return fatalTd;
}

function armorCell(zone) {
  // AV with the AP color scheme
  const armorTd = document.createElement('td');
  const av = zone.AV || 0;
  armorTd.textContent = av;
  armorTd.style.color = armorValueColor(av);
  return armorTd;
}

function durCell(zone) {
  const durTd = document.createElement('td');
  const dur = zone['Dur%'] || 0;
  durTd.textContent = pct(dur);
  durTd.style.color = durPercentageColor(dur);
  return durTd;
}

function explosionCell(zone) {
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
  return exTd;
}

function toMainCell(zone) {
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
  return toMainTd;
}

function toggleUnit(unit) {
  const key = unitKey(unit);
  if (enemyState.expandedUnits.has(key)) enemyState.expandedUnits.delete(key);
  else {
    enemyState.expandedUnits.add(key);
    // The calculator selects the unit opened last
    document.dispatchEvent(new CustomEvent('enemy-unit-opened', { detail: { unit } }));
  }
  renderEnemyTable();
}

export function renderEnemyTable() {
  hideZonePreview();
  const tbody = document.getElementById('enemyTableBody');
  if (!tbody) return;

  tbody.innerHTML = '';

  const source = enemyState.filterActive ? enemyState.filteredUnits : enemyState.units;

  for (const unit of source) {
    const expanded = enemyState.expandedUnits.has(unitKey(unit));
    const main = mainZone(unit);
    const zones = expanded ? sortZones(mergeSideZones(unit.zones)) : (main ? [main] : []);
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
      appendZoneCells(tr, zone, unit);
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
