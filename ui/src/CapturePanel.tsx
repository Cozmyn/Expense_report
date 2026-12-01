import { add } from './decimal.mjs';
import { UNMAPPED_VAT_ID } from './receiptDraftTaxes.mjs';
import OcrGroupBoard from './OcrGroupBoard';
import React, { useEffect, useState } from 'react';
import { api, upload as transfer } from './api';
import { newReceipt } from './ReceiptModal';
import { ocrReceiptCui } from './ocrCorrection.mjs';
type Any = Record<string, any>;
export async function prepareReceipt(report: Any, file: Any, candidate: Any, masters: Any[], t: (ro: string, en: string) => string, refresh: () => Promise<any>) {
      const latest = await api(`/reports/${report.id}/documents/${file.id}/review`);
      const group = latest.review?.candidates?.find((g: Any) => g.id === candidate.sourceGroupId);
      if (!group || group.state === 'Verified')
        throw new Error(
          t(
            'Grupul a fost modificat. Actualizează decontul și deschide bonul existent.',
            'The group changed. Refresh the report and open the existing receipt.',
          ),
        );
      candidate = { ...group, sourceGroupId: group.id };
      if (latest.review.version !== report.version) await refresh();
      const receipt = newReceipt();
      const data: Any = {
        ...receipt.data,
        date: '',
        country: '',
        currency: '',
        taxCurrency: '',
        amount: '',
      };
      for (const [key, f] of Object.entries(candidate.fields) as [string, Any][]) {
        if (
          [
            'supplier',
            'cui',
            'invoice',
            'date',
            'currency',
            'country',
            'documentType',
          ].includes(key) &&
          f.value != null
        )
          data[key] = f.value;
        if (key === 'amount' && f.value != null) data.amount = String(f.value);
        // Company CUI detection is a suggestion, not a confirmed tax treatment.
        // The user explicitly classifies a new Romanian receipt before mapping.
      }
      data.hasCompanyCui = data.country && data.country !== 'RO' ? false : null;
      data.taxCurrency = data.currency;
      const totals: Any = {};
      for (const tax of candidate.taxes || []) {
        totals[tax.rate] ??= { base: 0, vat: 0 };
        totals[tax.rate].base = add(totals[tax.rate].base, tax.base);
        totals[tax.rate].vat = add(totals[tax.rate].vat, tax.vat);
      }
      // Human-selected VAT source regions override OCR suggestions; never
      // infer unknown paid tax from a zero default.
      for (const [key, field] of Object.entries(candidate.fields || {}) as [string, Any][]) {
        const match = /^tax(Vat):(\d{1,2}(?:\.\d+)?)$/.exec(key);
        if (!match || field?.value == null) continue;
        const rate = match[2];
        totals[rate] ??= { base: 0, vat: 0 };
        totals[rate].vat = String(field.value);
      }
      data.taxes = Object.entries(totals).flatMap(([rate, value]: [string, any]) => {
        const percentage = Number(rate);
        const matches = masters.filter((m: Any) => m.kind === 'vat' && m.active &&
          m.from <= data.date && (!m.to || m.to >= data.date) &&
          Number(JSON.parse(m.json).rate) === percentage);
        if (matches.length === 1) return [{ rateId: matches[0].id, ...value }];
        return [0, 11, 21].includes(percentage) ? [{ ...value,
          rateId: UNMAPPED_VAT_ID, printedRate: percentage }] : [];
      });
      if (candidate.defaults) {
        data.costCenter = candidate.defaults.costCenter || data.costCenter;
        data.project = candidate.defaults.project || data.project;
      }
      Object.assign(data, candidate.correctedExpense || {});
      // Also handle drafts/proposals created by an older extractor. Keep
      // the original OCR evidence intact and correct only a complete CUI.
      if (typeof data.cui === 'string' && /^R0/i.test(data.cui.trim()))
        data.cui = ocrReceiptCui(data.cui) ?? data.cui;
      return {
        ...receipt,
        data,
        ocrVersion: latest.review.version,
        sourceGroupId: candidate.sourceGroupId,
        sourceAttachmentId: file.id,
        sourceOriginal: {
          ...file,
          url:
            '/api/report-attachments/' +
            file.id +
            (file.mime === 'application/pdf' ? '#page=' + (candidate.pages?.[0] || 1) : ''),
          previewUrl:
            file.mime === 'image/heic'
              ? `/api/reports/${report.id}/documents/${file.id}/preview`
              : null,
        },
        ocrCandidate: candidate,
      };
}

export default function CapturePanel({ report, t, run, refresh, reason, edit, editing, masters, onManual, manualDisabled, sectionRef, editor, activeGroupId, autoFill }: Any) {
  const [working, W] = useState(false),
    [progress, Progress] = useState(0),
    [receiptMode, ReceiptMode] = useState<'Single' | 'Multiple'>('Single'),
    [queued, Queued] = useState<Array<{ file: File; mode: 'Single' | 'Multiple' }>>([]),
    [activeFile, ActiveFile] = useState(''),
    [completedFiles, CompletedFiles] = useState(0),
    [uploadWarning, UploadWarning] = useState(''),
    [autoFillIds, AutoFillIds] = useState<string[] | null>(null),
    [openingCandidate, OpeningCandidate] = useState(false);
  // null: choose the first eligible existing document on this report.
  // []: paused after opening/canceling/saving; never reopen on polling.
  useEffect(() => { if (editing) AutoFillIds([]); }, [!!editing]);
  const files = (report.attachments || []).filter((f: Any) => !f.archived);
  const pollInFlight = React.useRef(false);
  useEffect(() => {
    if (
      files.some(
        (f: Any) =>
          f.scan === 'Pending' ||
          (f.ocr && ['Pending', 'Processing'].includes(JSON.parse(f.ocr).state)),
      )
    ) {
      // Background scan polling is not a user mutation. It must not turn
      // on the global busy flag and repeatedly freeze the active editor.
      const timer = setInterval(async () => {
        if (pollInFlight.current) return;
        pollInFlight.current = true;
        try { await refresh(); }
        catch { /* Retry on the next poll; session expiry is handled by api. */ }
        finally { pollInFlight.current = false; }
      }, 2500);
      return () => clearInterval(timer);
    }
  }, [report.version, JSON.stringify(files)]);
  const complete = (file: Any) =>
    run(async () => {
      const grant = await api(
        `/reports/${report.id}/document-bundles/${file.id}/authorization`,
        'POST',
        { version: report.version, reason },
      );
      await api(`/reports/${report.id}/document-bundles/${file.id}/complete`, 'POST', {
        version: grant.version,
        token: grant.token,
        reason,
      });
      await refresh();
      AutoFillIds([file.id]);
    });
  const upload = (selected: Array<{ file: File; mode: 'Single' | 'Multiple' }>) =>
    run(async () => {
      W(true);
      let version = report.version;
      CompletedFiles(0);
      UploadWarning('');
      AutoFillIds([]);
      let succeeded = 0;
      const completedIds: string[] = [];
      let pendingRegistration = false;
      let uncertainName = '';
      try {
        for (const [index, item] of selected.entries()) {
          const { file, mode } = item;
          ActiveFile(file.name);
          uncertainName = file.name;
          pendingRegistration = false;
          CompletedFiles(index);
          Progress(0);
          const hash = Array.from(
            new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())),
          )
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
          const ext = file.name.split('.').pop()?.toLowerCase();
          const mime =
            (
              {
                pdf: 'application/pdf',
                png: 'image/png',
                jpg: 'image/jpeg',
                jpeg: 'image/jpeg',
                heic: 'image/heic',
                heif: 'image/heic',
              } as Any
            )[ext || ''] || file.type;
          const grant = await api('/reports/' + report.id + '/document-bundles', 'POST', {
            version,
            name: file.name,
            size: file.size,
            mime,
            hash,
            reason,
            receiptMode: mode,
          });
          // Once a document has been registered, automatic retry could create a duplicate.
          pendingRegistration = true;
          const form = new FormData();
          form.append('version', String(version));
          form.append('reason', reason);
          form.append('file', file);
          const result = await transfer(grant.uploadUrl, form, Progress, {
            'X-Upload-Token': grant.token,
          });
          version = result.version;
          const done = await api(
            `/reports/${report.id}/document-bundles/${grant.documentId}/complete`,
            'POST',
            { version, token: grant.token, reason },
          );
          version = done.version;
          pendingRegistration = false;
          succeeded = index + 1;
          completedIds.push(grant.documentId);
          CompletedFiles(succeeded);
        }
        Queued([]);
        if (completedIds.length) AutoFillIds(completedIds);
      } catch (error) {
        // Do not automatically register the same attachment twice when the server
        // has already issued a document ID. The user can complete it from the
        // document list (or review its status before choosing to upload again).
        if (completedIds.length) AutoFillIds(completedIds);
        Queued(selected.slice(succeeded + (pendingRegistration ? 1 : 0)));
        if (pendingRegistration) {
          UploadWarning(t(
            'Încărcarea pentru „' + uncertainName + '” a fost întreruptă după înregistrare. Verifică documentul în listă și folosește „Finalizează încărcarea”, dacă apare. Nu reîncărca automat același document.',
            'Upload of “' + uncertainName + '” was interrupted after registration. Check the document list and use “Complete upload” if offered. Do not automatically add the same file again.',
          ));
        }
        throw error;
      } finally {
        W(false);
        ActiveFile('');
        await refresh();
      }
    });
  const opening = React.useRef(false);
  const propose = (file: Any, candidate: Any): boolean => {
    if (opening.current || editing || working || manualDisabled) return false;
    opening.current = true;
    OpeningCandidate(true);
    AutoFillIds([]);
    void run(async () => {
      try {
        edit(await prepareReceipt(report, file, candidate, masters, t, refresh));
      } finally {
        opening.current = false;
        OpeningCandidate(false);
      }
    });
    return true;
  };
  const intakeDisabled = !!editing || working || openingCandidate;
  return (
    <section className="panel capture-panel" ref={sectionRef} tabIndex={-1}
      aria-label={t('Documente și bonuri', 'Documents & receipts')}>
      <div className="section-heading capture-heading">
        <h2>{t('Documente și bonuri', 'Documents & receipts')}</h2>
        <button type="button" className="primary" disabled={manualDisabled || intakeDisabled} onClick={() => { AutoFillIds([]); onManual(); }}>
          {t('Adaugă bon / document', 'Add receipt / document')}
        </button>
      </div>
      <div className="receipt-intake-grid">
      <fieldset className="receipt-mode-picker">
        <legend>{t('Ce conține documentul?', 'What does the document contain?')}</legend>
        <label className={receiptMode === 'Single' ? 'receipt-mode active' : 'receipt-mode'}>
          <input type="radio" name="receipt-mode" value="Single"
            checked={receiptMode === 'Single'} disabled={intakeDisabled}
            onChange={() => ReceiptMode('Single')} />
          <strong>{t('Un singur bon / o factură', 'One receipt / one invoice')}</strong>
          <span>{t('Chiar dacă documentul are mai multe pagini.', 'Even if it has multiple pages.')}</span>
        </label>
        <label className={receiptMode === 'Multiple' ? 'receipt-mode active' : 'receipt-mode'}>
          <input type="radio" name="receipt-mode" value="Multiple"
            checked={receiptMode === 'Multiple'} disabled={intakeDisabled}
            onChange={() => ReceiptMode('Multiple')} />
          <strong>{t('Mai multe bonuri', 'Multiple receipts')}</strong>
          <span>{t('Câte un bon în fiecare grup.', 'One receipt in each group.')}</span>
        </label>
      </fieldset>
      <label className="field receipt-upload">
        <span>{t('Adaugă PDF sau fotografie', 'Add a PDF or photo')}</span>
        <input type="file" multiple
          disabled={intakeDisabled} accept=".pdf,.jpg,.jpeg,.png,.heic,.heif"
          onChange={(e) => {
            const selected = Array.from(e.target.files || []);
            if (selected.length === 1) {
              Queued([]);
              void upload([{ file: selected[0], mode: receiptMode }]);
            } else if (selected.length > 1) {
              Queued(selected.map((file) => ({ file, mode: receiptMode })));
            }
            e.target.value = '';
          }} />
      </label>
      </div>
      {uploadWarning && <div className="issue warning" role="alert">{uploadWarning}</div>}
      {queued.length > 0 && !working && (
        <section className="capture-file-queue" aria-label={t('Fișiere pregătite pentru încărcare', 'Files ready to upload')}>
          <h3>{t('Verifică fișierele selectate', 'Review selected files')} ({queued.length})</h3>
          <p className="small muted">
            {t('Alege ce conține fiecare fișier, nu câte fișiere încarci.', 'Choose what each file contains, independently of the file count.')}
          </p>
          {queued.map((item, index) => (
            <div className="capture-queued-file" key={index}>
              <span className="capture-file-name">{item.file.name}</span>
              <label>
                <span className="small">{t('Conținut fișier', 'File content')}</span>
                <select value={item.mode} onChange={(event) =>
                  Queued((old) => old.map((entry, i) => i === index
                    ? { ...entry, mode: event.target.value as 'Single' | 'Multiple' } : entry))}>
                  <option value="Single">{t('Un bon sau o factură', 'One receipt or invoice')}</option>
                  <option value="Multiple">{t('Mai multe bonuri', 'Multiple receipts')}</option>
                </select>
              </label>
              <button className="text-button" type="button" onClick={() =>
                Queued((old) => old.filter((_, i) => i !== index))}>
                {t('Elimină din selecție', 'Remove from selection')}
              </button>
            </div>
          ))}
          <div className="actions">
            <button type="button" className="primary" disabled={intakeDisabled} onClick={() => void upload(queued)}>
              {t('Încarcă fișierele selectate', 'Upload selected files')} ({queued.length})
            </button>
            <button type="button" className="secondary" onClick={() => Queued([])}>
              {t('Anulează selecția', 'Cancel selection')}
            </button>
          </div>
        </section>
      )}
      {working && (
        <div role="status" className="capture-upload-status">
          <p>{t('Fișierul', 'File')} {completedFiles + 1}: <strong>{activeFile}</strong></p>
          <label>{t('Progres fișier curent', 'Current file progress')} {progress}%
            <progress max={100} value={progress} />
          </label>
        </div>
      )}
      {openingCandidate && <p role="status">{t('Se completează câmpurile din document…', 'Filling receipt fields from the document…')}</p>}
      {editor}
      {files.map((file: Any) => {
        const ocr = file.ocr ? JSON.parse(file.ocr) : null;
        return (
          <div className="capture-document" key={file.id}>
            <h3>{file.name}</h3>
            <p>
              {file.scan === 'Clean'
                ? t('Scanare completă', 'Security scan complete')
                : file.scan === 'Rejected'
                  ? t('Document respins', 'Document rejected')
                  : t('Scanare în curs…', 'Scanning…')}
            </p>
            {ocr?.state === 'Processing' && (
              <p role="status">
                {t(
                  (
                    {
                      Normalizing: 'Se normalizează documentul',
                      Rendering: 'Se pregătesc paginile',
                      Extracting: 'Se citesc paginile',
                      Validating: 'Se verifică propunerile',
                    } as Any
                  )[ocr.stage] || 'Procesare',
                  (
                    {
                      Normalizing: 'Normalizing document',
                      Rendering: 'Preparing pages',
                      Extracting: 'Reading pages',
                      Validating: 'Checking proposals',
                    } as Any
                  )[ocr.stage] || 'Processing',
                )}{' '}
                · {ocr.completedPages}/{ocr.totalPages || '…'} {t('pagini', 'pages')}
                {ocr.failedPages > 0
                  ? ' · ' +
                    ocr.failedPages +
                    ' ' +
                    t('necesită verificare manuală', 'need manual review')
                  : ''}
              </p>
            )}
            {file.scan === 'AwaitingCompletion' && (
              <div className="issue warning">
                <p>
                  {t(
                    'Fișierul este păstrat, dar încărcarea trebuie finalizată înainte de scanare.',
                    'File is retained, but upload must be completed before scanning.',
                  )}
                </p>
                <button className="secondary" disabled={intakeDisabled} onClick={() => complete(file)}>
                  {t('Finalizează încărcarea', 'Complete upload')}
                </button>
              </div>
            )}
            {file.scan === 'Clean' && (
              <details className="capture-document-tools">
                <summary>{t('Opțiuni document', 'Document options')}</summary>
              <div className="actions">
                <a
                  className="secondary"
                  href={'/api/report-attachments/' + file.id}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('Vezi originalul', 'View original')}
                </a>
                <button
                  className="secondary"
                  disabled={intakeDisabled || ['Pending', 'Processing'].includes(ocr?.state)}
                  onClick={() =>
                    run(async () => {
                      await api(`/reports/${report.id}/documents/${file.id}/extract`, 'POST', {
                        version: report.version,
                        reason,
                      });
                      AutoFillIds([file.id]);
                      await refresh();
                    })
                  }
                >
                  {['Pending', 'Processing'].includes(ocr?.state)
                    ? t('Extragere în curs…', 'Extracting…')
                    : t('Extrage / reîncearcă OCR', 'Extract / retry OCR')}
                </button>
              </div>
              {ocr?.text && <details className="ocr-transcript"><summary>{t('Text OCR complet', 'Full OCR text')}</summary><pre className="ocr-text">{ocr.text}</pre></details>}
              </details>
            )}
            {ocr?.state === 'Failed' && (
              <div className="issue warning">
                <p>
                  {t(
                    'Extragerea a eșuat. Poți completa manual bonul și păstra acest original.',
                    'Extraction failed. You can enter the receipt manually and retain this original.',
                  )}
                </p>
                <button
                  className="secondary"
                  disabled={intakeDisabled || manualDisabled}
                  onClick={() =>
                    edit({
                      ...newReceipt(),
                      sourceAttachmentId: file.id,
                      sourceOriginal: { ...file, url: '/api/report-attachments/' + file.id },
                    })
                  }
                >
                  {t('Completează manual din acest original', 'Enter manually from this original')}
                </button>
              </div>
            )}
            {file.scan === 'Clean' && (
              <OcrGroupBoard
                file={file}
                report={report}
                t={t}
                run={run}
                refresh={refresh}
                autoOpen={!!autoFill && (autoFillIds === null || autoFillIds.includes(file.id)) && !intakeDisabled && !manualDisabled && !!ocr && !['Pending','Processing','Failed'].includes(ocr.state)}
                activeEditingGroupId={activeGroupId}
                disabled={intakeDisabled}
                createDisabled={manualDisabled}
                propose={(candidate: Any) => propose(file, candidate)}
                linkExisting={(candidate: Any, line: Any) =>
                  edit({
                    ...line,
                    sourceGroupId: candidate.sourceGroupId,
                    sourceAttachmentId: file.id,
                    ocrCandidate: candidate,
                    sourceOriginal: {
                      ...file,
                      url:
                        '/api/report-attachments/' +
                        file.id +
                        (file.mime === 'application/pdf'
                          ? '#page=' + (candidate.pages?.[0] || 1)
                          : ''),
                      previewUrl:
                        file.mime === 'image/heic'
                          ? '/api/reports/' + report.id + '/documents/' + file.id + '/preview'
                          : null,
                    },
                  })
                }
              />
            )}

          </div>
        );
      })}
    </section>
  );
}
