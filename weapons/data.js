// data.js — loading, parsing, and state
// Weapon data lives in the repo. tools/weapons_from_wiki.py updates both files from the wiki.
import { evaluateSearchQuery } from '../search.js';
export const WEAPON_CSV_URL = './weapons/weapondata.csv';
export const WEAPON_META_URL = './weapons/weapondata.meta.json';

// Order of the Type and Subtype groups, as in the wiki navboxes (Template:Nav Weapon, Template:Nav Stratagem).
export const TYPE_ORDER = ['Primary', 'Secondary', 'Throwable', 'Stratagem'];
export const SUBTYPE_ORDER = [
  'Assault Rifle', 'Marksman Rifle', 'Sniper Rifle', 'Submachine Gun', 'Shotgun', 'Explosive', 'Energy-Based',
  'Pistol', 'Melee', 'Standard', 'Special',
  'Orbital', 'Eagle', 'Support Weapons', 'Backpack', 'Utility', 'Vehicle', 'Sentry', 'Emplacement', 'Mission'
];
// Traits in one CSV cell are separated by a bullet.
const TRAIT_SEPARATOR = '\u2022';

function orderIndex(order, value) {
  const i = order.findIndex(v => v.toLowerCase() === String(value || '').toLowerCase());
  return i === -1 ? order.length : i;
}

export function compareTypes(a, b) {
  return orderIndex(TYPE_ORDER, a) - orderIndex(TYPE_ORDER, b);
}

export function compareSubtypes(a, b) {
  return orderIndex(SUBTYPE_ORDER, a) - orderIndex(SUBTYPE_ORDER, b) || String(a || '').localeCompare(String(b || ''));
}

export function splitTraits(value) {
  return String(value ?? '').split(TRAIT_SEPARATOR).map(t => t.trim()).filter(Boolean);
}

export const state = {
  headers: [],
  rows: [],
  groups: [],
  filteredGroups: [],
  filterActive: false,
  sortKey: null,
  sortDir: 'asc',
  searchQuery: '',
  // Pre-indexed data for faster filtering
  typeIndex: new Map(),
  subIndex: new Map(),
  traitIndex: new Map(),
  searchIndex: new Map(),
  // Pinned weapons (Set of weapon names)
  pinnedWeapons: new Set(),
  // Patch / sheet metadata (e.g. \"1.005.002\" when the sheet is named with the patch)
  patchVersion: null,
  keys: {
    typeKey: null,
    subKey: null,
    traitsKey: null,
    nameKey: null,
    codeKey: null,
    atkTypeKey: null,
    atkNameKey: null,
    pelletsKey: null,
    dmgKey: null,
    durKey: null,
    apKey: null,
  },
};

// Load pinned weapons from localStorage
function loadPinnedWeapons() {
  try {
    const saved = localStorage.getItem('weaponPins');
    if (saved) {
      const pins = JSON.parse(saved);
      state.pinnedWeapons = new Set(pins);
    }
  } catch (e) {
    console.warn('Failed to load pinned weapons:', e);
  }
}

// Search: words of the search index, and "apX" for weapons with an attack of armor penetration X.
// Used by the Weapon Data tab and the calculator's weapon search.
const AP_WORD = /^ap(\d+)$/;

export function weaponMatchesQuery(group, query) {
  const searchText = state.searchIndex.get(group) || '';
  const apKey = state.keys.apKey;
  return evaluateSearchQuery(query, (word) => {
    const ap = word.match(AP_WORD);
    if (ap && apKey) {
      return group.rows.some(row => String(row[apKey] ?? '').trim() !== '' && Number(row[apKey]) === Number(ap[1]));
    }
    return searchText.includes(word);
  });
}

// Save pinned weapons to localStorage
export function savePinnedWeapons() {
  try {
    localStorage.setItem('weaponPins', JSON.stringify(Array.from(state.pinnedWeapons)));
  } catch (e) {
    console.warn('Failed to save pinned weapons:', e);
  }
  // The calculator follows the pins
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent('weapon-pins-changed'));
  }
}

// Initialize pinned weapons on module load
loadPinnedWeapons();

function normalizeHeaderCell(value) {
  return String(value ?? '').replace(/^\uFEFF/, '').trim() || '';
}

function extractVersionToken(value) {
  const match = String(value || '').match(/\d+\.\d+\.\d+/);
  return match ? match[0] : null;
}

export function inferPatchVersion(contentDisposition, sourceUrl = '') {
  const disposition = String(contentDisposition || '');
  const dispositionMatch = disposition.match(/filename=\"?([^\";]+)\"?/i);
  const dispositionFilename = dispositionMatch?.[1]?.trim() || '';

  const dispositionVersion = extractVersionToken(dispositionFilename);
  if (dispositionVersion) {
    return dispositionVersion;
  }

  if (dispositionFilename) {
    const base = dispositionFilename.replace(/\.csv$/i, '').trim();
    const parts = base.split(' - ');
    const sheetName = parts.length > 1 ? parts[parts.length - 1] : base;
    return sheetName || null;
  }

  return extractVersionToken(sourceUrl);
}

export function parseDelimited(text, delimiter=',') {
  const rows = []; let cur = [], cell = ''; let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') { if (text[i+1] === '"') { cell += '"'; i++; } else { inQuotes = false; } }
      else { cell += ch; }
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === delimiter) { cur.push(cell); cell = ''; }
      else if (ch === '\n') { cur.push(cell); rows.push(cur); cur = []; cell=''; }
      else if (ch === '\r') { /* ignore */ }
      else { cell += ch; }
    }
  }
  cur.push(cell); rows.push(cur); return rows;
}

export function ingestMatrix(matrix) {
  if (!matrix.length) throw new Error('Empty data');
  const hdrs = matrix[0].map(normalizeHeaderCell);
  const bodyRows = matrix.slice(1)
    .filter(r => r.some(c => String(c).trim() !== ''))
    .map(r => { const obj = {}; hdrs.forEach((h,i)=> obj[h] = r[i] !== undefined ? r[i] : null); return obj; });
  ingestHeadersAndRows(hdrs, bodyRows);
}

function buildIndexes() {
  // Clear existing indexes
  state.typeIndex.clear();
  state.subIndex.clear();
  state.traitIndex.clear();
  state.searchIndex.clear();
  
  // Build type and sub indexes
  for (const group of state.groups) {
    if (group.type) {
      const typeKey = group.type.toLowerCase();
      if (!state.typeIndex.has(typeKey)) {
        state.typeIndex.set(typeKey, new Set());
      }
      state.typeIndex.get(typeKey).add(group);
    }
    
    if (group.sub) {
      const subKey = group.sub.toLowerCase();
      if (!state.subIndex.has(subKey)) {
        state.subIndex.set(subKey, new Set());
      }
      state.subIndex.get(subKey).add(group);
    }

    for (const trait of group.traits) {
      const traitKey = trait.toLowerCase();
      if (!state.traitIndex.has(traitKey)) {
        state.traitIndex.set(traitKey, new Set());
      }
      state.traitIndex.get(traitKey).add(group);
    }
    
    // Build search index for fast text search
    const searchText = [
      group.name,
      ...group.rows.flatMap(row => Object.values(row))
    ].map(v => String(v || '').toLowerCase()).join(' ');
    
    state.searchIndex.set(group, searchText);
  }
}

export function ingestHeadersAndRows(newHeaders, newRows) {
  state.headers = newHeaders; state.rows = newRows;
  const lower = (s) => String(s||'').toLowerCase();
  const { keys } = state;
  keys.typeKey = state.headers.find(h => lower(h) === 'type') || state.headers.find(h => lower(h).includes('weapon') && lower(h).includes('type')) || null;
  keys.subKey  = state.headers.find(h => ['sub','subtype'].includes(lower(h)) || lower(h).includes('sub ')) || null;
  keys.traitsKey = state.headers.find(h => lower(h) === 'traits') || null;
  keys.codeKey = state.headers.find(h => lower(h) === 'code') || null;
  keys.nameKey = state.headers.find(h => lower(h) === 'name') || state.headers.find(h => lower(h) === 'atkname') || state.headers[0];
  keys.atkTypeKey = state.headers.find(h => ['atktype','atk type'].includes(lower(h)) || lower(h).includes('attack type')) || (state.headers.includes('Stage') ? 'Stage' : null);
  keys.atkNameKey = state.headers.find(h => lower(h).replace(/\s+/g,'') === 'atkname') || null; // matches "Atk Name" and "AtkName"
  keys.pelletsKey = state.headers.find(h => lower(h) === 'pellets') || null;
  keys.dmgKey = state.headers.find(h => ['damage','dmg','dmG'].includes(lower(h))) || null;
  keys.durKey = state.headers.find(h => ['dur','duration'].includes(lower(h))) || null;
  keys.apKey  = state.headers.find(h => lower(h) === 'ap' || (lower(h).includes('armor') && lower(h).includes('pen'))) || null;

  // Build groups by Name
  const map = new Map(); let index = 0;
  for (const row of state.rows) {
    const name = (row[keys.nameKey] ?? '').toString();
    if (!map.has(name)) { map.set(name, { name, rows: [], index: index++, type: null, sub: null, code: null, traits: [] }); }
    map.get(name).rows.push(row);
  }
  for (const g of map.values()) {
    if (keys.typeKey) { for (const r of g.rows) { const v = r[keys.typeKey]; if (v != null && String(v).trim() !== '') { g.type = String(v).trim(); break; } } }
    if (keys.subKey)  { for (const r of g.rows) { const v = r[keys.subKey]; if (v != null && String(v).trim() !== '') { g.sub  = String(v).trim(); break; } } }
    if (keys.traitsKey) { for (const r of g.rows) { const t = splitTraits(r[keys.traitsKey]); if (t.length) { g.traits = t; break; } } }
    if (keys.codeKey) { for (const r of g.rows) { const v = r[keys.codeKey]; if (v != null && String(v).trim() !== '') { g.code = String(v).trim(); break; } } }
  }
  state.groups = Array.from(map.values());
  state.filteredGroups = [];
  state.filterActive = false;
  
  // Build indexes for fast filtering
  buildIndexes();
}

async function loadPatchVersion(metaUrl) {
  try {
    const res = await fetch(metaUrl, { cache: 'no-cache' });
    if (!res.ok) return null;
    const meta = await res.json();
    return typeof meta?.patch === 'string' && meta.patch.trim() ? meta.patch.trim() : null;
  } catch (e) {
    console.warn('Failed to load weapon data meta:', e);
    return null;
  }
}

export async function loadCSV(sourceUrl = WEAPON_CSV_URL, metaUrl = WEAPON_META_URL) {
  const [res, metaPatch] = await Promise.all([
    fetch(sourceUrl, { cache: 'no-cache' }),
    loadPatchVersion(metaUrl)
  ]);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  state.patchVersion = metaPatch
    ?? inferPatchVersion(res.headers.get('Content-Disposition'), sourceUrl);

  const text = await res.text();
  const firstLine = text.split(/\r?\n/)[0] || '';
  const delimiter = (firstLine.split('\t').length - 1) > (firstLine.split(',').length - 1) ? '\t' : ',';
  ingestMatrix(parseDelimited(text, delimiter));
}
