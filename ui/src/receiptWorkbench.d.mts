export type IntakeStatus = 'attention' | 'review' | 'processing';
export function intakeFileKind(file: {name?:unknown;type?:unknown} | null | undefined): 'pdf' | 'image' | null;
export function intakeFileSize(size: number, locale?: string): string;
export function readIntakeOcr(raw: unknown): any;
export function intakeAttention(scan: string, ocr?: {state?:string} | null): IntakeStatus;
export function intakeCounts(files: readonly {scan:string;ocr?:unknown}[]): Record<IntakeStatus,number>;

export type ReceiptZone = 'details' | 'category' | 'description' | 'allocation' | 'finance' | 'ocr' | 'original' | 'save';
export const receiptZones: readonly ReceiptZone[];
export function receiptZoneForField(key: string): ReceiptZone;
export function receiptZoneIssues(missing: readonly {key:string}[]): Record<ReceiptZone,number>;
export function intakeOcrUnavailable(file:{scan:string;ocr?:unknown}):boolean;
export function intakeFileAttention(file:{scan:string;ocr?:unknown}):IntakeStatus;
export function ocrLinePages(lines:readonly {page:number}[]):number[];
export function filterOcrLines<T extends {page:number;text:string}>(lines:readonly T[], query:string, page:string, compatibleOnly:boolean, hasCompatible:(line:T)=>boolean):T[];
