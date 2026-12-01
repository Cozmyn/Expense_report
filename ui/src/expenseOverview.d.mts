export function approvalCounts(reports: Array<Record<string, any>>, actorId: string): {own:number;actionable:number;visible:number};
export function expenseCurrencyTotals(lines: Array<{data:{currency:string;amount:string|number}}>): Record<string,string>;
