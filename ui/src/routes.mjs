// Same-origin application routes; an address never grants access to data.
const rules = {
  dashboard: [], reports: [], reporting: [], profile: [],
  approvals: ['Manager'], finance: ['Finance'], posting: ['Finance'],
  cards: ['Finance'], 'finance-settings': ['Finance'],
  settings: ['Finance', 'Admin'], users: ['Admin'], delegations: ['Admin'],
  assignments: ['Admin'], jobs: ['Admin'], audit: ['Finance', 'Admin', 'Auditor'],
};
const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tabs = ['expenses', 'financials', 'history', 'erp'];
export function readRoute(pathname) {
  const parts = pathname.replace(/^\/+|\/+$/g, '').split('/');
  if (parts[0] === '') return {page:'dashboard'};
  if (parts.length === 1 && Object.hasOwn(rules, parts[0])) return {page:parts[0]};
  if (parts[0] === 'reports' && guid.test(parts[1] || '') && parts.length <= 3 &&
      (parts.length === 2 || tabs.includes(parts[2])))
    return {page:'detail', reportId:parts[1].toLowerCase(), tab:parts[2] || 'expenses'};
  return {page:'not-found'};
}
export function routePath(route) {
  if (route.page === 'detail' && guid.test(route.reportId || '')) {
    return '/reports/' + route.reportId.toLowerCase() +
      (route.tab && route.tab !== 'expenses' && tabs.includes(route.tab) ? '/' + route.tab : '');
  }
  return Object.hasOwn(rules, route.page) ? '/' + route.page : '/';
}
export function canVisit(route, roles) {
  if (route.page === 'detail')
    return !['erp', 'financials'].includes(route.tab) || roles.includes('Finance') || roles.includes('Auditor');
  if (route.page === 'not-found') return true;
  const required = Object.hasOwn(rules, route.page) ? rules[route.page] : null;
  return !!required && (!required.length || required.some(role => roles.includes(role)));
}
