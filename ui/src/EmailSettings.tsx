import { useEffect, useState } from 'react';
import { Mail, RefreshCw, ShieldCheck, Send } from 'lucide-react';
import { api } from './api';
import { Field } from './Fields';
import { displayDateTime } from './i18n.mjs';
type Any=Record<string,any>;

export default function EmailSettings({t,run}: Any) {
  const [data, Data] = useState<Any|null>(null);
  const [reason, Reason] = useState('');
  const [busy, Busy] = useState(false);
  const [result, Result] = useState<'connected'|'failed'|'queued'|null>(null);
  const load = async () => Data(await api('/admin/email'));
  useEffect(()=>{run(load);},[]);
  const action = (test: 'test-connection'|'test-message') => {
    Busy(true); Result(null);
    run(async()=>{
      try {
        const response=await api('/admin/email/'+test,'POST',{reason:reason.trim()});
        Result(test==='test-message'?'queued':response.connected?'connected':'failed');
        await load();
      } finally { Busy(false); }
    });
  };
  const labels:Record<string,[string,string]> = {
    Pending:['În așteptare','Pending'],Processing:['În procesare','Processing'],
    Completed:['Acceptat de serverul SMTP','Accepted by SMTP server'],Failed:['Livrare neconfirmată','Delivery unconfirmed'],Skipped:['Omise','Skipped']
  };
  return <>
    <div className="page-heading"><div><h1>{t('E-mail și notificări','Email & notifications')}</h1>
      <p>{t('Verifică SMTP, trimite un mesaj de test și gestionează regulile de notificare.','Check SMTP, send a test message and manage notification rules.')}</p></div></div>
    <section className="panel lm-data-view" aria-label={t('Configurare SMTP','SMTP configuration')}>
      <div className="section-heading"><h2><Mail size={20} aria-hidden="true"/> {t('Configurare SMTP','SMTP configuration')}</h2>
        <button type="button" className="secondary" disabled={busy} onClick={()=>run(load)}><RefreshCw size={16}/> {t('Actualizează','Refresh')}</button></div>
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
        <Field name={t('Motiv test','Test reason')}><input value={reason} onChange={e=>Reason(e.target.value)}/></Field>
        <p className="small muted">{t('Mesajul de test va fi trimis doar la adresa contului tău:','The test message will only be sent to your account address:')} <strong>{data.testRecipient||'—'}</strong></p>
        <div className="actions">
          <button type="button" className="secondary" disabled={busy||!data.configured||reason.trim().length<3} onClick={()=>action('test-connection')}>{t('Testează conexiunea','Test connection')}</button>
          <button type="button" className="primary" disabled={busy||!data.configured||!data.testRecipient||reason.trim().length<3} onClick={()=>action('test-message')}><Send size={16}/> {t('Trimite e-mail de test','Send test email')}</button>
        </div>
        {busy&&<p role="status">{t('Se execută verificarea…','Checking…')}</p>}
        {result&&<p role="status" className={result==='failed'?'issue warning':'small'}>{result==='connected'
          ?t('Conexiune STARTTLS reușită.','STARTTLS connection succeeded.')
          :result==='failed'?t('Conexiunea sau autentificarea nu a putut fi confirmată. Verifică setările instalării.','Connection or authentication could not be confirmed. Check deployment settings.')
          :t('Mesaj de test pus în coadă. Actualizează istoricul pentru a verifica rezultatul; primirea mesajului se confirmă în căsuța de e-mail.','Test message queued. Refresh history to check the outcome; confirm receipt in your mailbox.')}</p>}
      </>}
    </section>
    <section className="panel lm-data-view" aria-label={t('Istoric livrări e-mail','Email delivery history')}>
      <h2>{t('Istoric livrări e-mail','Email delivery history')}</h2>
      <p className="small muted">{t('Ultimele 50 de operațiuni. Acceptarea de către SMTP nu confirmă primirea în inbox.','Latest 50 operations. SMTP acceptance does not confirm inbox receipt.')}</p>
      {data?.deliveries?.map((row:Any)=><div className="simple-row" key={row.id}><span>{displayDateTime(row.completedAt||row.due,t)} · {row.attempts} {t('încercări','attempts')}</span><strong>{labels[row.state]?t(...labels[row.state]):row.state}</strong></div>)}
      {data?.deliveries?.length===0&&<p>{t('Nu există încă operațiuni e-mail.','No email operations yet.')}</p>}
    </section>
  </>;
}
