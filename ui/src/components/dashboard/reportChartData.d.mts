export type ChartCount = { key: string; count: number };
export type ChartSelection = { kind: 'status' | 'month'; key: string };
export function reportStateKey(state: unknown, knownStates: ReadonlySet<unknown>): string;
export function reportCreatedMonth(created: unknown): string | null;
export function chartSelectionMatches(report: { state?: unknown; created?: unknown }, selection: ChartSelection | null | undefined, knownStates: ReadonlySet<unknown>): boolean;
export function reportChartData(
  reports: readonly { state?: unknown; created?: unknown }[],
  knownStates: readonly string[],
): { states: ChartCount[]; months: ChartCount[] };
