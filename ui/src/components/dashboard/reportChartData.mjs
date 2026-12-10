// Presentation-only counters over the reports already visible to the user.
// The grouping functions are also used by explicit chart-to-list drill-down,
// so the chart count and the list cannot disagree about UTC or unknown states.
export function reportStateKey(state, knownStates) {
  return knownStates.has(state) ? state : '__other__';
}
export function reportCreatedMonth(created) {
  if (typeof created !== 'string' || !created.trim()) return null;
  const date = new Date(created);
  if (!Number.isFinite(date.getTime())) return null;
  const year = date.getUTCFullYear();
  if (year < 1 || year > 9999) return null;
  return String(year).padStart(4, '0') + '-' + String(date.getUTCMonth() + 1).padStart(2, '0');
}
export function chartSelectionMatches(report, selection, knownStates) {
  if (!selection) return true;
  if (selection.kind === 'status') return reportStateKey(report.state, knownStates) === selection.key;
  if (selection.kind === 'month') return reportCreatedMonth(report.created) === selection.key;
  return false;
}
export function reportChartData(reports, knownStates) {
  const keys = new Set(knownStates);
  const stateCounts = new Map();
  const monthCounts = new Map();
  for (const report of reports) {
    const key = reportStateKey(report.state, keys);
    stateCounts.set(key, (stateCounts.get(key) || 0) + 1);
    const month = reportCreatedMonth(report.created);
    if (month) monthCounts.set(month, (monthCounts.get(month) || 0) + 1);
  }
  return {
    states: [...knownStates, '__other__'].filter(key => stateCounts.has(key))
      .map(key => ({ key, count: stateCounts.get(key) })),
    // Latest six months actually represented in these rows; never fake a trend.
    months: [...monthCounts].sort(([a], [b]) => a.localeCompare(b)).slice(-6)
      .map(([key, count]) => ({ key, count })),
  };
}
