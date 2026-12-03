import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight, CheckCircle2, Download, FileText, Globe, Printer } from 'lucide-react';
import { api } from './api';

type Language = 'ro' | 'en';
type Translate = (ro: string, en: string) => string;
type Bilingual = { ro: string; en: string };
type LegalDocument = { id: string; title: Bilingual; sections: { title: Bilingual; body: Bilingual }[] };
type Profile = {
  providerEmail: string; providerPhone: string; providerPrivacyContact: string; providerRetention: Bilingual;
  clientName: string; clientAddress: string; clientPrivacyContact: string; clientDpoContact: string;
  hostingMode: string; hostingLocation: string; tavroRole: string;
  clientPurposesAndBases: Bilingual; clientRecipients: Bilingual; clientRetention: Bilingual; clientTransfers: Bilingual;
};
type Publication = {
  version: string; revisionDate: string; published: boolean; digest: string;
  provider: {name: string; cui: string; tradeRegister: string; address: string; country: string; copyright: string};
  profile: Profile; documents: LegalDocument[]; sources: {id:string;label:string;url:string}[];
};
type Acknowledgment = { version: string; digest: string; acknowledgedAt: string | null };
const links = [
  ['terms','Termeni și condiții','Terms of use'],
  ['privacy','Confidențialitate','Privacy'],
  ['cookies','Cookie-uri','Cookies'],
  ['license','Licență software','Software license'],
  ['exit','Date și portabilitate','Data and portability'],
  ['security','Securitate și OCR','Security and OCR'],
  ['third-party','Componente terțe','Third-party components'],
  ['legislation','Legislație','Legislation'],
] as const;
export const isLegalPath = (path: string) => /^\/legal(?:\/(?:terms|privacy|cookies|license|exit|security|third-party|legislation))?\/?$/.test(path);

export function LegalFooter({t,newTab=true}: {t:Translate;newTab?:boolean}) {
  // Open legal material separately to preserve a user's unsaved receipt/editor state.
  return <footer className="legal-footer" aria-label={t('Informații juridice','Legal information')}>
    <p>© 2026 TAVRO LABS S.R.L. · {t('Drepturi rezervate asupra componentelor proprii.','Rights reserved in proprietary components.')}</p>
    <nav aria-label={t('Documente juridice','Legal documents')}>
      <a href="/legal" target={newTab?'_blank':undefined} rel={newTab?'noopener noreferrer':undefined}>{t('Informații juridice','Legal information')}</a>
      <a href="/legal/terms" target={newTab?'_blank':undefined} rel={newTab?'noopener noreferrer':undefined}>{t('Termeni și condiții','Terms of use')}</a>
      <a href="/legal/privacy" target={newTab?'_blank':undefined} rel={newTab?'noopener noreferrer':undefined}>{t('Confidențialitate','Privacy')}</a>
      <a href="/legal/cookies" target={newTab?'_blank':undefined} rel={newTab?'noopener noreferrer':undefined}>{t('Cookie-uri','Cookies')}</a>
      <a href="/legal/license" target={newTab?'_blank':undefined} rel={newTab?'noopener noreferrer':undefined}>{t('Licență software','Software license')}</a>
      <a href="/legal/legislation" target={newTab?'_blank':undefined} rel={newTab?'noopener noreferrer':undefined}>{t('Legislație','Legislation')}</a>
    </nav>
  </footer>;
}
const readLang = (): Language => {
  try { return localStorage.getItem('decont.language') === 'en' ? 'en' : 'ro'; } catch { return 'ro'; }
};
export function LegalCenterPage() {
  const [lang, Lang] = useState<Language>(readLang);
  const t: Translate = (ro,en) => lang==='ro'?ro:en;
  const [bundle, Bundle] = useState<Publication|null>(null);
  const [ack, Ack] = useState<Acknowledgment|null>(null);
  const [checked, Checked] = useState(false);
  const [busy, Busy] = useState(false);
  const [loadError, LoadError] = useState(false);
  const [ackError, AckError] = useState('');
  const [reload, Reload] = useState(0);
  const selected = window.location.pathname.replace(/\/$/,'').split('/')[2] || '';
  useEffect(()=>{
    const controller = new AbortController();
    Bundle(null); Ack(null); Checked(false); LoadError(false); AckError('');
    async function load() {
      try {
        const response = await fetch('/api/legal/public',{credentials:'same-origin',cache:'no-store',signal:controller.signal});
        if(!response.ok) throw new Error('Legal publication unavailable');
        const result = await response.json() as Publication;
        if(!controller.signal.aborted) Bundle(result);
        // Anonymous visitors must be able to read/download legal documents without a login.
        // A failed session lookup must not trigger the main application's session-expiry flow.
        if(result.published) {
          const status = await fetch('/api/legal/acknowledgment',{credentials:'same-origin',cache:'no-store',signal:controller.signal});
          if(status.ok && !controller.signal.aborted) {
            const value = await status.json() as Acknowledgment;
            if(value.digest === result.digest) Ack(value);
          }
        }
      } catch {
        if(!controller.signal.aborted) LoadError(true);
      }
    }
    void load();
    return ()=>controller.abort();
  },[reload]);
  useEffect(()=>{
    document.documentElement.lang=lang;
    document.title=(bundle?.documents.find(d=>d.id===selected)?.title[lang] || t('Informații juridice','Legal information'))+' | Decont · TAVRO LABS';
  },[lang,bundle,selected]);
  const changeLang=()=>{
    const next=lang==='ro'?'en':'ro';
    try{localStorage.setItem('decont.language',next);}catch{}
    Lang(next);
  };
  const submit=async()=>{
    if(!bundle?.published||!ack||!checked||busy||ack.acknowledgedAt) return;
    Busy(true);AckError('');
    try {
      const result=await api<Acknowledgment>('/legal/acknowledgment','POST',{version:bundle.version,digest:bundle.digest,confirmed:true});
      if(result.digest!==bundle.digest || !result.acknowledgedAt) throw new Error(t('Confirmarea nu a fost verificată.','Acknowledgment could not be verified.'));
      Ack(result);Checked(false);
    } catch(e) { AckError(e instanceof Error?e.message:t('Confirmarea a eșuat.','Acknowledgment failed.')); }
    finally{Busy(false);}
  };
  const unknown=t('Neconfigurat — contactați administratorul înainte de utilizarea comercială.','Not configured — contact the administrator before commercial use.');
  const value=(s?:string)=>s||unknown;
  const email=(s:string)=>/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s)?<a href={'mailto:'+s}>{s}</a>:value(s);
  const mode=(p:Profile)=>(({'client-managed':t('Infrastructură administrată de client','Customer-managed infrastructure'),'tavro-managed':t('Infrastructură administrată de TAVRO','TAVRO-managed infrastructure'),'third-party-managed':t('Infrastructură administrată de terț','Third-party managed infrastructure')} as Record<string,string>)[p.hostingMode]||value(p.hostingMode));
  const role=(p:Profile)=>(({'licensor-only':t('Licențiator fără acces la deconturi','Licensor without access to expense data'),'processor':t('Persoană împuternicită, conform acordului aplicabil','Processor under the applicable agreement')} as Record<string,string>)[p.tavroRole]||value(p.tavroRole));
  const selectedDocument=bundle?.documents.find(d=>d.id===selected);
  return <div className="legal-shell">
    <a className="legal-skip" href="#legal-main">{t('Sari la conținut','Skip to content')}</a>
    <header className="legal-topbar">
      <a className="legal-brand" href="/"><span className="brand-symbol">d.</span><span><strong>decont</strong><small>TAVRO LABS S.R.L.</small></span></a>
      <div className="legal-actions">
        <button type="button" className="secondary" onClick={changeLang}><Globe size={17}/>{lang==='ro'?'English':'Română'}</button>
        <a className="secondary legal-back" href="/"><ArrowLeft size={17}/>{t('Înapoi la aplicație','Back to application')}</a>
      </div>
    </header>
    <div className="legal-layout">
      <nav className="panel legal-navigation" aria-label={t('Navigare juridică','Legal navigation')}>
        <a href="/legal" aria-current={!selected?'page':undefined}>{t('Centrul juridic','Legal center')}</a>
        {links.map(([id,ro,en])=><a key={id} href={'/legal/'+id} aria-current={selected===id?'page':undefined}>{t(ro,en)}</a>)}
      </nav>
      <main id="legal-main" className="legal-main" tabIndex={-1}>
        <div className="legal-heading">
          <span className="eyebrow">{t('JURIDIC ȘI CONFORMITATE','LEGAL AND COMPLIANCE')}</span>
          <h1>{selectedDocument?.title[lang] || t('Centrul juridic Decont','Decont legal center')}</h1>
          <p>{t('Software profesional licențiat. Informații despre furnizor, drepturi, utilizare și protecția datelor.','Licensed professional software. Information on the provider, rights, use and data protection.')}</p>
        </div>
        {loadError && <p className="panel error" role="alert">{t('Documentele nu au putut fi încărcate.','Legal documents could not be loaded.')} <button type="button" className="secondary" onClick={()=>Reload(n=>n+1)}>{t('Reîncearcă','Retry')}</button></p>}
        {!bundle&&!loadError&&<p role="status">{t('Se încarcă documentele juridice…','Loading legal documents…')}</p>}
        {bundle&&<>
          <section className={'panel legal-version'+(bundle.published?'':' legal-draft')} aria-label={t('Versiune juridică','Legal version')}>
            <div><strong>{bundle.published?t('Informare aprobată pentru această instalare','Notice approved for this installation'):t('Documentație în curs de aprobare','Documentation pending approval')}</strong>
              <p>{t('Versiune','Version')} {bundle.version} · {bundle.revisionDate}</p>
              {!bundle.published&&<p>{t('Conținut propus; datele și avizul pentru instalarea clientului trebuie finalizate înainte de utilizarea comercială.','Proposed content; installation details and approval must be completed before commercial use.')}</p>}</div>
            <div className="legal-actions">
              <a className="secondary" href="/api/legal/public/download" download><Download size={17}/>{t('Descarcă documentele (JSON)','Download documents (JSON)')}</a>
              <button type="button" className="secondary" onClick={()=>window.print()}><Printer size={17}/>{t('Tipărește / PDF','Print / PDF')}</button>
            </div>
            <details><summary>{t('Amprenta versiunii (SHA-256)','Version fingerprint (SHA-256)')}</summary><code>{bundle.digest}</code></details>
          </section>
          {(!selected||selected==='terms'||selected==='privacy'||selected==='license')&&<section className="panel legal-document" aria-labelledby="legal-provider">
            <h2 id="legal-provider">{t('Identificarea furnizorului','Provider identification')}</h2>
            <dl className="legal-facts">
              <div><dt>{t('Denumire','Company')}</dt><dd>{bundle.provider.name}</dd></div>
              <div><dt>{t('Cod fiscal','Tax ID')}</dt><dd>{bundle.provider.cui}</dd></div>
              <div><dt>{t('Registrul Comerțului','Trade register')}</dt><dd>{bundle.provider.tradeRegister}</dd></div>
              <div><dt>{t('Sediu social','Registered office')}</dt><dd>{bundle.provider.address}, {bundle.provider.country}</dd></div>
              <div><dt>{t('E-mail comercial / suport','Business / support email')}</dt><dd>{email(bundle.profile.providerEmail)}</dd></div>
              <div><dt>{t('Telefon','Phone')}</dt><dd>{value(bundle.profile.providerPhone)}</dd></div>
              <div><dt>{t('Contact pentru protecția datelor','Data protection contact')}</dt><dd>{email(bundle.profile.providerPrivacyContact)}</dd></div>
            </dl>
          </section>}
          {!selected&&<section className="panel legal-document">
            <h2>{t('Documente disponibile','Available documents')}</h2>
            <div className="legal-document-list">{bundle.documents.map(d=><a key={d.id} href={'/legal/'+d.id}><FileText size={22} aria-hidden="true"/><strong>{d.title[lang]}</strong><ArrowUpRight size={17}/></a>)}</div>
            <p>{t('Accesul la documente este gratuit și nu necesită autentificare. Descărcarea nu încheie contractul B2B.','Documents are freely accessible without authentication. Downloading them does not execute the B2B agreement.')}</p>
          </section>}
          {selectedDocument&&<article className="panel legal-document" aria-label={selectedDocument.title[lang]}>
            {selectedDocument.sections.map((section,i)=><section key={i}><h2>{section.title[lang]}</h2><p>{section.body[lang]}</p></section>)}
          </article>}
          {selected==='privacy'&&<section className="panel legal-document" aria-labelledby="client-profile-heading">
            <h2 id="client-profile-heading">{t('Informare specifică instalării clientului','Customer-specific installation notice')}</h2>
            <dl className="legal-facts legal-privacy-facts">
              <div><dt>{t('Operatorul clientului','Customer controller')}</dt><dd>{value(bundle.profile.clientName)}</dd></div>
              <div><dt>{t('Adresă operator','Controller address')}</dt><dd>{value(bundle.profile.clientAddress)}</dd></div>
              <div><dt>{t('Contact drepturi GDPR','GDPR rights contact')}</dt><dd>{email(bundle.profile.clientPrivacyContact)}</dd></div>
              <div><dt>{t('DPO, dacă este cazul','DPO, if applicable')}</dt><dd>{value(bundle.profile.clientDpoContact)}</dd></div>
              <div><dt>{t('Mod de găzduire','Hosting model')}</dt><dd>{mode(bundle.profile)}</dd></div>
              <div><dt>{t('Locație / regiuni de găzduire','Hosting location / regions')}</dt><dd>{value(bundle.profile.hostingLocation)}</dd></div>
              <div><dt>{t('Rolul TAVRO pentru deconturi','TAVRO role for expense data')}</dt><dd>{role(bundle.profile)}</dd></div>
              <div><dt>{t('Scopuri, temeiuri și interese legitime','Purposes, lawful bases and legitimate interests')}</dt><dd>{value(bundle.profile.clientPurposesAndBases[lang])}</dd></div>
              <div><dt>{t('Destinatari și împuterniciți','Recipients and processors')}</dt><dd>{value(bundle.profile.clientRecipients[lang])}</dd></div>
              <div><dt>{t('Termene de retenție ale clientului','Customer retention periods')}</dt><dd>{value(bundle.profile.clientRetention[lang])}</dd></div>
              <div><dt>{t('Transferuri internaționale și garanții','International transfers and safeguards')}</dt><dd>{value(bundle.profile.clientTransfers[lang])}</dd></div>
              <div><dt>{t('Retenția datelor comerciale TAVRO','TAVRO business-data retention')}</dt><dd>{value(bundle.profile.providerRetention[lang])}</dd></div>
            </dl>
            <p><a href="https://www.dataprotection.ro/" target="_blank" rel="noopener noreferrer">ANSPDCP</a> · {t('Autoritatea de supraveghere în România','Romanian supervisory authority')}</p>
          </section>}
           {selected==='third-party'&&<section className="panel legal-document">
            <h2>{t('Notificări ale componentelor frontend','Frontend component notices')}</h2>
            <p>{t('Inventarul și textele găsite în pachetele instalate sunt generate la build. Acoperă frontend-ul, nu toate imaginile server, OCR și modelele.','Inventory and texts found in installed packages are generated at build time. They cover the frontend, not all server/OCR images and models.')}</p>
            <p><a href="/legal-assets/frontend-notices.txt" download>{t('Descarcă notificările frontend','Download frontend notices')}</a> · <a href="/legal-assets/frontend-inventory.json" download>{t('Inventar frontend (JSON)','Frontend inventory (JSON)')}</a></p>
          </section>}
          {(selected==='legislation'||selected==='third-party')&&<section className="panel legal-document">
            <h2>{t('Surse și referințe','Sources and references')}</h2>
            <ul className="legal-source-list">{bundle.sources.filter(s=>selected==='legislation'||s.id==='apex').map(s=><li key={s.id}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.label}<ArrowUpRight size={15}/></a></li>)}</ul>
          </section>}
          {bundle.published&&!selected&&<section className="panel legal-document legal-acknowledgment" aria-labelledby="legal-ack-heading">
            <h2 id="legal-ack-heading">{t('Confirmare de luare la cunoștință','Acknowledgment of notice')}</h2>
            <p>{t('Această confirmare nu reprezintă semnarea contractului de către client și nu este consimțământ GDPR. Poți consulta documentele fără să confirmi.','This acknowledgment is not execution of the customer agreement or GDPR consent. You may consult the documents without acknowledging.')}</p>
            {ack?.acknowledgedAt?<p className="legal-ack-ok" role="status"><CheckCircle2 size={20}/>{t('Confirmare înregistrată','Acknowledgment recorded')} · {new Date(ack.acknowledgedAt).toLocaleString(lang==='ro'?'ro-RO':'en-GB')}</p>
            :ack?<><label className="legal-ack-check"><input type="checkbox" checked={checked} disabled={busy} onChange={e=>Checked(e.target.checked)}/>{t('Confirm că am consultat documentele versiunii afișate.','I confirm that I have consulted the displayed version of the documents.')}</label>
              <button type="button" className="primary" disabled={!checked||busy} onClick={()=>void submit()}>{busy?t('Se înregistrează…','Recording…'):t('Am luat la cunoștință','Acknowledge notice')}</button></>
            :<p>{t('Autentifică-te în aplicație pentru a înregistra confirmarea, dacă dorești.','Sign in to the application to record your acknowledgment if you wish.')}</p>}
            {ackError&&<p className="error" role="alert">{ackError} <button type="button" className="secondary" onClick={()=>Reload(n=>n+1)}>{t('Reîncarcă','Reload')}</button></p>}
          </section>}
          <p className="legal-copyright">{bundle.provider.copyright} · {t('Drepturile terților și drepturile imperative sunt respectate.','Third-party and mandatory rights are unaffected.')}</p>
        </>}
      </main>
    </div>
    <div className="legal-bottom"><LegalFooter t={t} newTab={false}/></div>
  </div>;
}
