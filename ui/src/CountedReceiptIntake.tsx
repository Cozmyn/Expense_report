import { useEffect, useState } from 'react';
import { CheckCircle2, Receipt } from 'lucide-react';
import { api } from './api';
import DocumentViewer from './DocumentViewer';
import './styles/counted-receipts.css';

type Any = Record<string, any>;

// Count confirmation is separate from saving a receipt. The server persists
// the exact slots; reloads and retries never create another set implicitly.
export default function CountedReceiptIntake({ file, report, t, run, refresh, propose,
  disabled, createDisabled, authorized, reason }: Any) {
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
  const ready = !!summary && review.version === report.version;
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
  if (!summary) return <p role="alert">{t('Numărul nu este disponibil. Actualizează pagina.','Receipt count unavailable. Refresh the page.')}</p>;
  const confirmed = summary.confirmed as number | null;
  const detected = Number(summary.detected || 0);
  const saved = Number(summary.saved || 0);
  const maximum = Math.max(0, Math.min(50, 50 - report.lines.length + saved));
  const minimum = Math.max(1, saved);
  const valid = Number.isInteger(Number(count)) && Number(count) >= minimum && Number(count) <= maximum;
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
          : t('OCR nu a identificat bonuri sigur','OCR could not reliably identify receipts')}</h3>
      </div>
      {!confirmed && <p>{t('Verifică documentul original. Câte bonuri distincte conține? Nu trebuie să selectezi sau să delimitezi nimic.',
        'Check the original document. How many distinct receipts does it contain? No selecting or drawing is required.')}</p>}
      {confirmed && <p role="status"><strong>{saved} / {confirmed}</strong> {t('bonuri salvate','receipts saved')}</p>}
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
          <input type="number" min={minimum} max={maximum} step={1} value={count} disabled={locked}
            onChange={e => Count(e.target.value)} />
        </label>
        <p className="small muted">{t('Dacă numărul diferă, completezi bonurile rămase manual, unul câte unul, din același original.',
          'If the count differs, enter the remaining receipts manually, one at a time, from the same original.')}</p>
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
