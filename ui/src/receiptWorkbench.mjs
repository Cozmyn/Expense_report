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
