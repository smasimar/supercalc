import { loadCSV, ingestMatrix, state as weaponsState } from './weapons/data.js';
import { buildTypeFilters, buildSubFilters, buildTraitFilters, buildApFilter, renderTable } from './weapons/table.js';
import { enemyState, loadEnemyData } from './enemies/data.js';
import { renderEnemyTable, setupEnemyTableSorting } from './enemies/table.js';
import { buildEnemyFactionFilters } from './enemies/filters.js';
import { refreshCalculatorData, setupCalculator, syncCalculatorPins, setCalculatorEnemy } from './calculator/ui.js';
import './weapons/filters.js'; // sets up event listeners for search & type/sub chips
import './enemies/filters.js'; // sets up event listeners for enemy search

const sections = {
  weapons: document.getElementById('tab-weapons'),
  enemies: document.getElementById('tab-enemies'),
  calculator: document.getElementById('tab-calculator')
};

// Set a "Patch: x" link to the wiki page for that patch, or hide it.
function updatePatchLink(link, patch, emptyText) {
  if (!link) return;

  if (!patch) {
    link.classList.add('hidden');
    link.removeAttribute('href');
    link.textContent = emptyText;
    return;
  }

  link.href = `https://helldivers.wiki.gg/wiki/${encodeURIComponent(patch)}`;
  link.textContent = `Patch: ${patch}`;
  link.classList.remove('hidden');
}

function updateWeaponPatchLink() {
  updatePatchLink(
    sections.weapons.querySelector('.source-links a[data-role="patch-link"]'),
    weaponsState.patchVersion,
    'Patch: (from weapon data)'
  );
}

function updateEnemyPatchLink() {
  updatePatchLink(
    sections.enemies.querySelector('.source-links a[data-role="enemy-patch-link"]'),
    enemyState.patchVersion,
    'Patch: (from enemy data)'
  );
}

function showSourceLink(section) { section.querySelector('.source-links')?.classList.remove('hidden'); }
function hideSourceLink(section) { section.querySelector('.source-links')?.classList.add('hidden'); }

function setLoading(indicatorId, visible) {
  document.getElementById(indicatorId)?.classList.toggle('hidden', !visible);
}

function hasEnemyData() {
  return enemyState.units.length > 0;
}

// Build weapon filters (once) and render the weapon table.
function initWeaponsUI() {
  const typeFilters = document.getElementById('typeFilters');
  if (typeFilters && typeFilters.children.length === 0) {
    buildTypeFilters();
  }
  const subFilters = document.getElementById('subFilters');
  if (subFilters && subFilters.children.length === 0) {
    buildSubFilters();
  }
  const traitFilters = document.getElementById('traitFilters');
  if (traitFilters && traitFilters.children.length === 0) {
    buildTraitFilters();
    buildApFilter();
  }
  renderTable();
}

let enemyTableSortingReady = false;
function initEnemiesUI() {
  const factionFilters = document.getElementById('enemyFactionFilters');
  if (factionFilters && factionFilters.children.length === 0) {
    buildEnemyFactionFilters(); // also renders the table
  } else {
    renderEnemyTable();
  }
  if (!enemyTableSortingReady) {
    setupEnemyTableSorting();
    enemyTableSortingReady = true;
  }
  updateEnemyPatchLink();
  showSourceLink(sections.enemies);
}

let enemyLoadPromise = null;
// Load enemy data once; later calls share the same request.
function ensureEnemyData() {
  if (!enemyLoadPromise) {
    setLoading('calculator-enemy-loading', true);
    enemyLoadPromise = loadEnemyData()
      .then(() => {
        refreshCalculatorData();
        if (!sections.enemies.classList.contains('hidden')) {
          initEnemiesUI();
        }
      })
      .catch((err) => {
        enemyLoadPromise = null;
        throw err;
      })
      .finally(() => setLoading('calculator-enemy-loading', false));
  }
  return enemyLoadPromise;
}

// Tabs
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', async () => {
    document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    for (const k in sections) sections[k].classList.toggle('hidden', k !== tab);

    if (tab === 'weapons' && weaponsState.groups.length > 0) {
      initWeaponsUI();
      if (weaponsState.patchVersion !== 'TEST DATA') showSourceLink(sections.weapons);
    }

    if (tab === 'enemies') {
      if (hasEnemyData()) {
        initEnemiesUI();
        return;
      }

      const enemyStatusEl = document.getElementById('enemyStatusMsg');
      try {
        if (enemyStatusEl) {
          enemyStatusEl.textContent = 'Loading enemy data...';
          enemyStatusEl.style.color = '';
        }
        await ensureEnemyData();
        if (enemyStatusEl) enemyStatusEl.textContent = '';
      } catch (err) {
        console.error('Failed to load enemy data:', err);
        if (enemyStatusEl) {
          enemyStatusEl.textContent = 'Failed to load enemy data';
          enemyStatusEl.style.color = '#ff8080';
        }
      }
    }
  });
});

function loadMockWeapons() {
  const testBadge = document.getElementById('testBadge');
  if (testBadge) testBadge.textContent = '• Test mode active (using mock data)';
  const headers = ['Type','Subtype','Code','Name','Traits','RPM','Atk Type','Atk Name','DMG','DUR','AP','DF','ST','PF'];
  const rows = [
    { Type:'Primary', Subtype:'Assault Rifle', Code:'AR-23', Name:'Liberator', Traits:'', RPM:640, 'Atk Type':'projectile', 'Atk Name':'5.5x50mm FULL METAL JACKET_P', DMG:90, DUR:22, AP:2, DF:10, ST:15, PF:10 },
    { Type:'Primary', Subtype:'Assault Rifle', Code:'AR-23P', Name:'Liberator Penetrator', Traits:'', RPM:640, 'Atk Type':'projectile', 'Atk Name':'5.5x50mm PENETRATOR_P', DMG:65, DUR:15, AP:3, DF:10, ST:10, PF:10 },
    { Type:'Secondary', Subtype:'Pistol', Code:'P-2', Name:'Peacemaker', Traits:'One Handed', RPM:900, 'Atk Type':'projectile', 'Atk Name':'9x20mm HOLLOW POINT_P', DMG:95, DUR:30, AP:2, DF:10, ST:15, PF:4 },
    { Type:'Throwable', Subtype:'Standard', Code:'G-6', Name:'Frag', Traits:'Explosive', RPM:'', 'Atk Type':'explosion', 'Atk Name':'G-6 FRAG_E', DMG:500, DUR:50, AP:3, DF:20, ST:25, PF:40 },
    { Type:'Throwable', Subtype:'Standard', Code:'G-6', Name:'Frag', Traits:'Explosive', RPM:'', 'Atk Type':'projectile', 'Atk Name':'SHRAPNEL_P x35', DMG:110, DUR:35, AP:3, DF:10, ST:10, PF:20 },
    { Type:'Stratagem', Subtype:'Support Weapons', Code:'MG-43', Name:'Machine Gun', Traits:'Support Weapon • Stationary Reload', RPM:760, 'Atk Type':'projectile', 'Atk Name':'8x60mm FULL METAL JACKET_P1', DMG:90, DUR:23, AP:3, DF:10, ST:20, PF:12 },
    { Type:'Stratagem', Subtype:'Orbital', Code:'-', Name:'Orbital Precision Strike', Traits:'Explosive • Anti-Tank • Orbital', RPM:'', 'Atk Type':'projectile', 'Atk Name':'380mm HE CANNON ROUND_P', DMG:3500, DUR:3500, AP:8, DF:50, ST:50, PF:20 },
    { Type:'Stratagem', Subtype:'Orbital', Code:'-', Name:'Orbital Precision Strike', Traits:'Explosive • Anti-Tank • Orbital', RPM:'', 'Atk Type':'explosion', 'Atk Name':'380mm HE CANNON ROUND_P_IE', DMG:1000, DUR:1000, AP:6, DF:50, ST:70, PF:60 }
  ];
  ingestMatrix([headers, ...rows.map(r => headers.map(h => r[h]))]);
  weaponsState.patchVersion = 'TEST DATA';
}

async function loadWeapons() {
  setLoading('calculator-weapon-loading', true);
  try {
    if (new URLSearchParams(location.search).has('test')) {
      loadMockWeapons();
      hideSourceLink(sections.weapons);
    } else {
      await loadCSV();
    }
    updateWeaponPatchLink();
    refreshCalculatorData();
    if (!sections.weapons.classList.contains('hidden')) {
      initWeaponsUI();
      if (weaponsState.patchVersion !== 'TEST DATA') showSourceLink(sections.weapons);
    }
  } catch (err) {
    console.error('Weapon data load failed:', err);
  } finally {
    setLoading('calculator-weapon-loading', false);
  }
}

// Pinned weapons are in the calculator; the unit opened last on the Enemy Data tab is its enemy.
document.addEventListener('weapon-pins-changed', () => syncCalculatorPins(weaponsState.pinnedWeapons));
document.addEventListener('enemy-unit-opened', (event) => setCalculatorEnemy(event.detail.unit));

// Boot: the calculator is the default tab, so set it up at once and fill it as data arrives.
syncCalculatorPins(weaponsState.pinnedWeapons);
setupCalculator();
loadWeapons();
ensureEnemyData().catch((err) => console.error('Failed to load enemy data on boot:', err));
