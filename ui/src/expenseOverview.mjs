import { add, sum } from './decimal.mjs';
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

// Presentation scope only. The API remains responsible for authorization.
// Elevated users have a separate global monitor, not a mixed personal overview.
export function canSeeFinanceOverview(roles) {
  return ['Finance', 'Admin', 'Auditor'].some(role => roles.includes(role));
}
export function personalOverviewReports(reports, actorId, roles) {
  const manager = roles.includes('Manager');
  return reports.filter(r => r.employeeId === actorId || (manager && r.canApprove === true));
}
export function financeOverviewTotals(reports, knownStates) {
  const states = new Map(knownStates.map(state => [state, {state, count: 0, amount: '0'}]));
  for (const r of reports) {
    const key = states.has(r.state) ? r.state : '__other__';
    const current = states.get(key) || {state: key, count: 0, amount: '0'};
    states.set(key, {...current, count: current.count + 1, amount: add(current.amount, r.total ?? '0')});
  }
  const count = (...keys) => keys.reduce((n, key) => n + (states.get(key)?.count ?? 0), 0);
  return {
    count: reports.length,
    amount: sum(reports.map(r => r.total ?? '0')),
    manager: count('MANAGER_REVIEW', 'REAPPROVAL_REQUIRED'),
    finance: count('FINANCE_REVIEW', 'FINANCE_CORRECTION'),
    erp: count('READY_FOR_ERP', 'ERP_EXPORTED'),
    completed: count('POSTED', 'CLOSED'),
    states: [...states.values()],
  };
}
