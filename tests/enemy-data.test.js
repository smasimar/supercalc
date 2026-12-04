import test from 'node:test';
import assert from 'node:assert/strict';

import { enemyState, processEnemyData } from '../enemies/data.js';

test('processEnemyData reads the patch from _meta and does not treat it as a faction', () => {
  processEnemyData({
    _meta: { patch: '1.006.203' },
    Terminid: {
      Charger: { health: 2400, damageable_zones: [{ zone_name: 'Main', health: 2400 }] }
    }
  });

  assert.equal(enemyState.patchVersion, '1.006.203');
  assert.deepEqual(enemyState.factions, ['Terminid']);
  assert.equal(enemyState.units.length, 1);
  assert.equal(enemyState.units[0].name, 'Charger');
});

test('processEnemyData leaves the patch empty when _meta is missing', () => {
  processEnemyData({ Automaton: {} });

  assert.equal(enemyState.patchVersion, null);
  assert.deepEqual(enemyState.factions, ['Automaton']);
});
