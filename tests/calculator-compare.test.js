import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildHallOfFameEntries,
  buildOverviewRows,
  buildZoneMetrics,
  getAttackRowKey,
  getDefaultSelectedAttackKeys,
  getPreferredZoneIndex,
  shotsSortKey,
  sortEnemyZoneRows
} from '../calculator/compare-utils.js';

function makeAttackRow(name, damage, ap = 2) {
  return {
    'Atk Type': 'Projectile',
    'Atk Name': name,
    DMG: damage,
    DUR: 0,
    AP: ap,
    DF: 10,
    ST: 10,
    PF: 10
  };
}

function makeZone(zoneName, {
  health = 300,
  isFatal = false,
  av = 1,
  toMainPercent = 0
} = {}) {
  return {
    zone_name: zoneName,
    health,
    Con: 0,
    AV: av,
    'Dur%': 0,
    'ToMain%': toMainPercent,
    ExTarget: 'Part',
    ExMult: 1,
    IsFatal: isFatal
  };
}

function slot(id, damage, { ap = 2, hits = [1] } = {}) {
  return { id, weapon: { name: id }, selectedAttacks: [makeAttackRow(id, damage, ap)], hitCounts: hits };
}

// A row for the sort and hall-of-fame tests: { slotId: [outcomeKind, shots] }
function makeRow(zoneIndex, zoneName, bySlotValues = {}, { enemyName = 'Sample Enemy', advantageBySlot = {} } = {}) {
  const bySlot = {};
  Object.entries(bySlotValues).forEach(([id, [outcomeKind, shotsToKill]]) => {
    bySlot[id] = { outcomeKind, shotsToKill };
  });
  return {
    faction: 'Terminids',
    enemyName,
    zoneIndex,
    zone: { zone_name: zoneName },
    metrics: { bySlot, bestSlots: [], advantageBySlot }
  };
}

test('getDefaultSelectedAttackKeys auto-selects a lone attack row only', () => {
  const loneAttack = makeAttackRow('Single', 100);

  assert.deepEqual(
    getDefaultSelectedAttackKeys({ rows: [loneAttack] }),
    [getAttackRowKey(loneAttack)]
  );

  assert.deepEqual(
    getDefaultSelectedAttackKeys({ rows: [loneAttack, makeAttackRow('Extra', 50)] }),
    []
  );
});

test('getPreferredZoneIndex prefers head, then fatal, then main, then first row', () => {
  assert.equal(getPreferredZoneIndex({
    zones: [
      { zone_name: 'torso', IsFatal: false },
      { zone_name: 'left head plate', IsFatal: false },
      { zone_name: 'Main', IsFatal: true }
    ]
  }), 1);

  assert.equal(getPreferredZoneIndex({
    zones: [
      { zone_name: 'torso', IsFatal: false },
      { zone_name: 'weakpoint', IsFatal: true },
      { zone_name: 'Main', IsFatal: false }
    ]
  }), 1);

  assert.equal(getPreferredZoneIndex({
    zones: [
      { zone_name: 'torso', IsFatal: false },
      { zone_name: 'Main', IsFatal: false }
    ]
  }), 1);

  assert.equal(getPreferredZoneIndex({
    zones: [
      { zone_name: 'torso', IsFatal: false },
      { zone_name: 'arm', IsFatal: false }
    ]
  }), 0);
});

test('buildZoneMetrics computes shots for every weapon and marks the fewest', () => {
  const metrics = buildZoneMetrics({
    zone: makeZone('arm'),
    enemyMainHealth: 1000,
    slots: [slot('w1', 100), slot('w2', 150), slot('w3', 300)]
  });

  assert.equal(metrics.bySlot.w1.shotsToKill, 3);
  assert.equal(metrics.bySlot.w2.shotsToKill, 2);
  assert.equal(metrics.bySlot.w3.shotsToKill, 1);
  assert.deepEqual(metrics.bestSlots, ['w3']);
  assert.deepEqual(metrics.advantageBySlot.w3, { kind: 'win', margin: 1 });
  assert.equal(metrics.advantageBySlot.w1, null);
});

test('buildZoneMetrics marks no best weapon when all weapons tie or there is one weapon', () => {
  const tie = buildZoneMetrics({
    zone: makeZone('arm'),
    enemyMainHealth: 1000,
    slots: [slot('w1', 100), slot('w2', 100)]
  });
  assert.deepEqual(tie.bestSlots, []);
  assert.equal(tie.advantageBySlot.w1, null);

  const single = buildZoneMetrics({
    zone: makeZone('arm'),
    enemyMainHealth: 1000,
    slots: [slot('w1', 100)]
  });
  assert.deepEqual(single.bestSlots, []);
  assert.equal(single.advantageBySlot.w1, null);
});

test('buildZoneMetrics honors hit counts for each weapon', () => {
  const metrics = buildZoneMetrics({
    zone: makeZone('arm'),
    enemyMainHealth: 1000,
    slots: [slot('w1', 100, { hits: [2] }), slot('w2', 100)]
  });

  assert.equal(metrics.bySlot.w1.zoneSummary.totalDamagePerCycle, 200);
  assert.equal(metrics.bySlot.w1.shotsToKill, 2);
  assert.equal(metrics.bySlot.w2.shotsToKill, 3);
});

test('buildZoneMetrics marks the only weapon that damages a zone', () => {
  const metrics = buildZoneMetrics({
    zone: makeZone('plate', { av: 3 }),
    enemyMainHealth: 1000,
    slots: [slot('w1', 100, { ap: 2 }), slot('w2', 100, { ap: 4 })]
  });

  assert.equal(metrics.bySlot.w1.shotsToKill, null);
  assert.equal(metrics.bySlot.w2.shotsToKill, 3);
  assert.deepEqual(metrics.bestSlots, ['w2']);
  assert.equal(metrics.advantageBySlot.w2.kind, 'only');
});

test('buildOverviewRows flattens the zones of the given units', () => {
  const units = [
    { faction: 'Terminids', name: 'Stalker', health: 800, zones: [makeZone('Main'), makeZone('head', { isFatal: true })] },
    { faction: 'Automatons', name: 'Devastator', health: 900, zones: [makeZone('Main')] }
  ];
  const slots = [slot('w1', 100), slot('w2', 100)];

  const rows = buildOverviewRows({ units, slots });
  assert.deepEqual(
    rows.map((row) => `${row.faction}:${row.enemyName}:${row.zone.zone_name}`),
    ['Terminids:Stalker:Main', 'Terminids:Stalker:head', 'Automatons:Devastator:Main']
  );
  assert.equal(rows[0].unit, units[0]);
});

test('sortEnemyZoneRows sorts a weapon Shots column and keeps rows without a result last', () => {
  const rows = [
    makeRow(0, 'slow', { w1: ['limb', 1], w2: ['limb', 4] }),
    makeRow(1, 'fast', { w1: ['limb', 5], w2: ['limb', 2] }),
    makeRow(2, 'none', { w1: ['limb', 2], w2: [null, null] })
  ];

  const ascending = sortEnemyZoneRows(rows, { slotIds: ['w1', 'w2'], sortKey: shotsSortKey('w2'), sortDir: 'asc' });
  assert.deepEqual(ascending.map((row) => row.zone.zone_name), ['fast', 'slow', 'none']);

  const descending = sortEnemyZoneRows(rows, { slotIds: ['w1', 'w2'], sortKey: shotsSortKey('w2'), sortDir: 'desc' });
  assert.deepEqual(descending.map((row) => row.zone.zone_name), ['slow', 'fast', 'none']);
});

test('sortEnemyZoneRows groups by the outcome of the sorted weapon, else the first weapon', () => {
  const rows = [
    makeRow(0, 'utility', { w1: ['utility', 1], w2: ['fatal', 3] }),
    makeRow(1, 'fatal-slow', { w1: ['fatal', 2], w2: ['utility', 1] }),
    makeRow(2, 'torso', { w1: ['main', 1], w2: ['main', 1] }),
    makeRow(3, 'fatal-fast', { w1: ['fatal', 1], w2: ['utility', 2] })
  ];

  const byFirst = sortEnemyZoneRows(rows, { slotIds: ['w1', 'w2'], sortKey: 'zone_name', groupMode: 'outcome' });
  assert.deepEqual(byFirst.map((row) => row.zone.zone_name), ['fatal-fast', 'fatal-slow', 'torso', 'utility']);
  assert.deepEqual(byFirst.map((row) => row.groupStart), [false, false, true, true]);

  const bySecond = sortEnemyZoneRows(rows, { slotIds: ['w1', 'w2'], sortKey: shotsSortKey('w2'), groupMode: 'outcome' });
  assert.deepEqual(bySecond.map((row) => row.zone.zone_name), ['utility', 'torso', 'fatal-slow', 'fatal-fast']);
});

test('sortEnemyZoneRows keeps the literal Main zone first unless pinning is off', () => {
  const rows = [
    makeRow(0, 'arm', { w1: ['limb', 2] }),
    makeRow(1, 'Main', { w1: ['main', 9] }),
    makeRow(2, 'head', { w1: ['fatal', 6] })
  ];

  const pinned = sortEnemyZoneRows(rows, { slotIds: ['w1'], sortKey: shotsSortKey('w1'), sortDir: 'desc' });
  assert.deepEqual(pinned.map((row) => row.zone.zone_name), ['Main', 'head', 'arm']);

  const unpinned = sortEnemyZoneRows(rows, { slotIds: ['w1'], sortKey: shotsSortKey('w1'), sortDir: 'asc', pinMain: false });
  assert.deepEqual(unpinned.map((row) => row.zone.zone_name), ['arm', 'head', 'Main']);
});

test('buildHallOfFameEntries prefers lethal rows before non-lethal rows', () => {
  const rows = [
    makeRow(0, 'arm', { w1: ['limb', 5], w2: ['limb', 1] }, { enemyName: 'Arm Target', advantageBySlot: { w2: { kind: 'win', margin: 4 } } }),
    makeRow(1, 'head', { w1: ['fatal', 2], w2: ['fatal', 1] }, { enemyName: 'Fatal Target', advantageBySlot: { w2: { kind: 'win', margin: 1 } } })
  ];
  rows[1].zone.IsFatal = true;

  const hallOfFame = buildHallOfFameEntries(rows, { slotIds: ['w1', 'w2'], limit: 2 });

  assert.equal(hallOfFame.w1.length, 0);
  assert.deepEqual(hallOfFame.w2.map((entry) => entry.row.enemyName), ['Fatal Target', 'Arm Target']);
});

test('buildHallOfFameEntries takes one zone per enemy and outcome before repeats', () => {
  const win = (margin) => ({ w2: { kind: 'win', margin } });
  const rows = [
    makeRow(0, 'Left Hip', { w2: ['limb', 1] }, { enemyName: 'Gatekeeper', advantageBySlot: win(4) }),
    makeRow(1, 'Right Leg', { w2: ['limb', 1] }, { enemyName: 'Gatekeeper', advantageBySlot: win(3) }),
    makeRow(2, 'Main', { w2: ['main', 1] }, { enemyName: 'Gatekeeper', advantageBySlot: win(2) }),
    makeRow(3, 'Arm', { w2: ['limb', 1] }, { enemyName: 'Raider', advantageBySlot: win(1) })
  ];

  const hallOfFame = buildHallOfFameEntries(rows, { slotIds: ['w2'], limit: 3 });

  assert.deepEqual(
    hallOfFame.w2.map((entry) => `${entry.row.enemyName}:${entry.outcomeKind}:${entry.row.zone.zone_name}`),
    ['Gatekeeper:main:Main', 'Gatekeeper:limb:Left Hip', 'Raider:limb:Arm']
  );
});

test('groupOverviewRowsByUnit keeps each unit with its zones, Main first', async () => {
  const { groupOverviewRowsByUnit } = await import('../calculator/compare-utils.js');
  const units = [
    { faction: 'Terminids', name: 'Stalker', health: 800, zones: [makeZone('Main', { health: 800 }), makeZone('head', { isFatal: true, health: 300 })] },
    { faction: 'Automatons', name: 'Devastator', health: 900, zones: [makeZone('Main', { health: 900 }), makeZone('arm', { health: 50 })] }
  ];
  const slots = [slot('w1', 100), slot('w2', 50)];
  const rows = buildOverviewRows({ units, slots });

  const byRoster = groupOverviewRowsByUnit(rows, { slotIds: ['w1', 'w2'] });
  assert.deepEqual(byRoster.map((g) => g.unit.name), ['Stalker', 'Devastator']);
  assert.deepEqual(byRoster[0].rows.map((r) => r.zone.zone_name), ['Main', 'head']);

  // Sorted by shots: the unit with the zone that needs the fewest shots comes first; Main stays first in a unit
  const byShots = groupOverviewRowsByUnit(rows, { slotIds: ['w1', 'w2'], sortKey: 'shots:w1', sortDir: 'asc' });
  assert.deepEqual(byShots.map((g) => g.unit.name), ['Devastator', 'Stalker']);
  assert.equal(byShots[0].rows[0].zone.zone_name, 'Main');
});
