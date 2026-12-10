export const UNMAPPED_VAT_ID: string;
type DraftRow = {pct: number; rateId: string; vat: unknown; state: number};
export function draftVatRows(rows: DraftRow[], baseFor: (row: Pick<DraftRow, 'pct'|'rateId'>) => string | null): {rateId: string; printedRate?: number; base: string; vat: string; state: number}[];
export function draftVatRate(tax: {rateId: string; printedRate?: number|string|null}, masters: {id: string; json: string}[]): number;
