import { NativeSelect } from './components/ui/select';
import { Button } from './components/ui/button';
import { Upload, Receipt, ScanLine } from 'lucide-react';
import { add } from './decimal.mjs';
import { UNMAPPED_VAT_ID } from './receiptDraftTaxes.mjs';
import OcrGroupBoard from './OcrGroupBoard';
import CountedReceiptIntake from './CountedReceiptIntake';
import OcrProcessingProgress from './OcrProcessingProgress';
import DocumentViewer from './DocumentViewer';
import React, { useEffect, useState } from 'react';
import { api, upload as transfer } from './api';
import { newReceipt } from './ReceiptModal';
import { ocrReceiptCui } from './ocrCorrection.mjs';
type Any = Record<string, any>;
type OcrIntakeMode = 'Counted' | 'Single' | 'Multiple';
// New uploads always request OCR. The legacy Manual value is read-only here.
function manualOriginal(file: Any, reportId: string) {
  return {...file, reportId, url: '/api/report-attachments/' + file.id,
    previewUrl: file.mime === 'image/heic' ? `/api/reports/${reportId}/documents/${file.id}/preview` : null};
}
export async function prepareReceipt(report: Any, file: Any, candidate: Any, masters: Any[], t: (ro: string, en: string) => string, refresh: () => Promise<any>, automatic = false) {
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
      // Positive OCR evidence is already matched to the configured company CUI on the server.
      // Missing evidence never proves absence.
      data.hasCompanyCui = data.country && data.country !== 'RO' ? false : candidate.fields?.hasCompanyCui?.value === 'true' ? true : null;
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
        const match = /^tax(Base|Vat):(\d{1,2}(?:\.\d+)?)$/.exec(key);
        if (!match || field?.value == null) continue;
        const rate = match[2];
        if (match[1] === 'Base') {
          // Do not invent a paid VAT value or a rate from a base-only proposal.
          if (totals[rate]) totals[rate].base = String(field.value);
        } else {
          totals[rate] ??= { base: 0, vat: 0 };
          totals[rate].vat = String(field.value);
        }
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
      // A suggestion is just an editable initial value. A saved empty or
      // changed description always wins; never reinsert text after deletion.
      if (!candidate.correctedExpense && candidate.fields?.description?.value)
        data.description = String(candidate.fields.description.value);
      Object.assign(data, candidate.correctedExpense || {});
      // An old OCR proposal is evidence, not an authoritative fiscal name.
      if (data.supplier === candidate.fields?.supplier?.value) data.supplier = '';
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
        hasNextReceipt: latest.review.candidates.some((g: Any) => g.id !== group.id && g.state === 'ReviewRequired'),
        autoNextReceipt: automatic,
        countedIntake: file.receiptMode === 'Counted',
        manualCountSlot: !!group.manualCountSlot,
        receiptPosition: latest.review.candidates.findIndex((g: Any) => g.id === group.id) + 1,
        receiptCount: latest.review.candidates.length,
      };
}

export default function CapturePanel({ report, t, run, refresh, reason, edit, editing, masters, manualDisabled, sectionRef, editor, activeGroupId, autoFill, pendingIntake, busy, splitRequest, onSplitRequestHandled, compactFinance = false, ocrTools = false, ocrIntake = false }: Any) {
  const fileInput = React.useRef<HTMLInputElement>(null);
  const [working, W] = useState(false),
    [progress, Progress] = useState(0),
    [receiptMode, ReceiptMode] = useState<OcrIntakeMode>('Counted'),
    [queued, Queued] = useState<Array<{ file: File; mode: OcrIntakeMode }>>([]),
    [manualSourceId, ManualSourceId] = useState<string>(''),
    [activeFile, ActiveFile] = useState(''),
    [completedFiles, CompletedFiles] = useState(0),
    [uploadWarning, UploadWarning] = useState(''),
    [autoFillIds, AutoFillIds] = useState<string[] | null>(null),
    [openingCandidate, OpeningCandidate] = useState(false);
  // null: choose the first eligible existing document on this report.
  // []: paused after opening/canceling/saving; never reopen on polling.
  useEffect(() => { if (editing) AutoFillIds([]); }, [!!editing]);
  const files = (report.attachments || []).filter((f: Any) => !f.archived);
  const manualFiles = files.filter((f: Any) => f.receiptMode === 'Manual');
  const cleanManualFiles = manualFiles.filter((f: Any) => f.scan === 'Clean');
  const manualSource = cleanManualFiles.find((f: Any) => f.id === (editing?.manualEntry ? editing.sourceAttachmentId : manualSourceId)) || cleanManualFiles[0];
  // Previously uploaded manual originals remain usable; they do not enable
  // a manual mode for new uploads.
  const manualWorkspace = manualFiles.length > 0 && (!editing || editing.manualEntry);
  const chooseManualSource = (id: string) => {
    const file = cleanManualFiles.find((f: Any) => f.id === id);
    if (!file) return;
    ManualSourceId(file.id);
    if (editing?.manualEntry) edit((previous: Any) => ({...previous, sourceAttachmentId: file.id,
      sourceOriginal: manualOriginal(file, report.id)}));
  };
  const startManual = () => {
    if (!manualSource || manualDisabled || busy || editing || working) return;
    ManualSourceId(manualSource.id);
    const receipt = newReceipt();
    edit({...receipt, manualEntry: true, sourceAttachmentId: manualSource.id,
      sourceOriginal: manualOriginal(manualSource, report.id), data: {...receipt.data, date: '', country: '', amount: ''}});
  };
  useEffect(() => { ReceiptMode('Counted'); ManualSourceId(''); Queued([]); }, [report.id]);
  const pendingFiles = files.filter((f: Any) => f.capture && (
    f.scan !== 'Clean' || pendingIntake.includes(f.id) ||
    !f.ocr || ['Pending','Processing'].includes(JSON.parse(f.ocr).state)));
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
      }, 1500);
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
      if (file.receiptMode !== 'Manual') AutoFillIds([file.id]);
      else ManualSourceId(file.id);
    });
  const upload = (selected: Array<{ file: File; mode: OcrIntakeMode }>) =>
    run(async () => {
      if (!ocrIntake || manualDisabled) return;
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
          const { file } = item;
          const mode: OcrIntakeMode = ocrTools && ['Single','Multiple'].includes(item.mode) ? item.mode : 'Counted';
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
  const propose = (file: Any, candidate: Any, automatic = false): boolean => {
    if (opening.current || editing || working || manualDisabled) return false;
    opening.current = true;
    OpeningCandidate(true);
    AutoFillIds([]);
    void run(async () => {
      try {
        edit(await prepareReceipt(report, file, candidate, masters, t, refresh, automatic));
      } finally {
        opening.current = false;
        OpeningCandidate(false);
      }
    });
    return true;
  };
  const intakeDisabled = !!editing || working || openingCandidate || busy;
  const uploadMode: OcrIntakeMode = ocrTools ? receiptMode : 'Counted';
  if (compactFinance && editing) return <section data-ui-workflow="capture" className="capture-panel finance-focused-receipt" ref={sectionRef}>{editor}</section>;
  return (
    <section data-ui-workflow="capture" className="panel capture-panel" ref={sectionRef} tabIndex={-1}
      aria-label={t('Documente și bonuri', 'Documents & receipts')}>
      <div className="section-heading capture-heading">
        <h2><Receipt className="lm-workflow-heading-icon" size={22} aria-hidden="true" />{t('Documente și bonuri', 'Documents & receipts')}</h2>
      </div>
      {!editing && <p className="capture-ocr-note"><ScanLine size={18} aria-hidden="true"/>
        {t('Citire automată OCR activă pentru toate documentele noi. Verifică și corectează valorile propuse în formular.', 'Automatic OCR is enabled for all new documents. Check and correct the proposed values in the form.')}
      </p>}
      {!editing && <div className="receipt-intake-grid receipt-intake-compact">
        {ocrTools && <label className="field">
          <span>{t('Ce conține documentul?', 'What does the document contain?')}</span>
          <NativeSelect aria-label={t('Ce conține documentul?', 'What does the document contain?')} value={receiptMode} disabled={intakeDisabled || manualDisabled} onChange={(e) => ReceiptMode(e.target.value as OcrIntakeMode)}>
            <option value="Counted">{t('Detectare automată · fără delimitare', 'Automatic detection · no drawing')}</option>
            <option value="Single">{t('Un singur bon / o factură (avansat)', 'One receipt / invoice (advanced)')}</option>
            <option value="Multiple">{t('Mai multe bonuri (avansat)', 'Multiple receipts (advanced)')}</option>
          </NativeSelect>
        </label>}
        <div className="field receipt-upload capture-upload-control">
          <span>{t('Adaugă PDF sau fotografie', 'Add a PDF or photo')}</span>
          <Button type="button" className="primary capture-choose-files" disabled={intakeDisabled || manualDisabled || !ocrIntake} onClick={() => fileInput.current?.click()}>
            <Upload size={20} aria-hidden="true" />{t('Alege fișiere', 'Choose files')}
          </Button>
          <small>{t('PDF, JPG, PNG sau HEIC. Poți selecta mai multe fișiere.', 'PDF, JPG, PNG or HEIC. You can select multiple files.')}</small>
          <input className="capture-native-file" tabIndex={-1} aria-label={t('Adaugă PDF sau fotografie', 'Add a PDF or photo')} ref={fileInput} type="file" multiple
            disabled={intakeDisabled || manualDisabled || !ocrIntake} accept=".pdf,.jpg,.jpeg,.png,.heic,.heif"
            onChange={(e) => {
              const selected = Array.from(e.target.files || []);
              if (selected.length === 1) {
                Queued([]);
                void upload([{file:selected[0], mode:uploadMode}]);
              } else if (selected.length > 1) {
                Queued(selected.map(file => ({file, mode:uploadMode})));
              }
              e.target.value = '';
            }}/>
        </div>
      </div>}
      {!editing && manualFiles.length > 0 && <p className="small muted">
        {t('Documentele încărcate anterior fără OCR rămân disponibile mai jos. Poți elimina un document neutilizat și îl poți încărca din nou pentru citire automată.', 'Earlier documents uploaded without OCR remain available below. You may remove an unused document and upload it again for automatic reading.')}
      </p>}
      {uploadWarning && <div className="issue warning" role="alert">{uploadWarning}</div>}
      {queued.length > 0 && !working && (
        <section className="capture-file-queue" aria-label={t('Fișiere pregătite pentru încărcare', 'Files ready to upload')}>
          <h3>{t('Verifică fișierele selectate', 'Review selected files')} ({queued.length})</h3>
          <p className="small muted">
            {t('Toate fișierele selectate vor fi scanate și citite automat.', 'All selected files will be scanned and read automatically.')}
          </p>
          {queued.map((item, index) => (
            <div className="capture-queued-file" key={index}>
              <span className="capture-file-name">{item.file.name}</span>
              {ocrTools && <label>
                <span className="small">{t('Conținut fișier', 'File content')}</span>
                <NativeSelect value={item.mode} onChange={(event) =>
                  Queued((old) => old.map((entry, i) => i === index
                    ? { ...entry, mode: event.target.value as OcrIntakeMode } : entry))}>
                  <option value="Counted">{t('Detectare automată · fără delimitare', 'Automatic detection · no drawing')}</option>
                  <option value="Single">{t('Un bon sau o factură (avansat)', 'One receipt or invoice (advanced)')}</option>
                  <option value="Multiple">{t('Mai multe bonuri (avansat)', 'Multiple receipts (advanced)')}</option>
                </NativeSelect>
              </label>}
              <button className="text-button" type="button" onClick={() =>
                Queued((old) => old.filter((_, i) => i !== index))}>
                {t('Elimină din selecție', 'Remove from selection')}
              </button>
            </div>
          ))}
          <div className="actions">
            <button type="button" className="primary" disabled={intakeDisabled || manualDisabled || !ocrIntake} onClick={() => void upload(queued)}>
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
      {manualWorkspace ? <div className="manual-entry-workspace">
        <div className="manual-entry-fields">
          {!editing && <>
            <h3>{t('Documente anterioare fără OCR', 'Earlier documents without OCR')}</h3>
            <p>{t('Poți continua completarea cheltuielilor din documentele deja încărcate. Documentele noi folosesc întotdeauna OCR.', 'You can finish entering expenses from documents already uploaded. New documents always use OCR.')}</p>
            <button type="button" className="primary" disabled={!manualSource || manualDisabled || intakeDisabled}
              onClick={startManual}>{t('Adaugă cheltuială manuală', 'Add manual expense')}</button>
          </>}
          {editor}
          {!editing && manualFiles.map((file: Any) => <div className="simple-row" key={file.id}>
            <span><strong>{file.name}</strong><small>{file.scan === 'Clean' ? t('Verificat · fără OCR', 'Scanned · no OCR') :
              file.scan === 'Rejected' ? t('Respins', 'Rejected') : t('Scanare în curs / încărcare incompletă', 'Scanning / upload incomplete')}</small></span>
            {file.scan === 'AwaitingCompletion' && <button type="button" className="secondary" disabled={intakeDisabled}
              onClick={() => complete(file)}>{t('Finalizează încărcarea', 'Complete upload')}</button>}
            {!JSON.parse(file.coveredLines || '[]').some((id: string) => report.lines.some((l: Any) => l.id === id)) &&
              <button type="button" className="text-button" disabled={intakeDisabled} onClick={() => {
                if (!window.confirm(t('Elimini documentul neutilizat?', 'Remove this unused document?'))) return;
                void run(async () => {
                  await api('/reports/' + report.id + '/attachments/' + file.id + '/archive','POST',
                    {version: report.version, reason: reason || 'Unused manual document removed'});
                  await refresh();
                });
              }}>{t('Elimină documentul', 'Remove document')}</button>}
          </div>)}
        </div>
        <aside className="manual-original-pane" aria-label={t('Documente justificative în previzualizare', 'Supporting document previews')}>
          <label className="field"><span>{t('Document justificativ al cheltuielii', 'Expense supporting document')}</span>
            <NativeSelect aria-label={t('Document justificativ al cheltuielii', 'Expense supporting document')}
              disabled={!cleanManualFiles.length || busy || working} value={manualSource?.id || ''}
              onChange={e => chooseManualSource(e.target.value)}>
              {!cleanManualFiles.length && <option value="">{t('Încarcă și așteaptă scanarea', 'Upload and wait for scanning')}</option>}
              {cleanManualFiles.map((f: Any) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </NativeSelect>
          </label>
          {manualSource && <DocumentViewer key={manualSource.id} document={manualOriginal(manualSource, report.id) as any} t={t} />}
        </aside>
      </div> : editor}
      {!editing && pendingFiles.map((file: Any) => {
        const ocr = file.ocr ? JSON.parse(file.ocr) : null;
        return (
          <div className="capture-document" key={file.id}>
            <div className="section-heading">
              <h3>{file.name}</h3>
              {!JSON.parse(file.coveredLines || '[]').length && <button type="button" className="secondary"
                disabled={intakeDisabled} onClick={() => {
                  if (!window.confirm(t('Renunți la acest document și toate bonurile nesalvate din el?', 'Discard this document and all its unsaved receipts?'))) return;
                  void run(async () => {
                    AutoFillIds([]);
                    await api('/reports/' + report.id + '/attachments/' + file.id + '/archive', 'POST',
                      {version: report.version, reason: reason || 'Document intake explicitly discarded'});
                    await refresh();
                  });
                }}>{t('Renunță la document', 'Discard document')}</button>}
            </div>
            <OcrProcessingProgress scan={file.scan} ocr={ocr} t={t}/>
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
            {(ocrTools || (ocrIntake && file.receiptMode === 'Counted')) && file.scan === 'Clean' && ocr?.state === 'Failed' && (
              <div className="issue warning">
                <p>{t('Extragerea a eșuat. Reîncearcă sau completează manual din acest original.', 'Extraction failed. Retry or enter details manually from this original.')}</p>
                <button className="secondary" disabled={intakeDisabled || manualDisabled} onClick={() =>
                  run(async () => {
                    await api(`/reports/${report.id}/documents/${file.id}/extract`, 'POST', {version:report.version, reason});
                    AutoFillIds([file.id]);
                    await refresh();
                  })}>{t('Reîncearcă OCR', 'Retry OCR')}</button>
              </div>
            )}
            {file.scan === 'Clean' && ocr && !['Pending','Processing'].includes(ocr.state) && (file.receiptMode === 'Counted' ? (
              <CountedReceiptIntake file={file} report={report} t={t} run={run} refresh={refresh}
                disabled={intakeDisabled} createDisabled={manualDisabled} authorized={ocrIntake} advanced={ocrTools} reason={reason}
                propose={(candidate: Any) => propose(file, candidate, true)} />
            ) : (
              <OcrGroupBoard
                file={file}
                report={report}
                t={t}
                run={run}
                refresh={refresh}
                advanced={ocrTools}
                autoOpen={!!autoFill && (autoFillIds === null || autoFillIds.includes(file.id)) && !intakeDisabled && !manualDisabled && !!ocr && !['Pending','Processing','Failed'].includes(ocr.state)}
                activeEditingGroupId={activeGroupId}
                requestedSplitGroupId={splitRequest?.fileId === file.id ? splitRequest.groupId : null}
                onSplitRequestHandled={onSplitRequestHandled}
                disabled={intakeDisabled}
                createDisabled={manualDisabled}
                propose={(candidate: Any, automatic = false) => propose(file, candidate, automatic)}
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
            ))}

          </div>
        );
      })}
    </section>
  );
}
