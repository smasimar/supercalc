// enemies/data.js — enemy data loading and state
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
};

export async function loadEnemyData() {
  try {
    // Revalidate with the server (ETag) so unchanged data comes from the browser cache
    const response = await fetch('./enemies/enemydata.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    processEnemyData(data);
  } catch (error) {
    console.error('Failed to load enemy data:', error);
    throw error;
  }
}

export function processEnemyData(data) {
  enemyState.factions = [];
  enemyState.units = [];
  enemyState.factionIndex.clear();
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
        zoneCount: (unitData.damageable_zones || []).length
      };
      
      enemyState.units.push(unit);
      
      // Add to faction index
      if (!enemyState.factionIndex.has(factionName)) {
        enemyState.factionIndex.set(factionName, []);
      }
      enemyState.factionIndex.get(factionName).push(unit);
      
      // Build search index
      const searchText = [
        factionName,
        unitName,
        ...unit.zones.map(zone => zone.zone_name || ''),
        ...unit.zones.map(zone => Object.values(zone).map(v => String(v || '')))
      ].flat().map(v => String(v || '').toLowerCase()).join(' ');
      
      enemyState.searchIndex.set(unit, searchText);
    }
  }
  
  enemyState.filteredUnits = [];
  enemyState.filterActive = false;
}
