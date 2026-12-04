import test from 'node:test';
import assert from 'node:assert/strict';

import { buildKillSummary, calculateShotsToKill } from '../calculator/summary.js';
import {
  calculateAttackAgainstZone,
  getZoneDisplayedShots,
  getZoneOutcomeDescription,
  getZoneOutcomeLabel,
  getZoneOutcomeKind,
  summarizeZoneDamage
} from '../calculator/zone-damage.js';

const BURST = {
  'Atk Name': 'Burst',
  'Atk Type': 'Projectile',
  DMG: 100,
  DUR: 0,
  AP: 2
};

function makeZone(overrides = {}) {
  return {
    health: 300,
    Con: 0,
    AV: 1,
    'Dur%': 0,
    'ToMain%': 0,
    ExTarget: 'Part',
    ExMult: 1,
    IsFatal: false,
    MainCap: 0,
    ...overrides
  };
}

function outcomeFor(zone, summary) {
  return getZoneOutcomeKind({
    zone,
    totalDamagePerCycle: summary.totalDamagePerCycle,
    totalDamageToMainPerCycle: summary.totalDamageToMainPerCycle,
    killSummary: summary.killSummary
  });
}

test('calculateShotsToKill rounds up to the next full firing cycle', () => {
  assert.equal(calculateShotsToKill(300, 100), 3);
  assert.equal(calculateShotsToKill(301, 100), 4);
});

test('buildKillSummary has no fire-rate fields', () => {
  const summary = buildKillSummary({
    zoneHealth: 300,
    zoneCon: 0,
    enemyMainHealth: 0,
    totalDamagePerCycle: 100,
    totalDamageToMainPerCycle: 0
  });

  assert.equal(summary.zoneShotsToKill, 3);
  assert.equal('hasRpm' in summary, false);
  assert.equal('zoneTtkSeconds' in summary, false);
});

test('buildKillSummary skips constitution shots when zone health is unknown', () => {
  const summary = buildKillSummary({
    zoneHealth: -1,
    zoneCon: 500,
    enemyMainHealth: 1000,
    totalDamagePerCycle: 100,
    totalDamageToMainPerCycle: 0
  });

  assert.equal(summary.zoneShotsToKill, null);
  assert.equal(summary.zoneShotsToKillWithCon, null);
});

test('summarizeZoneDamage computes row-level part shots from selected attacks', () => {
  const summary = summarizeZoneDamage({
    zone: makeZone(),
    enemyMainHealth: 1000,
    selectedAttacks: [BURST]
  });

  assert.equal(summary.totalDamagePerCycle, 100);
  assert.equal(summary.killSummary.zoneShotsToKill, 3);
});

test('getZoneOutcomeKind marks parts that break before a main kill as limb-relevant', () => {
  const zone = makeZone({ 'ToMain%': 0.5 });
  const summary = summarizeZoneDamage({ zone, enemyMainHealth: 200, selectedAttacks: [BURST] });

  assert.equal(outcomeFor(zone, summary), 'limb');
  assert.equal(getZoneDisplayedShots('limb', summary.killSummary), 3);
});

test('getZoneOutcomeKind keeps main label when the part can kill main before it breaks', () => {
  const zone = makeZone({ 'ToMain%': 1 });
  const summary = summarizeZoneDamage({ zone, enemyMainHealth: 200, selectedAttacks: [BURST] });

  assert.equal(outcomeFor(zone, summary), 'main');
  assert.equal(getZoneDisplayedShots('main', summary.killSummary), 2);
});

test('getZoneOutcomeKind marks damageable non-fatal zones without main transfer as non-lethal', () => {
  const zone = makeZone();
  const summary = summarizeZoneDamage({ zone, enemyMainHealth: 200, selectedAttacks: [BURST] });

  assert.equal(outcomeFor(zone, summary), 'utility');
  assert.equal(getZoneDisplayedShots('utility', summary.killSummary), 3);
});

test('summarizeZoneDamage returns no part shots when selected attacks cannot penetrate the zone', () => {
  const zone = makeZone({ AV: 3 });
  const summary = summarizeZoneDamage({
    zone,
    enemyMainHealth: 200,
    selectedAttacks: [{ ...BURST, AP: 1 }]
  });

  assert.equal(summary.totalDamagePerCycle, 0);
  assert.equal(summary.killSummary.zoneShotsToKill, null);
  assert.equal(outcomeFor(zone, summary), null);
});

test('fatal zones with zero damage still behave as impossible, not instant kills', () => {
  const zone = makeZone({ health: 425, AV: 3, 'Dur%': 0.3, 'ToMain%': 1, ExTarget: 'Main', IsFatal: true });
  const summary = summarizeZoneDamage({
    zone,
    enemyMainHealth: 750,
    selectedAttacks: [{
      'Atk Name': '5.5x50mm FULL METAL JACKET_P',
      'Atk Type': 'projectile',
      DMG: 90,
      DUR: 22,
      AP: 2
    }]
  });

  const outcomeKind = outcomeFor(zone, summary);
  assert.equal(summary.totalDamagePerCycle, 0);
  assert.equal(summary.killSummary.zoneShotsToKill, null);
  assert.equal(outcomeKind, null);
  assert.equal(getZoneDisplayedShots(outcomeKind, summary.killSummary), null);
});

test('fatal zones report the main-health kill when main depletes before the part breaks', () => {
  // Agitator pelvis: zone 1400 HP, main 750 HP, full transfer to main.
  const zone = makeZone({ health: 1400, 'ToMain%': 1, IsFatal: true, MainCap: 1 });
  const summary = summarizeZoneDamage({ zone, enemyMainHealth: 750, selectedAttacks: [BURST] });

  assert.equal(summary.killSummary.zoneShotsToKill, 14);
  assert.equal(summary.killSummary.mainShotsToKill, 8);
  assert.equal(outcomeFor(zone, summary), 'fatal');
  assert.equal(getZoneDisplayedShots('fatal', summary.killSummary), 8);
});

test('fatal zones report the part kill when the part breaks first', () => {
  const zone = makeZone({ health: 300, 'ToMain%': 1, IsFatal: true });
  const summary = summarizeZoneDamage({ zone, enemyMainHealth: 750, selectedAttacks: [BURST] });

  assert.equal(getZoneDisplayedShots('fatal', summary.killSummary), 3);
});

test('MainCap stops main damage once the part is destroyed', () => {
  const zone = makeZone({ health: 300, 'ToMain%': 1, MainCap: 1 });
  const summary = summarizeZoneDamage({ zone, enemyMainHealth: 1000, selectedAttacks: [BURST] });

  assert.equal(summary.killSummary.zoneShotsToKill, 3);
  assert.equal(summary.killSummary.uncappedMainShotsToKill, 10);
  assert.equal(summary.killSummary.mainShotsToKill, null);
  assert.equal(summary.killSummary.mainCapped, true);
  assert.equal(outcomeFor(zone, summary), 'utility');
});

test('without MainCap the part keeps feeding main after it breaks', () => {
  const zone = makeZone({ health: 300, 'ToMain%': 1, MainCap: 0 });
  const summary = summarizeZoneDamage({ zone, enemyMainHealth: 1000, selectedAttacks: [BURST] });

  assert.equal(summary.killSummary.mainShotsToKill, 10);
  assert.equal(summary.killSummary.mainCapped, false);
  assert.equal(outcomeFor(zone, summary), 'limb');
});

test('MainCap does not apply when main dies before the part breaks', () => {
  const zone = makeZone({ health: 300, 'ToMain%': 1, MainCap: 1 });
  const summary = summarizeZoneDamage({ zone, enemyMainHealth: 200, selectedAttacks: [BURST] });

  assert.equal(summary.killSummary.mainShotsToKill, 2);
  assert.equal(summary.killSummary.mainCapped, false);
  assert.equal(outcomeFor(zone, summary), 'main');
});

test('zone outcome labels expose fixed badge text and row shot semantics', () => {
  assert.equal(getZoneOutcomeLabel('fatal'), 'Kill');
  assert.equal(getZoneOutcomeLabel('main'), 'Main');
  assert.equal(getZoneOutcomeLabel('limb'), 'Limb');
  assert.equal(getZoneOutcomeLabel('utility'), 'Part');

  assert.equal(getZoneOutcomeDescription('fatal'), 'Killing this part kills the enemy');
  assert.equal(getZoneOutcomeDescription('main'), 'This path kills through main health');
  assert.equal(getZoneOutcomeDescription('limb'), 'This part can be removed before main would die');
  assert.equal(getZoneOutcomeDescription('utility'), 'This part can be removed, but destroying it does not kill the enemy');

  assert.equal(getZoneDisplayedShots('fatal', { zoneShotsToKill: 1, mainShotsToKill: 3 }), 1);
  assert.equal(getZoneDisplayedShots('fatal', { zoneShotsToKill: 5, mainShotsToKill: 3 }), 3);
  assert.equal(getZoneDisplayedShots('fatal', { zoneShotsToKill: 5, mainShotsToKill: null }), 5);
  assert.equal(getZoneDisplayedShots('main', { zoneShotsToKill: 3, mainShotsToKill: 2 }), 2);
  assert.equal(getZoneDisplayedShots('limb', { zoneShotsToKill: 1, mainShotsToKill: 2 }), 1);
  assert.equal(getZoneDisplayedShots('utility', { zoneShotsToKill: 1, mainShotsToKill: null }), 1);
  assert.equal(getZoneDisplayedShots(null, { zoneShotsToKill: 1, mainShotsToKill: 1 }), null);
});

test('part damage is rounded down after the armor factor (OTL: 2 × 0.65 → 1, 3 × 0.65 → 1)', () => {
  const zone = makeZone({ AV: 4 });
  assert.equal(calculateAttackAgainstZone({ ...BURST, DMG: 2, AP: 4 }, zone).damage, 1);
  assert.equal(calculateAttackAgainstZone({ ...BURST, DMG: 3, AP: 4 }, zone).damage, 1);
  assert.equal(calculateAttackAgainstZone({ ...BURST, DMG: 90, AP: 4 }, zone).damage, 58);
});

test('rounding down ignores float noise', () => {
  // 100 × (1 - 0.71) = 28.999999999999996 in floating point
  const zone = makeZone({ 'Dur%': 0.71 });
  assert.equal(calculateAttackAgainstZone({ ...BURST, DMG: 100, DUR: 0 }, zone).damage, 29);
});

test('damage passed to main is rounded up (OTL: 1 damage at 70% → 1)', () => {
  const zone = makeZone({ 'ToMain%': 0.7 });
  assert.equal(calculateAttackAgainstZone({ ...BURST, DMG: 1 }, zone).damageToMain, 1);
  assert.equal(calculateAttackAgainstZone({ ...BURST, DMG: 101 }, zone).damageToMain, 71);
});

test('MainCap limits the breaking hit to the part\'s remaining HP', () => {
  // Hits pass 100, 100, then only the 50 HP left; total 250.
  const zone = makeZone({ health: 250, 'ToMain%': 1, MainCap: 1 });

  const exact = summarizeZoneDamage({ zone, enemyMainHealth: 250, selectedAttacks: [BURST] });
  assert.equal(exact.killSummary.mainShotsToKill, 3);

  const short = summarizeZoneDamage({ zone, enemyMainHealth: 260, selectedAttacks: [BURST] });
  assert.equal(short.killSummary.uncappedMainShotsToKill, 3);
  assert.equal(short.killSummary.mainShotsToKill, null);
  assert.equal(short.killSummary.mainCapped, true);
});

test('MainCap applies per hit inside a multi-hit cycle', () => {
  // Two 100-damage hits per cycle against a 150 HP capped part: 100 + 50 reach main, then nothing.
  const zone = makeZone({ health: 150, 'ToMain%': 1, MainCap: 1 });
  const ok = summarizeZoneDamage({ zone, enemyMainHealth: 150, selectedAttacks: [BURST], hitCounts: [2] });
  assert.equal(ok.killSummary.mainShotsToKill, 1);

  const tooMuch = summarizeZoneDamage({ zone, enemyMainHealth: 151, selectedAttacks: [BURST], hitCounts: [2] });
  assert.equal(tooMuch.killSummary.mainShotsToKill, null);
});

const MAIN_ZONE = makeZone({ zone_name: 'Main', health: 1000, AV: 1, 'Dur%': 0.5, ExMult: 0.5, 'ToMain%': 1, MainCap: 1 });
const BLAST = { 'Atk Name': 'Blast', 'Atk Type': 'Explosion', DMG: 200, DUR: 100, AP: 3 };

test('explosions on parts not affected by explosions go to main through the Main zone', () => {
  const part = makeZone({ zone_name: 'rear_armor_plates', health: 2200, AV: 4, 'Dur%': 0.75, ExMult: 0.75, ExTarget: 'Main', 'ToMain%': 0.75 });
  const result = calculateAttackAgainstZone(BLAST, part, 1, MAIN_ZONE);

  assert.equal(result.fallbackToMain, true);
  assert.equal(result.damage, 0);
  // Main zone: (200 × 0.5 + 100 × 0.5) × 1 (AP3 > AV1) × 0.5 = 75
  assert.equal(result.damageToMain, 75);

  const summary = summarizeZoneDamage({ zone: part, mainZone: MAIN_ZONE, enemyMainHealth: 1000, selectedAttacks: [BLAST] });
  assert.equal(summary.killSummary.zoneShotsToKill, null);
  assert.equal(summary.killSummary.mainShotsToKill, 14);
  assert.equal(outcomeFor(part, summary), 'main');
  assert.equal(getZoneDisplayedShots('main', summary.killSummary), 14);
});

test('projectiles and explosions on explosion-affected parts still use the part itself', () => {
  const plates = makeZone({ AV: 4, ExTarget: 'Main' });
  assert.equal(calculateAttackAgainstZone({ ...BURST, AP: 5 }, plates, 1, MAIN_ZONE).fallbackToMain, false);

  const leg = makeZone({ AV: 1, ExTarget: 'Part', ExMult: 1, 'ToMain%': 0.5 });
  const legHit = calculateAttackAgainstZone(BLAST, leg, 1, MAIN_ZONE);
  assert.equal(legHit.fallbackToMain, false);
  assert.equal(legHit.damage, 200);
  assert.equal(legHit.damageToMain, 100);
});

test('the Main zone takes explosions itself even when it has ExTarget Main', () => {
  const result = calculateAttackAgainstZone(BLAST, { ...MAIN_ZONE, ExTarget: 'Main' }, 1, MAIN_ZONE);
  assert.equal(result.fallbackToMain, false);
  assert.equal(result.damage, 75);
  assert.equal(result.damageToMain, 75);
});

