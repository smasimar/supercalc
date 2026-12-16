// calculator/calculation.js — damage calculation logic
import {
  adjustAttackHitCount,
  getAttackPellets,
  calculatorState,
  getAttackHitCounts,
  getEnemyOptions,
  getSelectedAttacks,
  getSelectedZone,
  getSlotInputs,
  getWeaponForSlot,
  getWeaponSlotIds,
  slotLabel
} from './data.js';
import { buildHallOfFameEntries, buildOverviewRows, getAttackRowKey } from './compare-utils.js';
import { getMainZone, getZoneDisplayedShots, getZoneOutcomeKind, summarizeZoneDamage } from './zone-damage.js';
import { createSlotBadge, renderEnemyDetails } from './rendering.js';

function getEmptyCalculationMessage(slot) {
  const weapon = getWeaponForSlot(slot);
  const enemy = calculatorState.selectedEnemy;
  const zone = getSelectedZone();
  const selectedAttacks = getSelectedAttacks(slot);

  if (!weapon) {
    return 'Add a weapon to see calculations';
  }

  if (!enemy) {
    return 'Select an enemy to see calculations';
  }

  if (!zone) {
    return 'Select an enemy zone to see calculations';
  }

  if (selectedAttacks.length === 0) {
    return `Select one or more attack rows of ${weapon.name}`;
  }

  return 'Select weapon attack(s) and an enemy zone to see calculations';
}

export function calculateDamage(slot) {
  const weapon = getWeaponForSlot(slot);
  const enemy = calculatorState.selectedEnemy;
  const zone = getSelectedZone();

  if (!weapon || !enemy || !enemy.zones || !zone) {
    return null;
  }

  const selectedAttacks = getSelectedAttacks(slot);
  if (selectedAttacks.length === 0) {
    return null;
  }

  return {
    slot,
    weapon,
    enemy,
    zone,
    selectedAttacks,
    attackKeys: selectedAttacks.map((attack) => getAttackRowKey(attack)),
    ...summarizeZoneDamage({
      zone,
      mainZone: getMainZone(enemy.zones),
      enemyMainHealth: parseInt(enemy.health, 10) || 0,
      selectedAttacks,
      hitCounts: getAttackHitCounts(slot, selectedAttacks)
    })
  };
}

function appendAttackCard(container, slot, attack, attackKey, index, zone) {
  const attackCard = document.createElement('div');
  attackCard.className = 'calc-attack-card';
  attackCard.dataset.attackIndex = index;

  const leftContent = document.createElement('div');
  leftContent.className = 'calc-attack-content';

  const attackName = document.createElement('div');
  attackName.className = 'calc-attack-name';
  attackName.textContent = attack.name;
  leftContent.appendChild(attackName);

  const apMultiText = attack.ap < attack.av ? '0 (AP < AV)' :
    attack.ap === attack.av ? '0.65 (AP = AV)' :
      '1.0 (AP > AV)';
  const exMultText = attack.isExplosion
    ? (attack.explosionModifier === 0 ? '0 (immune)' : `${attack.explosionModifier} (ExMult)`)
    : '1.0';
  const resolvedAgainst = attack.fallbackToMain ? 'Main zone: ' : '';
  const formulaText = `= floor(${resolvedAgainst}((${attack.dmg} × (1 - ${attack.durPercent})) + (${attack.dur} × ${attack.durPercent})) × ${apMultiText} × ${exMultText}) = floor(${attack.unroundedDamage.toFixed(2)}) = ${attack.resolvedDamage}`;

  const damageResult = document.createElement('div');
  damageResult.className = 'calc-damage-line';

  const damageValue = document.createElement('span');
  damageValue.className = attack.damage > 0 ? 'calc-damage-value' : 'calc-damage-value muted';
  damageValue.textContent = `Zone damage: ${attack.damage}`;
  damageResult.appendChild(damageValue);

  const damageCalc = document.createElement('span');
  damageCalc.className = 'calc-formula';
  damageCalc.textContent = attack.fallbackToMain
    ? '(this part is not affected by explosions; the Main zone takes the explosion)'
    : formulaText;
  damageResult.appendChild(damageCalc);
  leftContent.appendChild(damageResult);

  const mainDamageResult = document.createElement('div');
  mainDamageResult.className = 'calc-main-damage-line';

  const mainDamageValue = document.createElement('span');
  mainDamageValue.className = attack.damageToMain > 0 ? 'calc-main-damage-value' : 'calc-main-damage-value muted';
  mainDamageValue.textContent = `Main health damage: ${attack.damageToMain || 0}`;
  mainDamageResult.appendChild(mainDamageValue);

  if (attack.damageToMain > 0 || attack.fallbackToMain) {
    const mainDamageCalc = document.createElement('span');
    mainDamageCalc.className = 'calc-formula';
    mainDamageCalc.textContent = attack.fallbackToMain
      ? formulaText
      : `= ceil(${attack.damage} × ${attack.toMainPercent})${zone?.MainCap ? ', capped at the part\'s remaining HP (MainCap)' : ''}`;
    mainDamageResult.appendChild(mainDamageCalc);
  }

  leftContent.appendChild(mainDamageResult);
  attackCard.appendChild(leftContent);

  const inputContainer = document.createElement('div');
  inputContainer.className = 'calc-hits-control';

  // Pellet attacks (shotguns): hits are the pellets of one shot that hit this zone
  const pellets = getAttackPellets(slot, attackKey);
  const hitsLabel = document.createElement('div');
  hitsLabel.className = 'calc-hits-label';
  hitsLabel.textContent = pellets ? 'Pellets hit' : 'Hits';
  if (pellets) hitsLabel.title = `${pellets} pellets per shot. Shots are counted as full shots with this many pellets on the zone.`;
  inputContainer.appendChild(hitsLabel);

  const hitsContainer = document.createElement('div');
  hitsContainer.className = 'calc-hits-container';

  const hitsDisplay = document.createElement('div');
  hitsDisplay.className = 'calc-hits-display';
  hitsDisplay.textContent = pellets ? `${attack.hits}/${pellets}` : attack.hits;

  const rerenderCalculationViews = () => {
    renderEnemyDetails();
    renderCalculation();
  };

  const downButton = document.createElement('button');
  downButton.className = 'calc-hits-btn';
  downButton.textContent = '◀';
  downButton.addEventListener('click', () => {
    adjustAttackHitCount(slot, attackKey, -1);
    rerenderCalculationViews();
  });
  hitsContainer.appendChild(downButton);

  hitsContainer.appendChild(hitsDisplay);

  const upButton = document.createElement('button');
  upButton.className = 'calc-hits-btn';
  upButton.textContent = '▶';
  upButton.addEventListener('click', () => {
    adjustAttackHitCount(slot, attackKey, 1);
    rerenderCalculationViews();
  });
  hitsContainer.appendChild(upButton);

  inputContainer.appendChild(hitsContainer);
  attackCard.appendChild(inputContainer);

  if (attack.hits !== 1) {
    const totalDamageForAttack = document.createElement('div');
    totalDamageForAttack.className = 'calc-main-damage-line';
    totalDamageForAttack.textContent = `Total: ${attack.damage * attack.hits} zone damage, ${attack.damageToMain * attack.hits} main damage`;
    totalDamageForAttack.classList.add('calc-damage-value', 'muted');
    leftContent.appendChild(totalDamageForAttack);
  }

  container.appendChild(attackCard);
}

function appendTotalCard(container, results) {
  const {
    totalDamagePerCycle,
    totalDamageToMainPerCycle,
    zoneHealth,
    zoneCon,
    enemyMainHealth,
    killSummary
  } = results;

  const totalCard = document.createElement('div');
  totalCard.className = 'calc-total-card';

  const totalDamage = document.createElement('div');
  totalDamage.className = 'calc-total-damage';
  totalDamage.textContent = 'Total Combined Damage per Cycle';
  totalCard.appendChild(totalDamage);

  const combinedDamage = document.createElement('div');
  combinedDamage.className = 'calc-combined-display';

  const zoneDamageContainer = document.createElement('div');
  zoneDamageContainer.className = 'calc-damage-section';

  const zoneLabel = document.createElement('div');
  zoneLabel.className = 'calc-section-label';
  zoneLabel.textContent = 'Zone:';
  zoneDamageContainer.appendChild(zoneLabel);

  const zoneDamageDisplay = document.createElement('div');
  zoneDamageDisplay.className = 'calc-damage-fraction-wrapper';

  if (totalDamagePerCycle > 0 && killSummary.zoneShotsToKill !== null) {
    const fraction = document.createElement('div');
    fraction.className = 'calc-fraction';

    const numerator = document.createElement('div');
    numerator.className = 'calc-fraction-numerator';
    numerator.textContent = `${zoneHealth}`;

    const denominator = document.createElement('div');
    denominator.className = 'calc-fraction-denominator';
    denominator.textContent = `${totalDamagePerCycle}`;

    fraction.appendChild(numerator);
    fraction.appendChild(denominator);

    const result = document.createElement('div');
    result.className = 'calc-result-wrapper';

    const resultLine = document.createElement('div');
    resultLine.className = 'calc-result-line';
    resultLine.textContent = `= ${(zoneHealth / totalDamagePerCycle).toFixed(2)} (${killSummary.zoneShotsToKill}) shots`;

    const shotsText = document.createElement('div');
    shotsText.className = 'calc-result-text';
    shotsText.textContent = 'shots to destroy';

    result.appendChild(resultLine);
    result.appendChild(shotsText);

    zoneDamageDisplay.appendChild(fraction);
    zoneDamageDisplay.appendChild(result);

    if (zoneCon > 0 && killSummary.zoneShotsToKillWithCon !== null) {
      const conFraction = document.createElement('div');
      conFraction.className = 'calc-fraction';

      const conNumerator = document.createElement('div');
      conNumerator.className = 'calc-fraction-numerator';
      conNumerator.textContent = `${zoneHealth + zoneCon}`;

      const conDenominator = document.createElement('div');
      conDenominator.className = 'calc-fraction-denominator';
      conDenominator.textContent = `${totalDamagePerCycle}`;

      conFraction.appendChild(conNumerator);
      conFraction.appendChild(conDenominator);

      const conResult = document.createElement('div');
      conResult.className = 'calc-result-wrapper';

      const conResultLine = document.createElement('div');
      conResultLine.className = 'calc-result-line';
      conResultLine.textContent = `= ${((zoneHealth + zoneCon) / totalDamagePerCycle).toFixed(2)} (${killSummary.zoneShotsToKillWithCon}) shots`;

      const conShotsText = document.createElement('div');
      conShotsText.className = 'calc-result-text';
      conShotsText.textContent = 'shots to deplete constitution';

      conResult.appendChild(conResultLine);
      conResult.appendChild(conShotsText);

      zoneDamageDisplay.appendChild(conFraction);
      zoneDamageDisplay.appendChild(conResult);
    }

    zoneDamageDisplay.classList.add('calc-damage-value');
  } else {
    zoneDamageDisplay.textContent = `${totalDamagePerCycle}`;
    zoneDamageDisplay.classList.add('calc-damage-value', 'muted');
  }
  zoneDamageContainer.appendChild(zoneDamageDisplay);
  combinedDamage.appendChild(zoneDamageContainer);

  const mainDamageContainer = document.createElement('div');
  mainDamageContainer.className = 'calc-damage-section';

  const mainLabel = document.createElement('div');
  mainLabel.className = 'calc-section-label';
  mainLabel.textContent = 'Main:';
  mainDamageContainer.appendChild(mainLabel);

  const mainDamageDisplay = document.createElement('div');
  mainDamageDisplay.className = 'calc-damage-fraction-wrapper';

  if (totalDamageToMainPerCycle > 0 && enemyMainHealth > 0 && killSummary.mainShotsToKill !== null) {
    const fraction = document.createElement('div');
    fraction.className = 'calc-fraction';

    const numerator = document.createElement('div');
    numerator.className = 'calc-fraction-numerator';
    numerator.textContent = `${enemyMainHealth}`;

    const denominator = document.createElement('div');
    denominator.className = 'calc-fraction-denominator';
    denominator.textContent = `${totalDamageToMainPerCycle}`;

    fraction.appendChild(numerator);
    fraction.appendChild(denominator);

    const result = document.createElement('div');
    result.className = 'calc-result-wrapper';

    const resultLine = document.createElement('div');
    resultLine.className = 'calc-result-line';
    resultLine.textContent = killSummary.mainShotsToKill === killSummary.uncappedMainShotsToKill
      ? `= ${(enemyMainHealth / totalDamageToMainPerCycle).toFixed(2)} (${killSummary.mainShotsToKill}) shots`
      : `= ${killSummary.mainShotsToKill} shots (MainCap limits the hit that breaks the part)`;

    const shotsText = document.createElement('div');
    shotsText.className = 'calc-result-text';
    shotsText.textContent = 'shots to destroy';

    result.appendChild(resultLine);
    result.appendChild(shotsText);

    mainDamageDisplay.appendChild(fraction);
    mainDamageDisplay.appendChild(result);
    mainDamageDisplay.classList.add('calc-main-damage-value');
  } else {
    mainDamageDisplay.textContent = `${totalDamageToMainPerCycle}`;
    mainDamageDisplay.classList.add('calc-main-damage-value', 'muted');
    if (killSummary.mainCapped) {
      const capNote = document.createElement('div');
      capNote.className = 'calc-result-text';
      capNote.textContent = `MainCap: this part breaks after ${killSummary.zoneShotsToKill} shots, before main would die (${killSummary.uncappedMainShotsToKill} shots uncapped)`;
      mainDamageDisplay.appendChild(capNote);
    }
  }
  mainDamageContainer.appendChild(mainDamageDisplay);

  combinedDamage.appendChild(mainDamageContainer);
  totalCard.appendChild(combinedDamage);

  const outcomeKind = getZoneOutcomeKind({
    zone: results.zone,
    totalDamagePerCycle,
    totalDamageToMainPerCycle,
    killSummary
  });
  if (outcomeKind === 'fatal') {
    const killShots = getZoneDisplayedShots(outcomeKind, killSummary);
    if (killShots !== null) {
      const killLine = document.createElement('div');
      killLine.className = 'calc-result-line';
      const viaMain = killSummary.mainShotsToKill !== null
        && (killSummary.zoneShotsToKill === null || killSummary.mainShotsToKill < killSummary.zoneShotsToKill);
      killLine.textContent = `Kill in ${killShots} shot${killShots === 1 ? '' : 's'}${viaMain ? ' (main health depletes before this part breaks)' : ''}`;
      totalCard.appendChild(killLine);
    }
  }

  container.appendChild(totalCard);
}

function renderCalculationContent(container, slot, results) {
  results.attackDetails.forEach((attack, index) => {
    appendAttackCard(container, slot, attack, results.attackKeys[index], index, results.zone);
  });

  appendTotalCard(container, results);
}

function appendEmptyCalculationState(container, slot) {
  const emptyState = document.createElement('div');
  emptyState.textContent = getEmptyCalculationMessage(slot);
  emptyState.style.color = 'var(--muted)';
  emptyState.style.padding = '16px';
  container.appendChild(emptyState);
}

function renderComparePanel(container, slot, results) {
  const panel = document.createElement('section');
  panel.className = 'calc-compare-panel';

  const heading = document.createElement('div');
  heading.className = 'calc-compare-heading';

  heading.appendChild(createSlotBadge(slot));

  const title = document.createElement('div');
  title.className = 'calc-compare-title';
  title.textContent = getWeaponForSlot(slot)?.name || `Weapon ${slotLabel(slot)}`;
  heading.appendChild(title);

  panel.appendChild(heading);

  const body = document.createElement('div');
  body.className = 'calc-compare-body';
  panel.appendChild(body);

  if (!results) {
    appendEmptyCalculationState(body, slot);
  } else {
    renderCalculationContent(body, slot, results);
  }

  container.appendChild(panel);
}

function capitalizeWord(value) {
  if (!value) {
    return '';
  }

  return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatHallOfFameValue(value) {
  return value === null || value === undefined ? '-' : String(value);
}

function getHallOfFameOutcomeLabel(entry) {
  const outcomeKind = entry.row?.metrics?.bySlot?.[entry.slotId]?.outcomeKind;
  if (!outcomeKind) {
    return entry.row?.zone?.zone_name === 'Main' ? 'Main' : 'Unavailable';
  }

  return capitalizeWord(outcomeKind === 'fatal' ? 'Kill' : outcomeKind);
}

function buildHallOfFameAdvantageText(entry) {
  if (entry.advantage.kind === 'only') {
    return 'only weapon that damages it';
  }

  const margin = entry.advantage.margin;
  return `${margin} shot${margin === 1 ? '' : 's'} fewer than the next best`;
}

function appendHallOfFameEntry(list, entry, slotIds) {
  const item = document.createElement('div');
  item.className = 'calc-hof-entry';

  const header = document.createElement('div');
  header.className = 'calc-hof-entry-header';
  header.textContent = `${entry.row.enemyName} — ${entry.row.zone?.wikiPart?.replace(/\s*\(\d+\)$/, '') || entry.row.zone?.zone_name || 'Zone'}`;
  item.appendChild(header);

  const meta = document.createElement('div');
  meta.className = 'calc-hof-entry-meta';
  meta.textContent = `${entry.row.faction} • ${getHallOfFameOutcomeLabel(entry)}`;
  item.appendChild(meta);

  const values = document.createElement('div');
  values.className = 'calc-hof-entry-values';
  const shots = slotIds.map((slotId) =>
    `${slotLabel(slotId)}: ${formatHallOfFameValue(entry.row.metrics?.bySlot?.[slotId]?.shotsToKill)}`);
  values.textContent = `Shots ${shots.join(' • ')} — ${buildHallOfFameAdvantageText(entry)}`;
  item.appendChild(values);

  list.appendChild(item);
}

function renderHallOfFamePanel(container, slotId, entries, slotIds) {
  const panel = document.createElement('section');
  panel.className = 'calc-compare-panel calc-hof-panel';

  const heading = document.createElement('div');
  heading.className = 'calc-compare-heading';
  heading.appendChild(createSlotBadge(slotId));

  const title = document.createElement('div');
  title.className = 'calc-compare-title';
  title.textContent = `${getWeaponForSlot(slotId)?.name || `Weapon ${slotLabel(slotId)}`}: best zones against the other weapons`;
  heading.appendChild(title);

  panel.appendChild(heading);

  const body = document.createElement('div');
  body.className = 'calc-compare-body calc-hof-body';
  panel.appendChild(body);

  if (entries.length === 0) {
    const emptyState = document.createElement('div');
    emptyState.className = 'muted';
    emptyState.textContent = 'No zone where this weapon needs fewer shots than every other weapon';
    body.appendChild(emptyState);
    container.appendChild(panel);
    return;
  }

  entries.forEach((entry) => appendHallOfFameEntry(body, entry, slotIds));
  container.appendChild(panel);
}

// Overview: with two or more weapons, each weapon's best zones against the others
function renderOverviewCalculation(container) {
  const slots = getSlotInputs();
  const slotIds = slots.map((slot) => slot.id);
  if (slotIds.length < 2) {
    appendEmptyCalculationState(container, slotIds[0]);
    if (slotIds.length === 1) {
      container.lastChild.textContent = 'Add a second weapon to see where each weapon does best';
    }
    return;
  }

  const rows = buildOverviewRows({
    units: getEnemyOptions(),
    scope: calculatorState.overviewScope,
    slots
  });

  const hallOfFame = buildHallOfFameEntries(rows, { slotIds, limit: 5 });

  const wrapper = document.createElement('div');
  wrapper.className = 'calc-compare-results calc-overview-results';
  slotIds.forEach((slotId) => renderHallOfFamePanel(wrapper, slotId, hallOfFame[slotId], slotIds));
  container.appendChild(wrapper);
}

export function renderCalculation() {
  const container = document.getElementById('calculator-result');
  if (!container) {
    return;
  }

  container.innerHTML = '';

  if (calculatorState.enemyView === 'overview') {
    renderOverviewCalculation(container);
    return;
  }

  const slotIds = getWeaponSlotIds();
  if (slotIds.length === 0) {
    appendEmptyCalculationState(container, null);
    return;
  }

  if (slotIds.length === 1) {
    const results = calculateDamage(slotIds[0]);
    if (!results) {
      appendEmptyCalculationState(container, slotIds[0]);
      return;
    }
    renderCalculationContent(container, slotIds[0], results);
    return;
  }

  // One panel per weapon
  const compareWrapper = document.createElement('div');
  compareWrapper.className = 'calc-compare-results';
  slotIds.forEach((slotId) => renderComparePanel(compareWrapper, slotId, calculateDamage(slotId)));
  container.appendChild(compareWrapper);
}
