import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluateSearchQuery, textMatcher } from '../search.js';
import { state, weaponMatchesQuery } from '../weapons/data.js';

test('search: spaces are AND, | is OR, & binds tighter than |', () => {
  const match = textMatcher('primary sniper rifle sightliner');
  assert.equal(evaluateSearchQuery('pri sight', match), true);
  assert.equal(evaluateSearchQuery('pri pistol', match), false);
  assert.equal(evaluateSearchQuery('pistol | sniper', match), true);
  assert.equal(evaluateSearchQuery('pistol | grenade & sniper', match), false);
  assert.equal(evaluateSearchQuery('sniper | grenade & rifle', match), true);
  assert.equal(evaluateSearchQuery('   ', match), false);
});

test('weapon search: "apX" matches weapons with an attack of that armor penetration', () => {
  const sightliner = { name: 'Sightliner', rows: [{ AP: '4' }] };
  const liberator = { name: 'Liberator', rows: [{ AP: '2' }] };
  const oldKey = state.keys.apKey;
  state.keys.apKey = 'AP';
  state.searchIndex.set(sightliner, 'sightliner primary sniper rifle r-40');
  state.searchIndex.set(liberator, 'liberator primary assault rifle ar-23');
  try {
    assert.equal(weaponMatchesQuery(sightliner, 'pri ap4'), true);
    assert.equal(weaponMatchesQuery(liberator, 'pri ap4'), false);
    assert.equal(weaponMatchesQuery(liberator, 'ap2 | ap4'), true);
    assert.equal(weaponMatchesQuery(sightliner, 'ap40'), false);
  } finally {
    state.searchIndex.delete(sightliner);
    state.searchIndex.delete(liberator);
    state.keys.apKey = oldKey;
  }
});
