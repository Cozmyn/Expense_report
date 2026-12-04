// Presentation only. Callers must supply the already authorized navigation.
// Search never queries an API, changes routes, or adds permissions.
function normalize(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}
export function navigationMatches(id, label, query) {
  const searchable = normalize(id + ' ' + label);
  return normalize(query).split(/\s+/).every(term => searchable.includes(term));
}
// Cap quick access at four destinations, while retaining every authorized
// destination in the sidebar. Combined roles use the same available ID set.
const priority = Object.freeze(['finance', 'finance-overview', 'jobs', 'audit', 'users', 'posting', 'settings']);
export function workspaceShortcutIds(availableIds) {
  const available = new Set(availableIds);
  return priority.filter(id => available.has(id)).slice(0, 4);
}
