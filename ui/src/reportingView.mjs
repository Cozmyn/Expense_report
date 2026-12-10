import { sum } from './decimal.mjs';

// Keep the established grouping rule and decimal sums. A null-prototype
// dictionary treats supplier/employee names such as "__proto__" as data.
export function reportingGroupKey(row, group, unassigned) {
  return String(row[group] || unassigned);
}
export function reportingGroupTotals(rows, group, unassigned) {
  const totals = Object.create(null);
  for (const row of rows) {
    const key = reportingGroupKey(row, group, unassigned);
    totals[key] = sum([totals[key] ?? '0', row.finalRon ?? '0']);
  }
  return totals;
}
export function reportingGroupRows(rows, group, selected, unassigned) {
  return selected === null ? rows : rows.filter(row => reportingGroupKey(row, group, unassigned) === selected);
}
