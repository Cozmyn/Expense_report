import type { ChartSelection } from './components/dashboard/reportChartData.mjs';
type SearchableReport = { number?: unknown; purpose?: unknown; employeeName?: unknown; managerName?: unknown; state?: unknown; created?: unknown; updated?: unknown; total?: string | number | null };
type IndexedReport<T> = { row: T; text: string };
export function buildReportSearchIndex<T extends SearchableReport>(rows: readonly T[]): IndexedReport<T>[];
export function filterReportRows<T extends SearchableReport>(index: readonly IndexedReport<T>[], filters?: { query?: string; state?: string; order?: string; chartFilter?: ChartSelection | null }, knownStates?: readonly string[]): T[];
export function reportPage<T>(rows: readonly T[], requestedPage: number, size: number | null): { page: number; pageCount: number; start: number; visible: readonly T[] };
