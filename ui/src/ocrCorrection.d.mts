export function correctionIssue(field: string, input: string, companyCui?: string): 'invalid' | 'amount' | 'date' | 'currency' | 'cui' | 'company' | null;

export function receiptCui(value: unknown): string | null;

export function ocrReceiptCui(value: unknown): string | null;
