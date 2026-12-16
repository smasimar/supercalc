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

test('processEnemyData adds wiki subfactions and size, and indexes them', () => {
  processEnemyData(
    {
      Terminid: {
        'Predator Stalker': { health: 750, damageable_zones: [{ zone_name: 'Main', health: 750 }] },
        Charger: { health: 2400, damageable_zones: [{ zone_name: 'Main', health: 2400 }] }
      }
    },
    { Terminid: { 'Predator Stalker': { page: 'Predator Stalker', subfactions: ['Predator Strain'], size: 'Large' } } }
  );

  const [stalker, charger] = enemyState.units;
  assert.deepEqual(stalker.subfactions, ['Predator Strain']);
  assert.equal(stalker.size, 'Large');
  assert.equal(stalker.wikiPage, 'Predator Stalker');
  assert.deepEqual(charger.subfactions, []);
  assert.equal(charger.size, null);
  assert.deepEqual(enemyState.subfactionIndex.get('Predator Strain'), [stalker]);
  assert.deepEqual([...enemyState.sizeIndex.keys()], ['Large']);
});

test('processEnemyData leaves the patch empty when _meta is missing', () => {
  processEnemyData({ Automaton: {} });

  assert.equal(enemyState.patchVersion, null);
  assert.deepEqual(enemyState.factions, ['Automaton']);
});

test('mainZone picks the Main zone, and sortZones follows the sort key', async () => {
  const { mainZone, sortZones } = await import('../enemies/table.js');
  const { enemyState } = await import('../enemies/data.js');
  const unit = { zones: [
    { zone_name: 'head', health: 150, AV: 2 },
    { zone_name: 'Main', health: 420, AV: 0 },
    { zone_name: 'leg', health: 200, AV: 3 }
  ] };
  assert.equal(mainZone(unit).zone_name, 'Main');
  assert.equal(mainZone({ zones: [{ zone_name: 'body' }] }).zone_name, 'body');
  enemyState.sortKey = 'health'; enemyState.sortDir = 'desc';
  assert.deepEqual(sortZones(unit.zones).map(z => z.zone_name), ['Main', 'leg', 'head']);
  enemyState.sortKey = null;
  assert.deepEqual(sortZones(unit.zones).map(z => z.zone_name), ['head', 'Main', 'leg']);
});

test('damageMultiplierColor: 100% plain, less warmer, more green', async () => {
  const { damageMultiplierColor, durPercentageColor } = await import('../colors.js');
  assert.equal(damageMultiplierColor(1), 'var(--text)');
  assert.equal(damageMultiplierColor(1.5), '#4caf50');
  assert.equal(damageMultiplierColor(0.5), durPercentageColor(0.5));
  assert.equal(damageMultiplierColor(0), durPercentageColor(1));
  assert.equal(damageMultiplierColor('-'), 'var(--text)');
});
