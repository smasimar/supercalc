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
    {
      _meta: { image_base: 'https://wiki/images/' },
      Terminid: { 'Predator Stalker': { page: 'Predator Stalker', subfactions: ['Predator Strain'], size: 'Large',
        zones: { '0': { part: 'Main', images: ['a.png'] } } } }
    }
  );

  const [stalker, charger] = enemyState.units;
  assert.deepEqual(stalker.subfactions, ['Predator Strain']);
  assert.equal(stalker.size, 'Large');
  assert.equal(stalker.wikiPage, 'Predator Stalker');
  assert.deepEqual(charger.subfactions, []);
  assert.equal(charger.size, null);
  assert.deepEqual(stalker.zones[0].wikiImages, ['a.png']);
  assert.equal(stalker.zones[0].wikiPart, 'Main');
  assert.equal(charger.zones[0].wikiPart, undefined);
  assert.equal(enemyState.zoneImageBase, 'https://wiki/images/');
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

test('zoneDisplayName uses the wiki part name first', async () => {
  const { zoneDisplayName } = await import('../enemies/data.js');
  assert.equal(zoneDisplayName({ zone_name: '[unknown]', wikiPart: 'Upper Arms (2)' }), 'Upper Arms');
  assert.equal(zoneDisplayName({ zone_name: '[unknown]' }), '[unknown]');
  assert.equal(zoneDisplayName({ zone_name: 'left_leg', wikiPart: 'Legs (2)' }), 'Legs');
  assert.equal(zoneDisplayName({ zone_name: 'left_leg' }), 'left_leg');
});

test('mergeSideZones merges left/right zones with the same values, keeps Pair', async () => {
  const { mergeSideZones } = await import('../enemies/table.js');
  const leg = { health: 500, AV: 4, 'Dur%': 0.8, FatalPair: true, ExMult: 1, 'ToMain%': 0.8 };
  const merged = mergeSideZones([
    { zone_name: 'Main', health: 1800 },
    { zone_name: 'left_leg', ...leg },
    { zone_name: 'right_leg', ...leg },
    { zone_name: 'left_arm', ...leg, FatalPair: false },
    { zone_name: 'right_arm', ...leg, FatalPair: false, health: 400 },
    { zone_name: '[unknown]', wikiPart: 'Arms (2)', health: 50 },
    { zone_name: '[unknown]', wikiPart: 'Arms (2)', health: 50 },
    { zone_name: '[unknown]', wikiPart: 'Right Leg', health: 9 },
    { zone_name: '[unknown]', wikiPart: 'Right Leg', health: 9 },
    { zone_name: 'seg1_wing', wikiPart: 'Wings (6)', health: 7 },
    { zone_name: 'seg2_wing', wikiPart: 'Wings (6)', health: 7 }
  ]);
  assert.deepEqual(merged.map(z => z.zone_name), ['Main', 'leg', 'left_arm', 'right_arm', '[unknown]', '[unknown]', '[unknown]', 'seg1_wing']);
  assert.deepEqual(merged[7].mergedNames, ['seg1_wing', 'seg2_wing']);
  assert.deepEqual(merged[1].mergedNames, ['left_leg', 'right_leg']);
  assert.equal(merged[1].FatalPair, true);
  assert.equal(merged[2].mergedNames, undefined);
  assert.equal(merged[4].mergedNames.length, 2);
  assert.equal(merged[5].mergedNames, undefined);
});
