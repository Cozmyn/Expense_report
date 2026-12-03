export function approvalCounts(reports: Array<Record<string, any>>, actorId: string): {own:number;actionable:number;visible:number};
export function expenseCurrencyTotals(lines: Array<{data:{currency:string;amount:string|number}}>): Record<string,string>;
export function canSeeFinanceOverview(roles: readonly string[]): boolean;
export function personalOverviewReports<T extends Record<string, any>>(reports: T[], actorId: string, roles: readonly string[]): T[];
export function financeOverviewTotals(reports: Array<Record<string, any>>, knownStates: string[]): {
  count: number; amount: string; manager: number; finance: number; erp: number; completed: number;
  states: Array<{state: string; count: number; amount: string}>;
};
