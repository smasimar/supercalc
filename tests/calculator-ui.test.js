import test from 'node:test';
import assert from 'node:assert/strict';

import { getEnemyDropdownQueryState } from '../calculator/selector-utils.js';

test('enemy dropdown keeps real enemies visible when overview is the current selection', () => {
  const state = getEnemyDropdownQueryState('Overview', { enemyView: 'overview' });

  assert.equal(state.effectiveQuery, '');
  assert.equal(state.showOverviewOption, true);
});

test('enemy dropdown still filters normally for typed overview searches', () => {
  const state = getEnemyDropdownQueryState('over', { enemyView: 'focused' });

  assert.equal(state.effectiveQuery, 'over');
  assert.equal(state.showOverviewOption, true);
});

test('enemy dropdown hides the overview option for other searches', () => {
  const state = getEnemyDropdownQueryState('hulk', { enemyView: 'focused' });

  assert.equal(state.effectiveQuery, 'hulk');
  assert.equal(state.showOverviewOption, false);
});
