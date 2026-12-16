import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addWeapon,
  adjustAttackHitCount,
  attackPellets,
  getAttackHitCounts,
  removeWeapon,
  setSelectedAttack,
  slotLabel
} from '../calculator/data.js';
import { getAttackRowKey } from '../calculator/compare-utils.js';

const pelletRow = { 'Atk Type': 'projectile', 'Atk Name': 'SG-22_P', Pellets: '9', DMG: '54', DUR: '15', AP: '2' };
const slugRow = { 'Atk Type': 'projectile', 'Atk Name': 'SG-8S_P', Pellets: '', DMG: '330', DUR: '90', AP: '3' };

test('attackPellets reads the Pellets column (only above 1)', () => {
  assert.equal(attackPellets(pelletRow), 9);
  assert.equal(attackPellets(slugRow), null);
  assert.equal(attackPellets({ Pellets: '1' }), null);
});

test('pellet attacks start at the full volley and stay within it', () => {
  const slotId = addWeapon({ name: 'Punisher', rows: [pelletRow] });
  assert.deepEqual(getAttackHitCounts(slotId, [pelletRow]), [9]);

  const key = getAttackRowKey(pelletRow);
  assert.equal(adjustAttackHitCount(slotId, key, 1), 9);
  assert.equal(adjustAttackHitCount(slotId, key, -3), 6);
  assert.equal(adjustAttackHitCount(slotId, key, -20), 0);
  removeWeapon(slotId);
});

test('other attacks start at 1 hit, also when selected later', () => {
  const slotId = addWeapon({ name: 'Two rows', rows: [slugRow, pelletRow] });
  setSelectedAttack(slotId, getAttackRowKey(slugRow), true);
  setSelectedAttack(slotId, getAttackRowKey(pelletRow), true);
  assert.deepEqual(getAttackHitCounts(slotId, [slugRow, pelletRow]), [1, 9]);
  assert.equal(adjustAttackHitCount(slotId, getAttackRowKey(slugRow), 5), 6);
  removeWeapon(slotId);
});

test('the calculator holds any number of weapons, each once, labeled by position', () => {
  const ids = ['One', 'Two', 'Three'].map((name) => addWeapon({ name, rows: [slugRow] }));
  assert.equal(addWeapon({ name: 'Two', rows: [slugRow] }), ids[1]);
  assert.deepEqual(ids.map(slotLabel), ['A', 'B', 'C']);
  removeWeapon(ids[0]);
  assert.deepEqual([ids[1], ids[2]].map(slotLabel), ['A', 'B']);
  ids.forEach(removeWeapon);
});

test('hits can be 0: a missed projectile adds no damage, its explosion still does', async () => {
  const { summarizeZoneDamage } = await import('../calculator/zone-damage.js');
  const zone = { zone_name: 'Main', health: 1000, AV: 1, 'Dur%': 0, ExMult: 1, 'ToMain%': 1 };
  const projectile = { 'Atk Type': 'projectile', 'Atk Name': 'P', DMG: '300', DUR: '300', AP: '3' };
  const explosion = { 'Atk Type': 'explosion', 'Atk Name': 'P_IE', DMG: '100', DUR: '100', AP: '3' };
  const both = summarizeZoneDamage({ zone, enemyMainHealth: 1000, selectedAttacks: [projectile, explosion], hitCounts: [1, 1] });
  const missed = summarizeZoneDamage({ zone, enemyMainHealth: 1000, selectedAttacks: [projectile, explosion], hitCounts: [0, 1] });
  assert.equal(both.totalDamagePerCycle, 400);
  assert.equal(missed.totalDamagePerCycle, 100);
  assert.equal(missed.attackDetails[0].hits, 0);
});
