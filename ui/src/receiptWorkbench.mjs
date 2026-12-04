// Presentation helpers only. Do not infer receipt validity, evidence
// authenticity, permissions, OCR confidence or financial readiness.
const acceptedExtensions = new Set(['pdf','jpg','jpeg','png','heic','heif']);
const acceptedMimes = new Set(['application/pdf','image/jpeg','image/png','image/heic','image/heif']);
export function intakeFileKind(file) {
  const ext = String(file?.name ?? '').split('.').pop()?.toLowerCase();
  const mime = String(file?.type ?? '').toLowerCase();
  if (!acceptedExtensions.has(ext) && !acceptedMimes.has(mime)) return null;
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  return 'image';
}
export function intakeFileSize(size, locale = 'ro-RO') {
  if (!Number.isSafeInteger(size) || size < 0) return '—';
  const unit = size >= 1048576 ? 'MiB' : size >= 1024 ? 'KiB' : 'B';
  const divisor = unit === 'MiB' ? 1048576 : unit === 'KiB' ? 1024 : 1;
  return new Intl.NumberFormat(locale,{maximumFractionDigits:unit === 'B' ? 0 : 1}).format(size/divisor) + ' ' + unit;
}
export function readIntakeOcr(raw) {
  if (!raw) return null;
  try {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return data && typeof data === 'object' && typeof data.state === 'string' ? data : null;
  } catch { return null; }
}
export function intakeAttention(scan, ocr) {
  if (scan === 'Rejected' || scan === 'AwaitingCompletion') return 'attention';
  if (scan !== 'Clean') return 'processing';
  if (ocr?.state === 'Failed' || ocr?.state === 'PartiallyProcessed') return 'attention';
  if (ocr?.state === 'ReviewRequired' || ocr?.state === 'ManualEntryRequired') return 'review';
  if (!ocr || ocr.state === 'Pending' || ocr.state === 'Processing') return 'processing';
  // Unknown states are never advertised as complete or verified.
  return 'attention';
}
export function intakeCounts(files) {
  const counts = {attention:0, review:0, processing:0};
  for (const file of files) counts[intakeAttention(file.scan, readIntakeOcr(file.ocr))]++;
  return counts;
}

export const receiptZones = Object.freeze(['details','category','description','allocation','finance','ocr','original','save']);
export function receiptZoneForField(key) {
  if (['country','hasCompanyCui','date','currency','amount'].includes(key)) return 'details';
  if (['category','cui','supplier','invoice'].includes(key)) return 'category';
  if (key === 'description' || key === 'vatExplanation' || String(key).startsWith('tax:')) return 'description';
  if (['costCenter','project','cardId','payment'].includes(key)) return 'allocation';
  if (['financeFx','ocrVerified'].includes(key) || String(key).startsWith('accounting:')) return 'finance';
  return 'save';
}
// Count distinct field keys, never errors/requirements inferred by the UI.
// Caller only supplies actual post-save validation results.
export function receiptZoneIssues(missing) {
  const counts = Object.fromEntries(receiptZones.map(zone => [zone,0]));
  const keys = new Set(missing.map(item => item.key));
  for (const key of keys) counts[receiptZoneForField(key)]++;
  return counts;
}
