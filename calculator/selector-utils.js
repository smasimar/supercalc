// The enemy dropdown always offers "Overview" (every zone of every enemy) first.
// While the overview is shown, the input reads "Overview"; that text does not filter the enemies.
export function getEnemyDropdownQueryState(query, {
  enemyView = 'focused'
} = {}) {
  const normalizedQuery = String(query ?? '').trim().toLowerCase();
  const overviewActive = enemyView === 'overview';

  return {
    normalizedQuery,
    effectiveQuery: overviewActive && normalizedQuery === 'overview'
      ? ''
      : normalizedQuery,
    showOverviewOption: 'overview'.includes(normalizedQuery)
  };
}
