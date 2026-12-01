import { add } from './decimal.mjs';
// Pending approval status and authority are independent (a manager can
// also submit their own report to another manager).
export function approvalCounts(reports, actorId) {
  const waiting = r => r.state === 'MANAGER_REVIEW' || r.state === 'REAPPROVAL_REQUIRED';
  return {
    own: reports.filter(r => r.employeeId === actorId && waiting(r)).length,
    actionable: reports.filter(r => r.canApprove === true).length,
    visible: reports.filter(waiting).length,
  };
}
// Never add money in different currencies or use floating-point amounts.
export function expenseCurrencyTotals(lines) {
  const totals = Object.create(null);
  for (const {data} of lines) {
    const currency = data.currency;
    totals[currency] = add(totals[currency] ?? '0', data.amount);
  }
  return totals;
}
