type Row = Record<string, any>;
export function reportingGroupKey(row: Row, group: string, unassigned: string): string;
export function reportingGroupTotals(rows: readonly Row[], group: string, unassigned: string): Record<string, string>;
export function reportingGroupRows<T extends Row>(rows: readonly T[], group: string, selected: string | null, unassigned: string): readonly T[];
