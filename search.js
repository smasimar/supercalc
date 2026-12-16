// search.js — the search query language of the weapon and enemy search boxes (also in the calculator)
//
// - Words separated by spaces must all match (AND): "pri ap4"
// - "|" separates alternatives (OR): "rifle | pistol"
// - "&" is AND with higher precedence than "|": "rifle | pistol & grenade" = (rifle OR pistol) AND grenade
// A word matches when matchWord(word) is true; the caller decides what a word matches
// (text in the search index, or a special key such as "ap4").

export function evaluateSearchQuery(query, matchWord) {
  const q = String(query ?? '').toLowerCase().trim();
  if (!q) return false;

  if (q.includes('&')) {
    const parts = q.split('&').map(part => part.trim()).filter(Boolean);
    return parts.length > 0 && parts.every(part => evaluateSearchQuery(part, matchWord));
  }

  if (q.includes('|')) {
    const parts = q.split('|').map(part => part.trim()).filter(Boolean);
    return parts.some(part => evaluateSearchQuery(part, matchWord));
  }

  return q.split(/\s+/).filter(Boolean).every(word => matchWord(word));
}

// Plain text match against a lowercase search index
export function textMatcher(searchText) {
  return (word) => Boolean(searchText) && searchText.includes(word);
}
