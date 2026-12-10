import { useRef, useState } from 'react';
import { WorkspacePager } from './components/ui/WorkspaceListControls';
import { workspacePageWindow } from './workspaceCatalog.mjs';
import { Mail, ShieldCheck, Send } from 'lucide-react';
import { useStatusRead } from './useStatusRead';
import { api } from './api';
import { Field, validateFields } from './Fields';
import { displayDateTime } from './i18n.mjs';
type Any=Record<string,any>;

export default function EmailSettings({t,run,statusEnabled = true}: Any) {
  const [reason, Reason] = useState('');
  const [scope,Scope]=useState('all'),[page,Page]=useState(0);
  const command=useRef(false);
  const [busy, Busy] = useState(false);
  const [result, Result] = useState<'connected'|'failed'|'queued'|null>(null);
  const live = useStatusRead<Any>('admin-email',
    signal=>api('/admin/email','GET',undefined,{signal}),5000,statusEnabled&&!busy);
  const data = live.data;
  const action = (root:HTMLElement|null,test: 'test-connection'|'test-message') => {
    if(command.current||live.failed||!data?.configured||(test==='test-message'&&!data.testRecipient))return;
    if(!validateFields(root,[{key:'reason',message:reason.trim().length<3?t('Motiv test: introdu minimum 3 caractere.','Test reason: enter at least 3 characters.'):''}]))return;
    command.current=true;Busy(true); Result(null);
    run(async()=>{
      try {
        const response=await api('/admin/email/'+test,'POST',{reason:reason.trim()});
        Result(test==='test-message'?'queued':response.connected?'connected':'failed');
        // Resume status reads after the explicit, authorized action.
      } finally { command.current=false;Busy(false); }
    });
  };
  const labels:Record<string,[string,string]> = {
    Pending:['În așteptare','Pending'],Processing:['În procesare','Processing'],
    Completed:['Acceptat de serverul SMTP','Accepted by SMTP server'],Failed:['Livrare neconfirmată','Delivery unconfirmed'],Skipped:['Omise','Skipped']
  };
  const resultPage=workspacePageWindow(((data?.deliveries||[]) as Any[]).filter(row=>scope==='all'||row.state===scope),page);
  return <>
    <div className="page-heading"><div><h1>{t('E-mail și notificări','Email & notifications')}</h1>
      <p>{t('Verifică SMTP, trimite un mesaj de test și gestionează regulile de notificare.','Check SMTP, send a test message and manage notification rules.')}</p></div></div>
    <section className="panel lm-data-view" aria-label={t('Configurare SMTP','SMTP configuration')}>
      <div className="section-heading"><h2><Mail size={20} aria-hidden="true"/> {t('Configurare SMTP','SMTP configuration')}</h2></div>
      {live.failed && <p className="small muted" role="status">{t(
        'Starea e-mailului nu a putut fi actualizată. Se va reîncerca automat.',
        'Email status could not be updated. Retrying automatically.')}</p>}
      {!data && !live.failed && <p role="status">{t('Se încarcă setările…','Loading settings…')}</p>}
      {data && <>
        <p className={'issue '+(data.configured?'':'warning')} role="status">{data.configured
          ?t('Configurare prezentă — testează conexiunea pentru a confirma funcționarea.','Configuration present — test the connection to confirm it works.')
          :t('SMTP nu este configurat complet.','SMTP is not fully configured.')}</p>
        <dl className="form-grid">
          {[[t('Server SMTP','SMTP host'),data.host],[t('Port','Port'),String(data.port)],
            [t('Expeditor','Sender'),data.sender],[t('Securitate','Security'),data.security],
            [t('Autentificare','Authentication'),data.authentication?t('Activă','Enabled'):t('Fără autentificare','No authentication')],
            [t('Parolă SMTP','SMTP password'),data.passwordConfigured?t('Configurată · ascunsă','Configured · hidden'):t('Neconfigurată','Not configured')],
            [t('Adresa aplicației','Application URL'),data.baseUrl]].map(([label,value])=>
            <div className="smtp-setting-fact" key={label}><dt>{label}</dt><dd>{value||'—'}</dd></div>)}
        </dl>
        <p className="small muted"><ShieldCheck size={16} aria-hidden="true"/> {t(
          'Setările de conectare sunt gestionate securizat în configurația instalării (.env în Docker local): SMTP_HOST, SMTP_PORT, SMTP_FROM, SMTP_USERNAME, SMTP_PASSWORD și APPLICATION_BASE_URL. Parola nu este afișată în aplicație. După modificarea configurației, repornește serviciul.',
          'Connection settings are managed securely in the deployment configuration (.env for local Docker): SMTP_HOST, SMTP_PORT, SMTP_FROM, SMTP_USERNAME, SMTP_PASSWORD and APPLICATION_BASE_URL. The password is never displayed in the application. Restart the service after configuration changes.')}</p>
        <Field validationKey="reason" name={t('Motiv test','Test reason')}><input value={reason} onChange={e=>Reason(e.target.value)}/></Field>
        <p className="small muted">{t('Mesajul de test va fi trimis doar la adresa contului tău:','The test message will only be sent to your account address:')} <strong>{data.testRecipient||'—'}</strong></p>
        <div className="actions">
          <button type="button" className="secondary" disabled={busy||live.failed||!data.configured} onClick={e=>action(e.currentTarget.closest('section'),'test-connection')}>{t('Testează conexiunea','Test connection')}</button>
          <button type="button" className="primary" disabled={busy||live.failed||!data.configured||!data.testRecipient} onClick={e=>action(e.currentTarget.closest('section'),'test-message')}><Send size={16}/> {t('Trimite e-mail de test','Send test email')}</button>
        </div>
        {busy&&<p role="status">{t('Se execută verificarea…','Checking…')}</p>}
        {result&&<p role="status" className={result==='failed'?'issue warning':'small'}>{result==='connected'
          ?t('Conexiune STARTTLS reușită.','STARTTLS connection succeeded.')
          :result==='failed'?t('Conexiunea sau autentificarea nu a putut fi confirmată. Verifică setările instalării.','Connection or authentication could not be confirmed. Check deployment settings.')
          :t('Mesaj de test pus în coadă. Istoricul se actualizează automat; primirea mesajului se confirmă în căsuța de e-mail.','Test message queued. History updates automatically; confirm receipt in your mailbox.')}</p>}
      </>}
    </section>
    <section className="panel lm-data-view" aria-label={t('Istoric livrări e-mail','Email delivery history')}>
      <h2>{t('Istoric livrări e-mail','Email delivery history')}</h2>
      <p className="small muted">{t('Ultimele 50 de operațiuni. Acceptarea de către SMTP nu confirmă primirea în inbox.','Latest 50 operations. SMTP acceptance does not confirm inbox receipt.')}</p>
      <Field name={t('Stare livrare','Delivery state')}><select value={scope} onChange={event=>{Scope(event.target.value);Page(0);}}><option value="all">{t('Toate','All')}</option>{Object.entries(labels).map(([id,label])=><option key={id} value={id}>{t(...label)}</option>)}</select></Field>
      <div role="list" aria-label={t('Înregistrări de livrare','Delivery records')}>
        {resultPage.rows.map((row:Any)=><div role="listitem" className="simple-row" key={row.id}><span>{displayDateTime(row.completedAt||row.due,t)} · {row.attempts} {t('încercări','attempts')}</span><strong>{labels[row.state]?t(...labels[row.state]):row.state}</strong></div>)}
      </div>
      {data&&!live.failed&&resultPage.total===0&&<p>{t('Nu există operațiuni e-mail în această selecție.','No email operations in this selection.')}</p>}
      {data&&<WorkspacePager t={t} window={resultPage} label={t('livrări','deliveries')} onPage={Page}/>}
    </section>
  </>;
}
