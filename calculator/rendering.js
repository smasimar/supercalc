// calculator/rendering.js — render the calculator's weapon table and enemy zone table
import { renderWeaponCell, renderWeaponValueCell, displayColumns, WEAPON_COLUMN } from '../weapons/table.js';
import { renderUnitCell, renderZoneCell, hideZonePreview, ZONE_COLUMNS } from '../enemies/table.js';
import {
  calculatorState,
  getOverviewUnits,
  overviewUnitKey,
  toggleAllOverviewUnits,
  toggleOverviewUnit,
  getSelectedAttackKeys,
  getSlotInputs,
  getWeaponSlotIds,
  removeWeapon,
  setEnemyGroupMode,
  setSelectedAttack,
  setSelectedZoneIndex,
  slotColorIndex,
  slotLabel,
  toggleEnemySort
} from './data.js';
import {
  buildOverviewRows,
  buildZoneMetrics,
  getAttackRowKey,
  getOutcomeGroupingSlot,
  groupOverviewRowsByUnit,
  shotsSortKey,
  sortEnemyZoneRows
} from './compare-utils.js';
import { renderCalculation } from './calculation.js';
import { state as weaponsState } from '../weapons/data.js';
import { getMainZone, getZoneOutcomeDescription, getZoneOutcomeLabel } from './zone-damage.js';

function createPlaceholder(container, text) {
  const noData = document.createElement('div');
  noData.textContent = text;
  noData.style.color = 'var(--muted)';
  container.appendChild(noData);
}

function multipleWeapons() {
  return calculatorState.weapons.length > 1;
}

// Letter badge of a weapon slot (A, B, C, ...), shown when the calculator has more than one weapon
export function createSlotBadge(slotId) {
  const badge = document.createElement('span');
  badge.className = `calc-compare-slot-badge calc-slot-color-${slotColorIndex(slotId)}`;
  badge.textContent = slotLabel(slotId);
  return badge;
}

function refreshResults() {
  renderEnemyDetails();
  renderCalculation();
}

function renderAllDetails() {
  document.getElementById('calculator-clear-weapons')
    ?.classList.toggle('hidden', calculatorState.weapons.length < 2);
  renderWeaponDetails();
  refreshResults();
}

function appendOutcomeBadge(cell, outcomeKind) {
  const outcomeLabel = getZoneOutcomeLabel(outcomeKind);
  const outcomeDescription = getZoneOutcomeDescription(outcomeKind);
  if (!outcomeLabel) {
    return;
  }

  const badge = document.createElement('span');
  badge.className = `calc-zone-context calc-zone-context-${outcomeKind}`;
  badge.title = outcomeDescription || outcomeLabel;
  badge.textContent = outcomeLabel;
  cell.appendChild(badge);
}

function getMetricTitle(slotId, slotMetrics) {
  const name = slotMetrics?.weapon?.name || 'this weapon';
  if (slotMetrics.selectedAttackCount === 0) {
    return `Select one or more attack rows of ${name}`;
  }

  if (!slotMetrics.damagesZone) {
    return `The selected attacks of ${name} do not damage this part or main health through it`;
  }

  if (slotMetrics.outcomeKind === 'utility' && slotMetrics.mainCapped) {
    return 'This part breaks before main would die, and its damage to main is capped by its health (MainCap)';
  }

  return getZoneOutcomeDescription(slotMetrics.outcomeKind) || null;
}

// ---------- Weapon table ----------

function appendWeaponSelectionCell(tr, slotId, attackKey) {
  const td = document.createElement('td');
  td.style.width = '1%'; // as narrow as the control
  td.style.textAlign = 'center';

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = getSelectedAttackKeys(slotId).includes(attackKey);
  checkbox.addEventListener('change', () => {
    setSelectedAttack(slotId, attackKey, checkbox.checked);
    refreshResults();
  });

  td.appendChild(checkbox);
  tr.appendChild(td);
  return checkbox;
}

// Weapon card of the Weapon Data tab, with the slot letter and a Remove button
function renderSlotWeaponCell(slotId, weapon, rowSpan) {
  const cell = renderWeaponCell(weapon);
  cell.rowSpan = rowSpan;
  cell.classList.add('calc-weapon-card');
  // A click on the weapon card does not toggle an attack
  cell.addEventListener('click', (event) => event.stopPropagation());
  cell.style.cursor = 'default';

  const head = document.createElement('div');
  head.className = 'calc-weapon-card-head';
  if (multipleWeapons()) head.appendChild(createSlotBadge(slotId));
  const name = cell.querySelector('.name-link');
  if (name) head.appendChild(name);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'calc-weapon-remove';
  remove.textContent = '×';
  remove.title = `Remove ${weapon.name} from the calculator`;
  remove.addEventListener('click', () => {
    removeWeapon(slotId);
    renderAllDetails();
  });
  head.appendChild(remove);
  cell.prepend(head);
  return cell;
}

export function renderWeaponDetails() {
  const container = document.getElementById('calculator-weapon-details');
  if (!container) {
    return;
  }

  container.innerHTML = '';

  if (calculatorState.weapons.length === 0) {
    createPlaceholder(container, 'Add a weapon to view details. Pinned weapons are added too.');
    return;
  }

  const table = document.createElement('table');
  table.style.width = '100%';
  table.style.borderCollapse = 'collapse';
  table.className = 'calculator-table';

  // Same columns as the Weapon Data tab: Weapon card, selection checkbox, attack columns
  const headers = displayColumns().filter((header) => header !== WEAPON_COLUMN);
  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  [
    { label: 'Weapon', width: '1%' },
    { label: '', width: '1%' },
    ...headers.map((header) => ({ label: header === weaponsState.keys.atkTypeKey ? 'Attack' : header }))
  ].forEach(({ label, width }) => {
    const th = document.createElement('th');
    th.textContent = label;
    if (width) th.style.width = width;
    headerRow.appendChild(th);
  });
  thead.appendChild(headerRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  calculatorState.weapons.forEach(({ id: slotId, weapon }) => {
    const rows = weapon?.rows || [];
    rows.forEach((row, rowIndex) => {
      const tr = document.createElement('tr');
      if (rowIndex === 0) {
        tr.classList.add('group-start');
        tr.appendChild(renderSlotWeaponCell(slotId, weapon, rows.length));
      }

      const attackKey = getAttackRowKey(row);
      const checkbox = appendWeaponSelectionCell(tr, slotId, attackKey);
      tr.style.cursor = 'pointer';
      tr.addEventListener('click', (event) => {
        if (event.target === checkbox) return;
        checkbox.checked = !checkbox.checked;
        setSelectedAttack(slotId, attackKey, checkbox.checked);
        refreshResults();
      });

      headers.forEach((header) => {
        tr.appendChild(renderWeaponValueCell(header, row));
      });

      tbody.appendChild(tr);
    });
  });

  table.appendChild(tbody);
  container.appendChild(table);
}

// ---------- Enemy zone table ----------

// One Shots column per weapon; with one weapon it is just "Shots"
function getShotsColumns() {
  return getWeaponSlotIds().map((slotId) => ({
    key: shotsSortKey(slotId),
    slotId,
    label: 'Shots',
    title: calculatorState.weapons.find((slot) => slot.id === slotId)?.weapon?.name || ''
  }));
}

function appendSortableHeader(headerRow, column, rerender) {
  const th = document.createElement('th');
  if (column.slotId && multipleWeapons()) {
    th.appendChild(createSlotBadge(column.slotId));
    th.appendChild(document.createTextNode(` ${column.label}`));
  } else {
    th.textContent = column.label;
  }
  if (column.title) th.title = column.title;
  th.classList.add('sortable');
  if (calculatorState.enemySort.key === column.key) {
    th.classList.add(`sort-${calculatorState.enemySort.dir}`);
  }
  th.addEventListener('click', () => {
    toggleEnemySort(column.key);
    rerender();
  });
  headerRow.appendChild(th);
}

function appendToolbarButtonGroup(toolbar, labelText, items, isActive, onClick) {
  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = labelText;
  toolbar.appendChild(label);

  const group = document.createElement('div');
  group.className = 'calculator-toolbar-group';

  items.forEach(({ value, label: itemLabel }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button calculator-toolbar-button';
    button.textContent = itemLabel;
    button.classList.toggle('is-active', isActive(value));
    button.addEventListener('click', () => onClick(value));
    group.appendChild(button);
  });

  toolbar.appendChild(group);
}

function renderEnemyControls(enemy) {
  const controlsContainer = document.getElementById('calculator-enemy-controls');
  if (!controlsContainer) {
    return;
  }

  controlsContainer.innerHTML = '';

  const overviewActive = calculatorState.enemyView === 'overview';
  const hasFocusedEnemy = Boolean(enemy && enemy.zones && enemy.zones.length > 0);
  if (!overviewActive && !hasFocusedEnemy) {
    controlsContainer.classList.add('hidden');
    return;
  }

  controlsContainer.classList.remove('hidden');

  const toolbar = document.createElement('div');
  toolbar.className = 'calculator-toolbar';

  appendToolbarButtonGroup(
    toolbar,
    'Grouping:',
    [
      { value: 'none', label: 'No grouping' },
      { value: 'outcome', label: 'Group by outcome' }
    ],
    (value) => calculatorState.enemySort.groupMode === value,
    (value) => {
      setEnemyGroupMode(value);
      renderEnemyDetails();
    }
  );

  const note = document.createElement('span');
  note.className = 'status calculator-toolbar-note';
  const parts = [];
  if (overviewActive) {
    parts.push('Overview is selected in the enemy dropdown: it lists the enemies that the Faction / Subfaction and Size chips keep. Pick an enemy there to return to one enemy.');
  }
  if (multipleWeapons()) {
    const groupingSlot = getOutcomeGroupingSlot(calculatorState.enemySort.key, getWeaponSlotIds());
    parts.push(`The fewest shots are highlighted. Outcome grouping follows weapon ${slotLabel(groupingSlot)} (sort a Shots column to change it).`);
  } else if (!overviewActive) {
    parts.push('Outcome grouping follows the Kill, Main, Limb, Part badge order.');
  }
  note.textContent = parts.join(' ');
  toolbar.appendChild(note);

  controlsContainer.appendChild(toolbar);
}

function buildShotsCell(slotId, metrics) {
  const slotMetrics = metrics.bySlot[slotId];
  const td = document.createElement('td');
  td.classList.add('calc-derived-cell');
  if (metrics.bestSlots.includes(slotId)) td.classList.add('calc-best');

  const content = document.createElement('div');
  content.className = 'calc-derived-inline';

  const value = document.createElement('span');
  value.className = 'calc-derived-value';
  if (slotMetrics.shotsToKill === null) {
    value.textContent = '-';
    value.classList.add('muted');
  } else {
    value.textContent = String(slotMetrics.shotsToKill);
  }
  content.appendChild(value);
  appendOutcomeBadge(content, slotMetrics.outcomeKind);

  td.appendChild(content);
  const title = getMetricTitle(slotId, slotMetrics) || '';
  td.title = metrics.bestSlots.includes(slotId) ? `Fewest shots. ${title}` : title;
  return td;
}

function appendEnemyRadioCell(tr, enemyName, zoneIndex) {
  const radioTd = document.createElement('td');
  radioTd.style.width = '1%'; // as narrow as the control
  radioTd.style.textAlign = 'center';

  const radio = document.createElement('input');
  radio.type = 'radio';
  radio.name = `enemy-zone-${enemyName}`;
  radio.value = zoneIndex;
  radio.id = `zone-${enemyName}-${zoneIndex}`;
  radio.checked = calculatorState.selectedZoneIndex === zoneIndex;
  radio.addEventListener('change', () => {
    setSelectedZoneIndex(zoneIndex);
    renderCalculation();
  });

  tr.style.cursor = 'pointer';
  tr.addEventListener('click', (event) => {
    if (event.target !== radio) {
      radio.checked = true;
      setSelectedZoneIndex(zoneIndex);
      renderCalculation();
    }
  });

  radioTd.appendChild(radio);
  tr.appendChild(radioTd);
}

function renderOverviewDetails(container) {
  const slots = getSlotInputs();
  const slotIds = slots.map((slot) => slot.id);
  const units = getOverviewUnits();
  const overviewRows = buildOverviewRows({ units, slots });

  if (overviewRows.length === 0) {
    createPlaceholder(container, 'No enemies match the Faction / Subfaction and Size chips');
    return;
  }

  const groups = groupOverviewRowsByUnit(overviewRows, {
    slotIds,
    sortKey: calculatorState.enemySort.key,
    sortDir: calculatorState.enemySort.dir,
    groupMode: calculatorState.enemySort.groupMode
  });

  // Expand all / Collapse all, as on the Enemy Data tab
  const bar = document.createElement('div');
  bar.className = 'calculator-overview-bar';
  const toggleAll = document.createElement('button');
  toggleAll.type = 'button';
  toggleAll.className = 'button';
  const groupUnits = groups.map((group) => group.unit);
  const allOpen = groupUnits.every((unit) => calculatorState.overviewExpanded.has(overviewUnitKey(unit)));
  toggleAll.textContent = allOpen ? 'Collapse all' : 'Expand all';
  toggleAll.addEventListener('click', () => {
    toggleAllOverviewUnits(groupUnits);
    renderEnemyDetails();
  });
  bar.appendChild(toggleAll);
  container.appendChild(bar);

  const table = document.createElement('table');
  table.style.width = '100%';
  table.style.borderCollapse = 'collapse';
  table.className = 'calculator-table';

  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  const unitTh = document.createElement('th');
  unitTh.textContent = 'Unit';
  unitTh.style.width = '1%';
  headerRow.appendChild(unitTh);
  [...ZONE_COLUMNS, ...getShotsColumns()].forEach((column) => appendSortableHeader(headerRow, column, () => renderEnemyDetails()));
  thead.appendChild(headerRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  const toggle = (unit) => {
    toggleOverviewUnit(unit);
    renderEnemyDetails();
  };
  groups.forEach(({ unit, rows }) => {
    const canToggle = rows.length > 1;
    const expanded = canToggle && calculatorState.overviewExpanded.has(overviewUnitKey(unit));
    const shown = expanded ? rows : rows.slice(0, 1);

    shown.forEach((row, rowIndex) => {
      const tr = document.createElement('tr');
      if (rowIndex > 0 && row.groupStart) tr.classList.add('group-start');
      // A closed unit opens on a click anywhere in its row; an open unit closes on a click in its Unit cell
      if (canToggle && !expanded) {
        tr.classList.add('unit-row-toggle');
        tr.addEventListener('click', () => toggle(unit));
      }
      if (rowIndex === 0) {
        tr.classList.add('group-start');
        const unitCell = renderUnitCell(unit, shown.length, expanded, { toggle: canToggle });
        if (expanded) {
          unitCell.classList.add('unit-cell-toggle');
          unitCell.addEventListener('click', () => toggle(unit));
        }
        tr.appendChild(unitCell);
      }
      ZONE_COLUMNS.forEach((column) => tr.appendChild(renderZoneCell(column.key, row.zone, unit, tr)));
      slotIds.forEach((slotId) => tr.appendChild(buildShotsCell(slotId, row.metrics)));
      tbody.appendChild(tr);
    });
  });

  table.appendChild(tbody);
  container.appendChild(table);
}

export function renderEnemyDetails(enemy = calculatorState.selectedEnemy) {
  const container = document.getElementById('calculator-enemy-details');
  if (!container) {
    return;
  }

  container.innerHTML = '';
  hideZonePreview();
  if (calculatorState.enemyView === 'overview') {
    renderEnemyControls(null);
    renderOverviewDetails(container);
    return;
  }

  renderEnemyControls(enemy);

  if (!enemy || !enemy.zones || enemy.zones.length === 0) {
    createPlaceholder(container, 'Select an enemy to view details. Opening a unit on the Enemy Data tab selects it too.');
    return;
  }

  const slots = getSlotInputs();
  const slotIds = slots.map((slot) => slot.id);
  const table = document.createElement('table');
  table.style.width = '100%';
  table.style.borderCollapse = 'collapse';
  table.className = 'calculator-table';

  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');

  // Unit card first, then the zone radio buttons, then the Enemy Data tab columns and the Shots columns
  const unitTh = document.createElement('th');
  unitTh.textContent = 'Unit';
  unitTh.style.width = '1%';
  headerRow.appendChild(unitTh);

  const radioTh = document.createElement('th');
  radioTh.style.width = '1%';
  headerRow.appendChild(radioTh);

  [...ZONE_COLUMNS, ...getShotsColumns()].forEach((column) => appendSortableHeader(headerRow, column, () => renderEnemyDetails(enemy)));

  thead.appendChild(headerRow);
  table.appendChild(thead);

  const enemyMainHealth = parseInt(enemy.health, 10) || 0;
  const mainZone = getMainZone(enemy.zones);

  const zoneRows = enemy.zones.map((zone, zoneIndex) => ({
    zone,
    zoneIndex,
    metrics: buildZoneMetrics({
      zone,
      mainZone,
      enemyMainHealth,
      slots
    })
  }));

  const sortedRows = sortEnemyZoneRows(zoneRows, {
    slotIds,
    sortKey: calculatorState.enemySort.key,
    sortDir: calculatorState.enemySort.dir,
    groupMode: calculatorState.enemySort.groupMode,
    pinMain: true
  });

  const tbody = document.createElement('tbody');

  sortedRows.forEach(({ zone, zoneIndex, metrics, groupStart }, rowIndex) => {
    const tr = document.createElement('tr');
    if (groupStart) {
      tr.classList.add('group-start');
    }

    if (rowIndex === 0) {
      const unitCell = renderUnitCell(enemy, sortedRows.length, true, { toggle: false });
      // A click on the unit card does not select a zone
      unitCell.addEventListener('click', (event) => event.stopPropagation());
      unitCell.style.cursor = 'default';
      tr.appendChild(unitCell);
    }

    appendEnemyRadioCell(tr, enemy.name, zoneIndex);

    ZONE_COLUMNS.forEach((column) => {
      tr.appendChild(renderZoneCell(column.key, zone, enemy, tr));
    });
    slotIds.forEach((slotId) => tr.appendChild(buildShotsCell(slotId, metrics)));

    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  container.appendChild(table);
}
