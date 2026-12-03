// Presentation-only counters over the reports already visible to the user.
// No amounts, currency conversion, permissions, or workflow decisions here.
export function reportChartData(reports, knownStates) {
  const keys = new Set(knownStates);
  const stateCounts = new Map();
  const monthCounts = new Map();
  for (const report of reports) {
    const key = keys.has(report.state) ? report.state : '__other__';
    stateCounts.set(key, (stateCounts.get(key) || 0) + 1);
    if (typeof report.created !== 'string' || !report.created.trim()) continue;
    const date = new Date(report.created);
    if (!Number.isFinite(date.getTime())) continue;
    const year = date.getUTCFullYear();
    if (year < 1 || year > 9999) continue;
    const month = String(year).padStart(4, '0') + '-' + String(date.getUTCMonth() + 1).padStart(2, '0');
    monthCounts.set(month, (monthCounts.get(month) || 0) + 1);
  }
  return {
    states: [...knownStates, '__other__'].filter(key => stateCounts.has(key))
      .map(key => ({ key, count: stateCounts.get(key) })),
    // Latest six months actually represented in these rows; never fake a trend.
    months: [...monthCounts].sort(([a], [b]) => a.localeCompare(b)).slice(-6)
      .map(([key, count]) => ({ key, count })),
  };
}
