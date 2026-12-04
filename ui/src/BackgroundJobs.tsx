import { displayDateTime, uiLabel } from './i18n.mjs';
import { useState } from 'react';
import { useStatusRead } from './useStatusRead';
import { api } from './api';
import { Field } from './Fields';

type Any = Record<string, any>;
function jobFeedback(j:Any,t:(ro:string,en:string)=>string){
  if(j.state==='Skipped')return t('Mesajul nu mai era necesar și nu a fost trimis.','The message was no longer required and was not sent.');
  if(j.kind==='Email'&&j.state==='Failed')return t('Livrarea nu a putut fi confirmată. Verifică rezultatul la furnizorul de e-mail înainte de orice retrimitere.','Delivery could not be confirmed. Verify the outcome with the email provider before any resend.');
  if(j.state==='Failed')return t('Operațiunea necesită intervenție. Consultă istoricul și reîncearcă după verificare.','The operation needs attention. Review the history and retry after checking.');
  if(j.error&&j.state==='Pending')return t('Operațiunea va fi reîncercată automat.','The operation will be retried automatically.');
  return '';
}

export function JobsPage({ t, run, busy, statusEnabled = true }: Any) {
  const [reason, Reason] = useState('');
  const jobs = useStatusRead<Any[]>('admin-jobs',
    signal=>api('/admin/jobs','GET',undefined,{signal}),5000,statusEnabled&&!busy);
  // Dependency probes are more expensive than reading the job queue.
  const system = useStatusRead<{health:Any;metrics:Any}>('admin-health',async signal=>{
    const [health,metrics]=await Promise.all([
      api('/admin/health','GET',undefined,{signal}),api('/admin/ocr-metrics','GET',undefined,{signal})]);
    return {health,metrics};
  },30000,statusEnabled&&!busy);
  const rows=jobs.data || [];
  const {health,metrics}=system.data || {};
  return (
    <section className="panel lm-data-view lm-jobs-view">
      <h1>{t('Stare sistem și OCR', 'System & OCR status')}</h1>
      {metrics && (
        <section>
          <h2>{t('Procesarea documentelor', 'Document processing')}</h2>
          <div className="form-grid">
            {Object.entries(metrics).map(([key, value]) => (
              <p key={key}>
                <strong>
                  {t(
                    (
                      {
                        documents: 'Documente',
                        sourcePages: 'Pagini sursă',
                        verifiedGroups: 'Grupuri verificate',
                        needsReview: 'Grupuri de verificat',
                        quarantined: 'În carantină',
                        queuedJobs: 'Operațiuni în coadă',
                        failedJobs: 'Operațiuni eșuate',
                        outboxPending: 'Evenimente de livrat',
                        verifiedEvents: 'Verificări înregistrate',
                        correctionEvents: 'Intervenții înregistrate',
                      } as Any
                    )[key] || key,
                    (
                      {
                        documents: 'Documents',
                        sourcePages: 'Source pages',
                        verifiedGroups: 'Verified groups',
                        needsReview: 'Groups to review',
                        quarantined: 'Quarantined',
                        queuedJobs: 'Queued jobs',
                        failedJobs: 'Failed jobs',
                        outboxPending: 'Pending events',
                        verifiedEvents: 'Recorded verifications',
                        correctionEvents: 'Recorded corrections',
                      } as Any
                    )[key] || key,
                  )}
                </strong>
                : {String(value)}
              </p>
            ))}
          </div>
          <p className="small muted">
            {t(
              'Intervențiile nu reprezintă o măsură a preciziei OCR. Precizia se evaluează separat, pe un set etichetat.',
              'Intervention counts are not an OCR accuracy measure. Accuracy requires a separately labelled corpus.',
            )}
          </p>
        </section>
      )}
      {health && (
        <div className="form-grid">
          {Object.entries(health).map(([key, value]) => (
            <p key={key}>
              <strong>
                {t(
                  (
                    {
                      ocrStatus: 'Stare OCR',
                      ocrExtractorVersion: 'Versiune parser',
                      ocrTextEngine: 'Motor text PDF',
                      ocrImageEngine: 'Motor imagine',
                      ocrMissingLanguages: 'Limbi indisponibile',
                      ocrNormalization: 'Normalizare PDF',
                      ocrImageRotation: 'Corecție orientare',
                      database: 'Bază de date',
                      scanner: 'Scanare antivirus',
                      smtp: 'Livrare e-mail',
                      storage: 'Stocare',
                      ocrProvider: 'Furnizor OCR',
                      ocrLanguages: 'Limbi OCR',
                      queuedJobs: 'Operațiuni în coadă',
                      failedJobs: 'Operațiuni eșuate',
                      schemaVersion: 'Versiune schemă',
                    } as Any
                  )[key] || key,
                  (
                    {
                      ocrStatus: 'OCR status',
                      ocrExtractorVersion: 'Parser version',
                      ocrTextEngine: 'PDF text engine',
                      ocrImageEngine: 'Image engine',
                      ocrMissingLanguages: 'Unavailable languages',
                      ocrNormalization: 'PDF normalization',
                      ocrImageRotation: 'Orientation recovery',
                      database: 'Database',
                      scanner: 'Virus scanning',
                      smtp: 'Email delivery',
                      storage: 'Storage',
                      ocrProvider: 'OCR provider',
                      ocrLanguages: 'OCR languages',
                      queuedJobs: 'Queued jobs',
                      failedJobs: 'Failed jobs',
                      schemaVersion: 'Schema version',
                    } as Any
                  )[key] || key,
                )}
              </strong>
              : {String(value)}
            </p>
          ))}
        </div>
      )}
      {(jobs.failed || system.failed) && <p className="small muted" role="status">{t(
        'Unele stări nu au putut fi actualizate. Se va reîncerca automat.',
        'Some statuses could not be updated. Retrying automatically.')}</p>}
      {!jobs.data && !jobs.failed && <p role="status">{t('Se încarcă operațiunile…','Loading operations…')}</p>}
      {jobs.data && !rows.length && <p>{t('Nicio operațiune înregistrată.', 'No recorded operations.')}</p>}
      {rows.some(j=>j.state==='Failed') && <Field name={t('Motiv pentru reîncercare', 'Retry reason')}>
        <input value={reason} onChange={(e) => Reason(e.target.value)} />
      </Field>}
      {rows.map((j) => (
        <div className="simple-row" key={j.id}>
          <span>
            <strong>
              {uiLabel('job',j.kind,t)} · {uiLabel('status',j.state,t)}
            </strong>
            <small>
              {j.attempts} {t('încercări', 'attempts')} · {displayDateTime(j.due,t)}
            </small>
            <small>{jobFeedback(j,t)}</small>
            {j.completedAt&&<small>{t('Finalizat la','Completed at')}: {displayDateTime(j.completedAt,t)}</small>}
          </span>
          {j.state === 'Failed' && (
            <button
              className="secondary"
              disabled={busy || jobs.failed || reason.trim().length < 3}
              onClick={() =>
                run(async () => {
                  await api('/admin/jobs/' + j.id + '/retry', 'POST', { reason });
                  // Returning from the explicit mutation resumes live reads.
                })
              }
            >
              {t('Reîncearcă', 'Retry')}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
export function ReportJobs({ report, t, busy, statusEnabled = true }: Any) {
  const live = useStatusRead<Any[]>('report-jobs:'+report.id+':'+report.version,
    signal=>api('/reports/' + report.id + '/jobs','GET',undefined,{signal}),5000,statusEnabled&&!busy);
  const jobs=live.data || [];
  return (
    <section className="panel">
      <div className="section-heading">
        <h2>{t('Documente și livrare notificări', 'Documents & notification delivery')}</h2>
      </div>
      {live.failed && <p className="small muted" role="status">{t(
        'Starea nu a putut fi actualizată. Se va reîncerca automat.',
        'Status could not be updated. Retrying automatically.')}</p>}
      {!live.data && !live.failed && <p role="status">{t('Se încarcă operațiunile…','Loading operations…')}</p>}
      {jobs.map((j) => (
        <div className="simple-row" key={j.id}>
          <strong>{uiLabel('job',j.kind,t)}</strong>
          <span>
            {uiLabel('status',j.state,t)}{' '}
            · {j.attempts} {t('încercări', 'attempts')}
            {jobFeedback(j,t)&&<small>{jobFeedback(j,t)}</small>}
          </span>
        </div>
      ))}
      {live.data && !jobs.length && <p>{t('Nicio operațiune înregistrată.', 'No recorded operations.')}</p>}
    </section>
  );
}
