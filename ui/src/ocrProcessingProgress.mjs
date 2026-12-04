// Only completed, server-reported milestones are counted. There is no timer,
// percentage estimate or simulated movement for a single OCR engine request.
const finished = new Set(['ReviewRequired', 'ManualEntryRequired', 'PartiallyProcessed']);
const integer = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
export function ocrProcessingProgress(scan, ocr) {
  if (scan === 'Rejected') return {stage:'Rejected', completed:0, totalPages:0, completedPages:0, failedPages:0};
  if (scan === 'AwaitingCompletion') return null;
  if (scan !== 'Clean') return {stage:'Scanning', completed:0, totalPages:0, completedPages:0, failedPages:0};
  const totalPages = integer(ocr?.totalPages);
  const completedPages = Math.min(totalPages, integer(ocr?.completedPages));
  const failedPages = Math.min(completedPages, integer(ocr?.failedPages));
  const pages = {totalPages, completedPages, failedPages};
  if (finished.has(ocr?.state)) return {stage:ocr.state, completed:4, ...pages};
  if (ocr?.state === 'Failed') return {stage:'Failed', completed:1, ...pages};
  if (ocr?.state !== 'Processing') return {stage:'Queued', completed:1, ...pages};
  switch (ocr.stage) {
    case 'Rendering': return {stage:'Rendering', completed:2, ...pages};
    case 'Extracting': return {stage:'Extracting', completed:totalPages > 0 && completedPages === totalPages ? 3 : 2, ...pages};
    case 'Validating': return {stage:'Validating', completed:3, ...pages};
    default: return {stage:'Normalizing', completed:1, ...pages};
  }
}
