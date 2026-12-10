import { displayDateTime, uiLabel } from './i18n.mjs';
import { useEffect, useState } from 'react';
import { useVerifiedRead } from './useVerifiedRead';
import { useStatusRead } from './useStatusRead';
import { api } from './api';
import { Field, validateFields } from './Fields';
import { WorkspaceSearch, WorkspacePager } from './components/ui/WorkspaceListControls';
import { workspacePageWindow, workspaceTextMatches } from './workspaceCatalog.mjs';

type Any = Record<string, any>;
function jobFeedback(j:Any,t:(ro:string,en:string)=>string){
  if(j.state==='Skipped')return t('Mesajul nu mai era necesar și nu a fost trimis.','The message was no longer required and was not sent.');
  if(j.kind==='Email'&&j.state==='Failed')return t('Livrarea nu a putut fi confirmată. Verifică rezultatul la furnizorul de e-mail înainte de orice retrimitere.','Delivery could not be confirmed. Verify the outcome with the email provider before any resend.');
  if(j.state==='Failed')return t('Operațiunea necesită intervenție. Consultă istoricul și reîncearcă după verificare.','The operation needs attention. Review the history and retry after checking.');
  if(j.error&&j.state==='Pending')return t('Operațiunea va fi reîncercată automat.','The operation will be retried automatically.');
  return '';
}


type OcrMode = 'off'|'shadow'|'on';
type OcrModeSetting = {mode:OcrMode;source:'default'|'saved'|'invalid'};
function OcrModeControl({t,run,statusEnabled}:Any){
  const gate=useVerifiedRead();
  const [saved,Saved]=useState<OcrModeSetting|null>(null);
  const [mode,Mode]=useState<OcrMode>('on');
  const [reason,Reason]=useState('');
  const [confirmed,Confirmed]=useState(false);
  const valid=(data:OcrModeSetting)=>data&&['off','shadow','on'].includes(data.mode)&&['default','saved','invalid'].includes(data.source);
  const load=()=>gate.read(async()=>{
    const result=await api<OcrModeSetting>('/admin/ocr-runtime-mode');
    if(!valid(result))throw new Error(t('Setarea OCR nu este validă.','The OCR setting is invalid.'));
    return result;
  },data=>{Saved(data);Mode(data.mode);Reason('');Confirmed(false);});
  // A settings read is independent of the job/health polling. Do not enter
  // the global mutation busy state: that aborts their in-flight GETs and
  // can skip a visible queue state. VerifiedRead handles local failures.
  const refresh=()=>{void load().catch(()=>{});};
  useEffect(()=>{if(statusEnabled)refresh();},[statusEnabled]);
  const label=(value:OcrMode)=>value==='off'?t('Oprit','Off'):value==='shadow'?t('Shadow — doar evaluare','Shadow — evaluation only'):t('Activ','On');
  const disabled=!statusEnabled||gate.blocked;
  const save=(event:React.FormEvent)=>{event.preventDefault();if(disabled||!saved||!reason.trim()||(mode===saved.mode&&saved.source!=='invalid'))return;
    run(()=>gate.write(async()=>{
      Confirmed(false);
      try{
        const result=await api<OcrModeSetting>('/admin/ocr-runtime-mode','PUT',{mode,expectedMode:saved.mode,reason:reason.trim()});
        if(!valid(result))throw new Error(t('Răspuns OCR invalid.','Invalid OCR response.'));
        Saved(result);Mode(result.mode);Reason('');Confirmed(true);
      }catch(error){await load().catch(()=>{});throw error;}
    }));
  };
  return <details className="lm-operation-disclosure">
    <summary>{t('Setări OCR — mod de funcționare','OCR settings — operating mode')}{gate.state==='ready'&&saved?' · '+label(saved.mode):''}</summary>
    <p>{t('Controlează îmbunătățirile OCR pentru toate procesările noi. Motorul OCR și verificarea umană rămân active în toate modurile.','Controls OCR improvements for all new processing. The OCR engine and human review remain active in every mode.')}</p>
    {gate.state==='loading'&&<p role="status">{t('Se încarcă setarea…','Loading setting…')}</p>}
    {gate.state==='failed'&&<p role="alert">{t('Setarea nu a putut fi citită. Actualizează înainte de modificare.','The setting could not be read. Refresh before changing it.')}</p>}
    {saved?.source==='invalid'&&<p role="alert">{t('Setarea salvată este nevalidă; îmbunătățirile sunt oprite.','The saved setting is invalid; improvements are off.')}</p>}
    <form onSubmit={save}>
      <div className="form-grid">
        <Field name={t('Mod OCR','OCR mode')}>
          <select value={mode} disabled={disabled} onChange={event=>{Mode(event.target.value as OcrMode);Confirmed(false);}}>
            <option value="off">{label('off')}</option>
            <option value="shadow">{label('shadow')}</option>
            <option value="on">{label('on')}</option>
          </select>
        </Field>
        <Field name={t('Motivul modificării','Reason for change')}>
          <input value={reason} disabled={disabled} required maxLength={500} onChange={event=>{Reason(event.target.value);Confirmed(false);}}/>
        </Field>
      </div>
      <p className="small muted">{mode==='off'?t('Folosește citirea anterioară; păstrează corecția permanentă a etichetei numărului de document.','Uses previous extraction; keeps the permanent document-number label fix.'):mode==='shadow'?t('Evaluează noile reguli fără să aplice propunerile lor.','Evaluates new rules without applying their proposals.'):t('Aplică regulile noi. Precizia pe un lot independent de documente reale rămâne de validat.','Applies the new rules. Accuracy on an independent real-document set remains to be validated.')}</p>
      <div className="actions">
        <button type="submit" className="primary" disabled={disabled||!saved||!reason.trim()||(mode===saved.mode&&saved.source!=='invalid')}>{t('Salvează modul OCR','Save OCR mode')}</button>
        <button type="button" className="secondary" disabled={!statusEnabled||gate.saving||gate.state==='loading'} onClick={refresh}>{t('Actualizează setarea','Refresh setting')}</button>
      </div>
      {confirmed&&<p role="status" className="success">{t('Setarea OCR a fost salvată. Se aplică procesărilor noi.','OCR setting saved. Applies to new processing.')}</p>}
    </form>
  </details>;
}

export function JobsPage({ t, run, busy, statusEnabled = true }: Any) {
  const [reason, Reason] = useState('');
  const [query, Query] = useState('');
  const [state, State] = useState('');
  const [page, Page] = useState(0);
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
  const states=Array.from(new Set(rows.map(j=>String(j.state))));
  if(state&&!states.includes(state))states.push(state);
  const filtered=rows.filter(j=>(!state||j.state===state)&&workspaceTextMatches([j.kind,j.state,uiLabel('job',j.kind,t),uiLabel('status',j.state,t)],query));
  const window=workspacePageWindow(filtered,page);
  return (
    <section className="panel lm-data-view lm-jobs-view">
      <h1>{t('Stare sistem și OCR', 'System & OCR status')}</h1>
      <OcrModeControl t={t} run={run} statusEnabled={statusEnabled}/>
      {metrics && (
        <details className="lm-operation-disclosure">
          <summary>{t('Procesarea documentelor', 'Document processing')}</summary>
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
        </details>
      )}
      {health && (
        <details className="lm-operation-disclosure"><summary>{t('Dependențe și servicii','Dependencies & services')}</summary><div className="form-grid">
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
        </div></details>
      )}
      {(jobs.failed || system.failed) && <p className="small muted" role="status">{t(
        'Unele stări nu au putut fi actualizate. Se va reîncerca automat.',
        'Some statuses could not be updated. Retrying automatically.')}</p>}
      {!jobs.data && !jobs.failed && <p role="status">{t('Se încarcă operațiunile…','Loading operations…')}</p>}
      {jobs.data && !rows.length && <p>{t('Nicio operațiune înregistrată.', 'No recorded operations.')}</p>}
      <h2>{t('Coadă și istoric operațiuni','Operations queue & history')}</h2>
      <div className="lm-operation-summary">
        <button type="button" className={'secondary '+(!state?'is-current':'')} onClick={()=>{State('');Page(0);}} aria-pressed={!state}>{t('Toate','All')} · {rows.length}</button>
        {states.map(s=><button type="button" className={'secondary '+(state===s?'is-current':'')} key={s} onClick={()=>{State(s);Page(0);}} aria-pressed={state===s}>{uiLabel('status',s,t)} · {rows.filter(j=>j.state===s).length}</button>)}
      </div>
      <WorkspaceSearch t={t} value={query} onChange={(v:string)=>{Query(v);Page(0);}} label={t('Caută tip sau stare','Search type or status')}/>
      {jobs.data&&rows.length>0&&window.total===0&&<p className="muted">{t('Nicio operațiune nu corespunde filtrelor.','No operations match the filters.')}</p>}
      {rows.some(j=>j.state==='Failed') && <Field validationKey="reason" name={t('Motiv pentru reîncercare', 'Retry reason')}>
        <input value={reason} onChange={(e) => Reason(e.target.value)} />
      </Field>}
      {window.rows.map((j) => (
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
              disabled={busy || !statusEnabled || jobs.failed}
              onClick={e=>{
                if(!validateFields(e.currentTarget.closest('section'),[{key:'reason',message:reason.trim().length<3?t('Motiv pentru reîncercare: introdu minimum 3 caractere.','Retry reason: enter at least 3 characters.'):''}]))return;
                run(async () => {
                  await api('/admin/jobs/' + j.id + '/retry', 'POST', { reason });
                  // Returning from the explicit mutation resumes live reads.
                });
              }}
            >
              {t('Reîncearcă', 'Retry')}
            </button>
          )}
        </div>
      ))}
      <WorkspacePager t={t} window={window} label={t('operațiuni','operations')} onPage={Page}/>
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
