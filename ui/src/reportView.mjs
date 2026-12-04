import { compare } from './decimal.mjs';
import { chartSelectionMatches } from './components/dashboard/reportChartData.mjs';

// No storage, API calls or permission inference. Index only the rows and fields
// already supplied to the report list; the server still owns authorization.
function searchText(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
export function buildReportSearchIndex(rows) {
  return rows.map(row => ({
    row,
    text: searchText([row.number, row.purpose, row.employeeName, row.managerName].map(v => String(v ?? '')).join(' ')),
  }));
}
function dateValue(value) {
  const result = Date.parse(String(value ?? ''));
  return Number.isFinite(result) ? result : null;
}
export function filterReportRows(index, { query = '', state = '', order = 'default', chartFilter = null } = {}, knownStates = []) {
  const terms = searchText(query).trim().split(/\s+/).filter(Boolean);
  const keys = new Set(knownStates);
  const shown = index.filter(({ row, text }) =>
    terms.every(term => text.includes(term)) &&
    (!state || row.state === state) &&
    chartSelectionMatches(row, chartFilter, keys)).map(({ row }) => row);
  if (order === 'default') return shown;
  return shown.sort((a, b) => {
    if (order === 'amount-high') return compare(b.total ?? '0', a.total ?? '0');
    if (order === 'amount-low') return compare(a.total ?? '0', b.total ?? '0');
    if (order === 'newest' || order === 'oldest') {
      const first = dateValue(a.updated), second = dateValue(b.updated);
      // Unknown dates sort last in either direction; equal values retain
      // the original server order (stable Array.sort).
      if (first === null) return second === null ? 0 : 1;
      if (second === null) return -1;
      return order === 'newest' ? second - first : first - second;
    }
    return 0;
  });
}

// A display page is never the export selection. null means all rows.
export function reportPage(rows, requestedPage, size) {
  const pageSize = Number.isSafeInteger(size) && size > 0 ? size : null;
  const pageCount = pageSize ? Math.max(1, Math.ceil(rows.length / pageSize)) : 1;
  const page = Math.max(0, Math.min(Number.isSafeInteger(requestedPage) ? requestedPage : 0, pageCount - 1));
  const start = pageSize ? page * pageSize : 0;
  const visible = pageSize ? rows.slice(start, start + pageSize) : rows;
  return { page, pageCount, start, visible };
}
