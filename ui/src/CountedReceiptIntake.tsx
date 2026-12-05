import { numericTextError } from './numericText.mjs';
import { NumericInput } from './components/ui/NumericInput';
import { useEffect, useState } from 'react';
import { CheckCircle2, Receipt } from 'lucide-react';
import { api } from './api';
import DocumentViewer from './DocumentViewer';
import './styles/counted-receipts.css';

type Any = Record<string, any>;

// Count confirmation is separate from saving a receipt. The server persists
// the exact slots; reloads and retries never create another set implicitly.
export default function CountedReceiptIntake({ file, report, t, run, refresh, propose,
  disabled, createDisabled, authorized, advanced = false, reason }: Any) {
  const [data, Data] = useState<Any | null>(null);
  const [error, ErrorText] = useState('');
  const [retry, Retry] = useState(0);
  const [changing, Changing] = useState(false);
  const [changeCount, ChangeCount] = useState(false);
  const [count, Count] = useState('');
  const [openRequested, OpenRequested] = useState(false);
  const base = '/reports/' + report.id + '/documents/' + file.id;
  useEffect(() => {
    let live = true;
    api(base + '/review').then(result => {
      if (live) { Data(result); ErrorText(''); }
    }).catch(e => { if (live) ErrorText(e.message); });
    return () => { live = false; };
  }, [base, report.version, file.ocr, retry]);
  const review = data?.review;
  const summary = review?.receiptCount;
  const ocrState = file.ocr ? JSON.parse(file.ocr).state : null;
  const processing = ocrState === 'Pending' || ocrState === 'Processing';
  const ready = !!summary && review.version === report.version && !processing;
  // A stale review is refreshed automatically; confirmation still uses
  // optimistic concurrency and is never performed by the polling loop.
  useEffect(() => {
    if (!review || review.version === report.version || changing || disabled || error || processing) return;
    let active = true;
    const timer = window.setTimeout(() => {
      // The parent report has its own live read. Only re-read this review;
      // never launch a second workspace refresh or retry a mutation here.
      if (active && !document.hidden) Retry(n => n + 1);
    }, 1500);
    const visible = () => { if (active && !document.hidden) Retry(n => n + 1); };
    document.addEventListener('visibilitychange', visible);
    return () => { active = false; window.clearTimeout(timer); document.removeEventListener('visibilitychange', visible); };
  }, [review?.version, report.version, changing, disabled, error, processing, retry]);
  const pending = (review?.candidates || []).filter((g: Any) => g.state === 'ReviewRequired' && !g.expenseId);
  const first = pending[0];
  const locked = disabled || changing || !ready;
  const openFirst = () => first && propose({ ...first, sourceGroupId: first.id });
  useEffect(() => {
    if (!openRequested || locked || createDisabled || !summary?.confirmed || !first) return;
    if (openFirst()) OpenRequested(false);
  }, [openRequested, locked, createDisabled, review, report.version]);
  const perform = (work: () => Promise<void>) => {
    if (changing || disabled) return;
    Changing(true);
    void run(async () => {
      try { await work(); }
      finally { Changing(false); }
    });
  };
  if (error) return <div role="alert"><p>{error}</p><button type="button" className="secondary"
    onClick={() => Retry(n => n + 1)}>{t('Reîncearcă','Retry')}</button></div>;
  if (!data) return <p role="status">{t('Se verifică numărul de bonuri…','Checking receipt count…')}</p>;
  if (!data.available) {
    const failed = file.ocr && JSON.parse(file.ocr).state === 'Failed';
    return failed && authorized ? <button type="button" className="secondary" disabled={disabled || changing}
      onClick={() => perform(async () => {
        await api(base + '/review/start','POST',{version:report.version,reason:reason || 'Manual receipt count after OCR failure'});
        await refresh(); Retry(n => n + 1); ChangeCount(true);
      })}>{t('Introdu numărul de bonuri manual','Enter receipt count manually')}</button>
      : <p role="status">{t('Se citesc documentele…','Reading documents…')}</p>;
  }
  if (!summary) return <div role="alert"><p>{t('Numărul de bonuri nu este disponibil.','Receipt count is unavailable.')}</p>
    <button type="button" className="secondary" onClick={()=>Retry(n=>n+1)}>{t('Reîncearcă','Retry')}</button></div>;
  if (!ready && !processing) return <p role="status">{t('Se actualizează numărul de bonuri…','Updating receipt count…')}</p>;
  const confirmed = summary.confirmed as number | null;
  const detected = Number(summary.detected || 0);
  const readablePages = Number(summary.readablePages || 0);
  const failedPages = Number(summary.failedPages || 0);
  const failureReasons = [...new Set((review?.pageStates || []).map((p:Any)=>p.failureReason).filter(Boolean))] as string[];
  const failureLabels:Record<string,[string,string]> = {
    OCR_TIMEOUT:['Motorul OCR a depășit timpul de citire.','OCR engine timed out.'],
    OCR_IMAGE_TOO_LARGE:['Imaginea depășește limita motorului OCR.','Image exceeds the OCR engine limit.'],
    OCR_SERVICE_UNAVAILABLE:['Serviciul OCR nu răspunde.','OCR service is not responding.'],
    OCR_RECOGNITION_FAILED:['Motorul OCR nu a putut interpreta imaginea.','OCR engine could not interpret the image.'],
    OCR_INVALID_RESPONSE:['Motorul OCR a returnat un rezultat nevalid.','OCR engine returned an invalid result.'],
    OCR_EXTRACTION_FAILED:['Pregătirea sau citirea documentului a eșuat.','Document preparation or reading failed.'],
  };
  const saved = Number(summary.saved || 0);
  const maximum = Math.max(0, Math.min(50, 50 - report.lines.length + saved));
  const minimum = Math.max(1, saved);
  const valid = numericTextError(count,{min:minimum,max:maximum,step:1,required:true}) === null;
  const confirm = (value: number) => {
    if (locked || !authorized || value < minimum || value > maximum) return;
    perform(async () => {
      await api(base + '/receipt-count','POST',{version:review.version,count:value,reason:reason || undefined});
      await refresh();
      ChangeCount(false); OpenRequested(true); Retry(n => n + 1);
    });
  };
  const adjusting = changeCount || (!confirmed && detected === 0);
  const original = {...file, reportId:report.id, url:'/api/report-attachments/' + file.id,
    previewUrl:file.mime === 'image/heic' ? '/api' + base + '/preview' : null};
  return <section className="counted-receipt-intake" aria-label={t('Confirmarea numărului de bonuri','Receipt count confirmation')}>
    <div className="counted-receipt-copy">
      <div className="counted-receipt-heading">
        {confirmed ? <CheckCircle2 size={24} aria-hidden="true"/> : <Receipt size={24} aria-hidden="true"/>}
        <h3>{confirmed ? t('Număr de bonuri confirmat','Receipt count confirmed')
          : detected ? t('OCR a găsit','OCR found') + ' ' + detected + ' ' + (detected === 1 ? t('bon','receipt') : t('bonuri','receipts'))
          : readablePages > 0
            ? t('Textul a fost citit, dar numărul de bonuri nu a fost identificat', 'Text was read, but the receipt count could not be determined')
            : t('OCR nu a extras text lizibil', 'OCR did not extract readable text')}</h3>
      </div>
      {!confirmed && <p>{t('Verifică documentul original și confirmă câte bonuri distincte conține. Nu trebuie să desenezi sau să delimitezi nimic.',
        'Check the original and confirm how many distinct receipts it contains. No drawing or boundary selection is required.')}</p>}
      {processing ? <p role="status">{t('Se recitește documentul…', 'Re-reading the document…')}</p> : <>
        {readablePages > 0 && <p className="small muted" role="status">{t('Text OCR disponibil pe', 'OCR text available on')} {readablePages}/{review.pageCount} {t('pagini.', 'pages.')} {advanced ? t('Îl poți folosi și după corectarea numărului.', 'You can use it even after correcting the count.') : t('Verifică valorile propuse în formular.', 'Check the proposed values in the form.')}</p>}
        {failedPages > 0 && <p className="small issue warning">{failedPages} {t('pagini nu au putut fi citite. Verifică originalul.', 'pages could not be read. Check the original.')}</p>}
        {failureReasons.length > 0 && <p className="small issue warning" role="status">{failureReasons.map(code=>failureLabels[code]?t(...failureLabels[code]):t('Citire incompletă.','Incomplete reading.')).join(' ')}</p>}
        {authorized && ocrState !== 'Failed' && (!detected || !readablePages || failedPages > 0) && <button type="button" className="secondary" disabled={locked}
          onClick={() => perform(async () => {
            await api(base + '/extract', 'POST', {version:review.version, reason:reason || undefined});
            await refresh(); Retry(n => n + 1);
          })}>{t('Reîncearcă citirea OCR', 'Retry OCR reading')}</button>}
      </>}
      {confirmed && <div className="lm-counted-progress">
        <p role="status"><strong>{saved} / {confirmed}</strong> {t('bonuri salvate','receipts saved')}</p>
        {Number.isSafeInteger(confirmed) && Number.isSafeInteger(saved) && saved>=0 && saved<=confirmed &&
          <progress max={confirmed} value={saved} aria-label={t('Bonuri salvate din numărul confirmat','Saved receipts out of confirmed count')}
            aria-valuetext={saved+' / '+confirmed}/>}
      </div>}
      {!authorized && !confirmed && <p>{t('Confirmarea necesită acces OCR autorizat.','Confirmation requires authorized OCR access.')}</p>}
      {!confirmed && !adjusting && authorized && <div className="actions">
        <button type="button" className="primary" disabled={locked || detected > maximum} onClick={() => confirm(detected)}>
          {t('Da, sunt','Yes, there are')} {detected} {detected === 1 ? t('bon','receipt') : t('bonuri','receipts')}
        </button>
        <button type="button" className="secondary" disabled={locked} onClick={() => { Count(String(detected)); ChangeCount(true); }}>
          {t('Nu, modific numărul','No, change the count')}
        </button>
      </div>}
      {adjusting && authorized && <div className="counted-receipt-number">
        <label className="field">{t('Numărul real de bonuri','Actual receipt count')}
          <NumericInput min={minimum} max={maximum} step={1} value={count} disabled={locked}
            onChange={e => Count(e.target.value)} />
        </label>
        <p className="small muted">{advanced ? t('Dacă numărul diferă, completezi bonurile unul câte unul. Poți selecta valorile din textul OCR disponibil sau le poți scrie manual.',
          'If the count differs, enter receipts one at a time. Choose values from available OCR text or type them manually.')
          : t('Completezi bonurile unul câte unul. Valorile identificate sigur sunt propuse automat; completează sau corectează direct în formular.', 'Enter receipts one at a time. Reliably identified values are proposed automatically; complete or correct them directly in the form.')}</p>
        <div className="actions">
          <button type="button" className="primary" disabled={locked || !valid} onClick={() => confirm(Number(count))}>
            {t('Confirmă și începe completarea','Confirm and start entry')}
          </button>
          {(confirmed || detected > 0) && <button type="button" className="secondary" disabled={changing}
            onClick={() => ChangeCount(false)}>{t('Înapoi','Back')}</button>}
        </div>
      </div>}
      {confirmed && !adjusting && <div className="actions">
        {first && <button type="button" className="primary" disabled={locked || createDisabled}
          onClick={openFirst}>{t('Continuă cu bonul','Continue with receipt')} {saved + 1} {t('din','of')} {confirmed}</button>}
        {authorized && <button type="button" className="secondary" disabled={locked} onClick={() => { Count(String(confirmed)); ChangeCount(true); }}>
          {t('Modifică numărul','Change count')}</button>}
      </div>}
    </div>
    {(!confirmed || adjusting) && <div className="counted-receipt-original">
      <DocumentViewer key={file.id} document={original} t={t}/>
    </div>}
  </section>;
}
