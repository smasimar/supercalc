import test from 'node:test';
import assert from 'node:assert/strict';

import {
  adjustAttackHitCount,
  attackPellets,
  getAttackHitCounts,
  setSelectedAttack,
  setSelectedWeapon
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
  setSelectedWeapon('A', { name: 'Punisher', rows: [pelletRow] });
  assert.deepEqual(getAttackHitCounts('A', [pelletRow]), [9]);

  const key = getAttackRowKey(pelletRow);
  assert.equal(adjustAttackHitCount('A', key, 1), 9);
  assert.equal(adjustAttackHitCount('A', key, -3), 6);
  assert.equal(adjustAttackHitCount('A', key, -20), 0);
});

test('other attacks start at 1 hit, also when selected later', () => {
  setSelectedWeapon('B', { name: 'Two rows', rows: [slugRow, pelletRow] });
  setSelectedAttack('B', getAttackRowKey(slugRow), true);
  setSelectedAttack('B', getAttackRowKey(pelletRow), true);
  assert.deepEqual(getAttackHitCounts('B', [slugRow, pelletRow]), [1, 9]);
  assert.equal(adjustAttackHitCount('B', getAttackRowKey(slugRow), 5), 6);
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
