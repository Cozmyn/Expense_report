export type OcrProgressState = { state?: string; stage?: string; totalPages?: number; completedPages?: number; failedPages?: number };
export function ocrProcessingProgress(scan: string, ocr?: OcrProgressState | null): {stage:string; completed:number; totalPages:number; completedPages:number; failedPages:number} | null;
