// Same-origin application routes; an address never grants access to data.
const rules = {
  dashboard: [], reports: [], reporting: [], profile: [],
  approvals: ['Manager'], finance: ['Finance'], 'finance-overview': ['Finance', 'Admin', 'Auditor'], posting: ['Finance'],
  cards: ['Finance'], 'card-exceptions': ['Finance'],
  'finance-settings': ['Admin'], settings: ['Admin'], imports: ['Admin'],
  'email-settings': ['Admin'], 'erp-settings': ['Admin'], 'policy-settings': ['Admin'],
  users: ['Admin'], delegations: ['Admin'],
  assignments: ['Admin'], jobs: ['Admin'], audit: ['Finance', 'Admin', 'Auditor'],
  'finance-suppliers': ['Finance'],
  administration: ['Admin'], 'employee-import': ['Admin'], 'cost-centre-owners': ['Admin'],
  'finance-currency': ['Admin'], 'finance-vehicles': ['Admin'], 'finance-tax': ['Admin'],
  'notification-rules': ['Admin'], 'erp-acceptance': ['Admin'], 'ocr-templates': ['Admin'],
};
const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tabs = ['expenses', 'financials', 'history', 'erp'];
const financeTabs = [...tabs, 'approvals'];
export function readRoute(pathname) {
  const parts = pathname.replace(/^\/+|\/+$/g, '').split('/');
  if (parts[0] === '') return {page:'dashboard'};
  if (parts.length === 1 && Object.hasOwn(rules, parts[0])) return {page:parts[0]};
  if (parts[0] === 'finance' && parts[1] === 'reports' && guid.test(parts[2] || '')) {
    const edit = parts[3] === 'edit';
    const offset = edit ? 4 : 3;
    if (parts.length <= offset + 1 && (parts.length === offset || financeTabs.includes(parts[offset])))
      return {page:'detail', workspace:'finance', edit, reportId:parts[2].toLowerCase(), tab:parts[offset] || 'expenses'};
    return {page:'not-found'};
  }
  if (parts[0] === 'reports' && guid.test(parts[1] || '') && parts.length <= 3 &&
      (parts.length === 2 || tabs.includes(parts[2])))
    return {page:'detail', reportId:parts[1].toLowerCase(), tab:parts[2] || 'expenses'};
  return {page:'not-found'};
}
export function routePath(route) {
  if (route.page === 'detail' && guid.test(route.reportId || '')) {
    if (route.workspace === 'finance') return '/finance/reports/' + route.reportId.toLowerCase()
      + (route.edit ? '/edit' : '')
      + (route.tab && route.tab !== 'expenses' && financeTabs.includes(route.tab) ? '/' + route.tab : '');
    return '/reports/' + route.reportId.toLowerCase() +
      (route.tab && route.tab !== 'expenses' && tabs.includes(route.tab) ? '/' + route.tab : '');
  }
  return Object.hasOwn(rules, route.page) ? '/' + route.page : '/';
}
export function canVisit(route, roles) {
  if (route.page === 'detail' && route.workspace === 'finance') return roles.includes('Finance');
  if (route.page === 'detail')
    return !['erp', 'financials'].includes(route.tab) || roles.includes('Finance') || roles.includes('Auditor');
  if (route.page === 'not-found') return true;
  const required = Object.hasOwn(rules, route.page) ? rules[route.page] : null;
  return !!required && (!required.length || required.some(role => roles.includes(role)));
}
