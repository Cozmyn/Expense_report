export type IntakeStatus = 'attention' | 'review' | 'processing';
export function intakeFileKind(file: {name?:unknown;type?:unknown} | null | undefined): 'pdf' | 'image' | null;
export function intakeFileSize(size: number, locale?: string): string;
export function readIntakeOcr(raw: unknown): any;
export function intakeAttention(scan: string, ocr?: {state?:string} | null): IntakeStatus;
export function intakeCounts(files: readonly {scan:string;ocr?:unknown}[]): Record<IntakeStatus,number>;
