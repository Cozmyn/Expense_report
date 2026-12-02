export type ChartCount = { key: string; count: number };
export function reportChartData(
  reports: readonly { state?: unknown; created?: unknown }[],
  knownStates: readonly string[],
): { states: ChartCount[]; months: ChartCount[] };
