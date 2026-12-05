import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('workflow styling uses the shared theme and preserves original document geometry', () => {
  const css = read('src/styles/workflows.css');
  assert.match(read('src/main.tsx'), /import '\.\/styles\/workflows.css'/);
  assert.match(css, /--lm-success-surface/);
  assert.match(css, /--lm-info-surface/);
  assert.match(css, /--lm-warning-surface/);
  assert.match(css, /--lm-danger-surface/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(css, /\b(?:filter|transform|object-fit|grid-template-columns|position|z-index)\s*:/);
  assert.doesNotMatch(css, /\.document-image-stage\s*\{/);
  assert.doesNotMatch(css, /\bfont-size\s*:\s*(?:[0-9]|1[0-5])px\b/);
  assert.match(read('src/DocumentViewer.tsx'), /data-ui-workflow="document"/);
});

test('native form semantics and receipt readiness are retained by the visual adapters', () => {
  const receipt = read('src/ReceiptModal.tsx');
  assert.match(receipt, /<Input\s+data-ocr-field="date"/);
  assert.match(receipt, /<Input\s+data-ocr-field="amount"/);
  assert.match(receipt, /<NativeSelect\s+data-ocr-field="category"/);
  assert.match(receipt, /data-save-ready=\{!finalBlocked && !draftError && !nativeError\}/);
  assert.match(receipt, /onInvalidCapture=\{/);
  assert.match(receipt, /onChangeCapture=\{/);
  assert.match(receipt, /onFocusCapture=\{/);
  assert.match(receipt, /type="submit"\s+onClick=\{\(\) => \{ saveNextRequested.current = false; \}\}\s+disabled=\{submitting\}/);
  assert.match(read('src/CapturePanel.tsx'), /ref=\{fileInput\} type="file" multiple/);
  const capture = read('src/CapturePanel.tsx');
  assert.doesNotMatch(capture, /name="entry-mode"|EntryMode\(/);
  assert.match(capture, /const mode: OcrIntakeMode = ocrTools && \['Single','Multiple'\]\.includes\(item.mode\) \? item.mode : 'Counted'/);
  assert.match(capture, /<OcrProcessingProgress scan=\{file.scan\} ocr=\{ocr\}/);
  const app = read('src/main.tsx');
  const facts = app.slice(app.indexOf('<dl className="report-facts-grid report-facts-static"'), app.indexOf('</dl>',app.indexOf('<dl className="report-facts-grid report-facts-static"')));
  assert.ok(facts.includes('data-report-fact="employee"'));
  assert.doesNotMatch(facts, /<(?:input|select|textarea|Field)\b/i);
  assert.match(read('src/OcrTextPicker.tsx'), /<Input type="search"/);
  assert.match(read('src/Fields.tsx'), /React\.cloneElement/);
  const fields=read('src/Fields.tsx');
  assert.match(fields, /const described=\[control\?\.props\['aria-describedby'\],note\?id\+'-note':null,message\?id\+'-error':null\]/);
  assert.match(fields, /'aria-describedby':described/);
  assert.match(fields, /role="alert"/);
  assert.match(read('src/components/ui/select.tsx'), /<select ref=\{ref\}/);
  assert.match(read('src/components/ui/input.tsx'), /forwardRef<HTMLInputElement,/);
  assert.match(read('src/components/ui/textarea.tsx'), /forwardRef<HTMLTextAreaElement,/);
});

test('receipt validation is silent before an attempted save and the footer stays in normal flow', () => {
  const receipt = read('src/ReceiptModal.tsx');
  assert.match(receipt, /const showSaveFeedback = !!\(draftError \|\| nativeError \|\| \(saveAttempted && !submitting && finalBlocked\)\)/);
  assert.match(receipt, /hidden=\{!showSaveFeedback\}/);
  assert.match(receipt, /if \(!e\.currentTarget\.checkValidity\(\)\)/);
  assert.doesNotMatch(receipt, /\.reportValidity\(\)|Vezi toate câmpurile de corectat|Salvarea este blocată:/);
  assert.doesNotMatch(receipt, /aria-invalid=\{missingFields\.some/);
  const css = read('src/workspace.css');
  assert.match(css, /\.receipt-modal \.receipt-save-footer,\s*\.receipt-modal-inline \.receipt-save-footer,[\s\S]*?position:static; bottom:auto/);
  assert.match(css, /\.receipt-save-status\[hidden\] \{ display:none/);
  assert.match(css, /> \.receipt-original \{ grid-column:2; grid-row:1; min-width:0; \}/);
  assert.match(css, /> form \{ grid-column:1; grid-row:1; min-width:0; \}/);
});

test('receipt fields visibly identify validation errors only after save is attempted', () => {
  const receipt = read('src/ReceiptModal.tsx');
  assert.match(receipt, /data-save-attempted=\{saveAttempted \? 'true' : undefined\}/);
  assert.match(receipt, /data-ocr-field="financeFx" aria-invalid=\{saveAttempted && missingFields.some/);
  assert.match(receipt, /data-ocr-field="ocrVerified" aria-invalid=\{saveAttempted && missingFields.some/);
  const css = read('src/styles/workflows.css');
  assert.match(css, /\[data-ui-workflow="receipt"\]\[data-save-attempted="true"\][\s\S]*?:is\(\[aria-invalid="true"\], :invalid\) \{\s*border-color: var\(--lm-danger\);\s*background-color: var\(--lm-danger-surface\);\s*box-shadow: inset 0 0 0 1px var\(--lm-danger\)/);
  assert.match(css, /\[data-ui-field\]:has\(> :is\(input, select, textarea\)[\s\S]*?> \.field-label-row > label/);
});

test('receipt currency dropdown is always available, independently of OCR permissions', () => {
  const receipt = read('src/ReceiptModal.tsx');
  const field = receipt.slice(receipt.indexOf('<Field name={t(\'Moneda bonului\''),receipt.indexOf("name={t('Total bon în moneda documentului'"));
  assert.match(field, /<NativeSelect data-ocr-field="currency"/);
  assert.match(field, /onChange=\{e => setManualCurrency\(e.target.value\)\}/);
  assert.doesNotMatch(field, /canMapText|<input/);
  assert.match(receipt, /receiptCurrencyOptions\(masters, d.currency\)/);
});

test('background status reads are automatic and do not repeat mutations or freeze the editor', () => {
  const app = read('src/main.tsx');
  assert.match(app, /useStatusRead\('report:'\+r.id/);
  assert.match(app, /processingDocuments \? 1500 : 15000/);
  assert.match(app, /statusEnabled && !busy && !editing && !needsHeader && !headerEditing && !routingDirty/);
  assert.match(app, /api\('\/reports\/' \+ id, 'GET', undefined, \{signal\}\)/);
  assert.doesNotMatch(app, /Actualizează verificările|Refresh checks/);
  const capture = read('src/CapturePanel.tsx');
  assert.doesNotMatch(capture, /setInterval\(|pollInFlight/);
  const hook = read('src/useStatusRead.ts');
  assert.match(hook, /if \(signal.aborted \|\| pending\) return/);
  assert.match(hook, /if \(document.hidden\) \{ schedule\(\); return; \}/);
  assert.match(hook, /controller.abort\(\)/);
  assert.doesNotMatch(hook, /\brun\(|['"]POST['"]/);
  const jobs=read('src/BackgroundJobs.tsx');
  assert.doesNotMatch(jobs,/Actualizează starea|Refresh status/);
  assert.match(jobs,/useStatusRead<Any\[\]>\('admin-jobs'/);
  assert.match(jobs,/useStatusRead<Any\[\]>\('report-jobs:'/);
  const board=read('src/OcrGroupBoard.tsx');
  assert.doesNotMatch(board,/Actualizează decontul|Refresh report/);
  assert.match(board,/reviewVersion === report.version/);
  const email=read('src/EmailSettings.tsx');
  assert.match(email,/useStatusRead<Any>\('admin-email'/);
  assert.doesNotMatch(email,/RefreshCw|Refresh history/);
});
