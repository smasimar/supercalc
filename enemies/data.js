// enemies/data.js — enemy data loading and state
import { evaluateSearchQuery, textMatcher } from '../search.js';

export const enemyState = {
  factions: [],
  units: [],
  filteredUnits: [],
  filterActive: false,
  sortKey: null,
  sortDir: 'asc',
  searchQuery: '',
  // Game patch the data was extracted from (from the JSON "_meta" entry)
  patchVersion: null,
  // Pre-indexed data for faster filtering
  factionIndex: new Map(),
  searchIndex: new Map(),
  // Wiki tags (enemies/enemytags.json): subfaction and size indexes
  subfactionIndex: new Map(),
  sizeIndex: new Map(),
  // Units whose zone rows are shown (keys from unitKey)
  expandedUnits: new Set(),
};

export const UNKNOWN_ZONE = '[unknown]';

// Search: words of the unit's search index (name, faction, subfactions, size, zone names and values).
// Used by the Enemy Data tab and the calculator's enemy search.
export function unitMatchesQuery(unit, query) {
  return evaluateSearchQuery(query, textMatcher(enemyState.searchIndex.get(unit) || ''));
}

// The wiki part name, without its count ("Upper Arms (2)" -> "Upper Arms")
export function wikiPartName(zone) {
  return String(zone?.wikiPart || '').replace(/\s*\(\d+\)\s*$/, '').trim();
}

// Zone name to show: the wiki part name when the zone has one, else the game zone name
export function zoneDisplayName(zone) {
  return wikiPartName(zone) || zone?.zone_name || '';
}

export function unitKey(unit) {
  return `${unit.faction}/${unit.name}`;
}

export async function loadEnemyData() {
  try {
    // Revalidate with the server (ETag) so unchanged data comes from the browser cache
    const [response, tags] = await Promise.all([
      fetch('./enemies/enemydata.json', { cache: 'no-cache' }),
      loadEnemyTags()
    ]);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    processEnemyData(data, tags);
  } catch (error) {
    console.error('Failed to load enemy data:', error);
    throw error;
  }
}

// Wiki page, subfactions and size of each unit (tools/enemy_tags_from_wiki.py). Optional: the tab works without it.
async function loadEnemyTags() {
  try {
    const response = await fetch('./enemies/enemytags.json', { cache: 'no-cache' });
    return response.ok ? await response.json() : {};
  } catch (error) {
    console.warn('Failed to load enemy tags:', error);
    return {};
  }
}

export const SIZE_ORDER = ['Small', 'Medium', 'Large', 'Massive'];

function addToIndex(index, key, unit) {
  if (!index.has(key)) index.set(key, []);
  index.get(key).push(unit);
}

export function processEnemyData(data, tags = {}) {
  enemyState.factions = [];
  enemyState.units = [];
  enemyState.factionIndex.clear();
  enemyState.subfactionIndex.clear();
  enemyState.zoneImageBase = tags?._meta?.image_base || '';
  enemyState.sizeIndex.clear();
  enemyState.searchIndex.clear();
  enemyState.patchVersion = data?._meta?.patch ?? null;

  // Process each faction; keys that start with "_" hold metadata, not factions
  for (const [factionName, factionUnits] of Object.entries(data)) {
    if (factionName.startsWith('_')) continue;

    enemyState.factions.push(factionName);
    
    // Process each unit in the faction
    for (const [unitName, unitData] of Object.entries(factionUnits)) {
      const unit = {
        faction: factionName,
        name: unitName,
        health: unitData.health,
        zones: unitData.damageable_zones || [],
        zoneCount: (unitData.damageable_zones || []).length,
        wikiPage: tags?.[factionName]?.[unitName]?.page || null,
        subfactions: tags?.[factionName]?.[unitName]?.subfactions || [],
        size: tags?.[factionName]?.[unitName]?.size || null
      };
      
      // Wiki anatomy part of each zone (by zone index): name and pictures (paths relative to zoneImageBase)
      const wikiZones = tags?.[factionName]?.[unitName]?.zones || {};
      unit.zones.forEach((zone, index) => {
        const wiki = wikiZones[String(index)];
        if (!wiki) return;
        zone.wikiPart = wiki.part;
        if (wiki.images?.length) zone.wikiImages = wiki.images;
      });

      enemyState.units.push(unit);
      unit.subfactions.forEach(sub => addToIndex(enemyState.subfactionIndex, sub, unit));
      if (unit.size) addToIndex(enemyState.sizeIndex, unit.size, unit);
      
      // Add to faction index
      if (!enemyState.factionIndex.has(factionName)) {
        enemyState.factionIndex.set(factionName, []);
      }
      enemyState.factionIndex.get(factionName).push(unit);
      
      // Build search index
      const searchText = [
        factionName,
        unitName,
        ...unit.subfactions,
        unit.size || '',
        ...unit.zones.map(zone => zone.zone_name || ''),
        ...unit.zones.map(zone => Object.values(zone).map(v => String(v || '')))
      ].flat().map(v => String(v || '').toLowerCase()).join(' ');
      
      enemyState.searchIndex.set(unit, searchText);
    }
  }
  
  enemyState.filteredUnits = [];
  enemyState.filterActive = false;
}
