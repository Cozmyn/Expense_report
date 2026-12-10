import { useEffect, useRef, useState } from 'react';
import { Banknote, ListChecks, ShieldCheck } from 'lucide-react';
import { api, localizeRequestError } from './api';
import { Field, validateFields } from './Fields';
import { displayDateTime } from './i18n.mjs';
import { formatMoney, sum } from './decimal.mjs';
import { financeCsvCell, paymentStateLabel, paymentNextStep } from './financeWorklist.mjs';

type T = (ro:string,en:string)=>string;
type Any = Record<string,any>;
const root='/finance/reimbursements';
const money=(n:unknown,t:T)=>formatMoney(n??'0',t('ro-RO','en-GB'))+' RON';
const masked=(v:string|null|undefined)=>v?'•••• '+v:'—';
const terminal=(s:string)=>s==='Paid'||s==='Cancelled'||s==='Released';
const pageSize=30;
function issueLabel(issue:string,t:T){
  const labels:Record<string,[string,string]>={
    own:['Decont propriu: necesită alt utilizator Finance.','Your own report needs another Finance user.'],
    inactive:['Angajat inactiv sau neeligibil.','Employee is inactive or ineligible.'],
    missing:['Lipsește contul bancar.','Bank account is missing.'],
    unverified:['Contul bancar trebuie verificat independent.','Bank account requires independent verification.'],
  };
  return labels[issue]?t(...labels[issue]):'';
}
function errorText(error:unknown,t:T){return localizeRequestError(error,t);}
function saveFile(bytes:Blob,filename:string){
  const url=URL.createObjectURL(bytes);
  const a=document.createElement('a');a.href=url;a.download=filename;
  document.body.append(a);a.click();a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function Pager({page,count,set,t}:{page:number,count:number,set:(p:number)=>void,t:T}){
  if(count<=pageSize)return null;
  return <div className="actions finance-pagination">
    <button className="secondary" type="button" disabled={page===0} onClick={()=>set(page-1)}>{t('Anterior','Previous')}</button>
    <span>{page*pageSize+1}–{Math.min(count,(page+1)*pageSize)} / {count}</span>
    <button className="secondary" type="button" disabled={(page+1)*pageSize>=count} onClick={()=>set(page+1)}>{t('Următor','Next')}</button>
  </div>;
}

export function ReimbursementWorkspace({t,open,onChanged}:{t:T,open:(id:string)=>void,onChanged:()=>Promise<unknown>}){
  const [data,Data]=useState<Any|null>(null);
  const [tab,Tab]=useState('prepare');
  const [q,Q]=useState('');
  const [page,Page]=useState(0);
  const [selected,Selected]=useState<string[]>([]);
  const [checked,Checked]=useState(false);
  const [reason,Reason]=useState('');
  const [busy,Busy]=useState(false);
  const [error,ErrorMessage]=useState<unknown>(null);
  const [feedback,Feedback]=useState<[string,string]|null>(null);
  const [history,History]=useState(false);
  const [editor,Editor]=useState<{account:Any,verify:boolean}|null>(null);
  const [iban,Iban]=useState('');
  const [beneficiary,Beneficiary]=useState('');
  const [accountReason,AccountReason]=useState('');
  const [action,Action]=useState<{path:string,title:[string,string],reference:boolean,check:boolean}|null>(null);
  const [ref,Reference]=useState('');
  const [actionReason,ActionReason]=useState('');
  const [external,External]=useState(false);
  const inFlight=useRef(false);
  const alive=useRef(true);
  const initialLoad=useRef(true);
  const clearPrivate=()=>{Iban('');Beneficiary('');AccountReason('');Editor(null);};
  const closeAction=()=>{Action(null);Reference('');ActionReason('');External(false);};
  const load=async(signal?:AbortSignal)=>{
    try{
      const response=await api(root+'/','GET',undefined,{signal});
      if(!signal?.aborted&&alive.current){
        Data(response);
        if(initialLoad.current){initialLoad.current=false;if(!response.candidates?.length&&response.lots?.some((l:Any)=>l.items.some((p:Any)=>!terminal(p.state))))Tab('lots');}
        return true;
      }
    }catch(e){if(!signal?.aborted&&alive.current){Data(null);ErrorMessage(e);}}
    return false;
  };
  useEffect(()=>{
    alive.current=true;
    const c=new AbortController();void load(c.signal);
    return()=>{alive.current=false;c.abort();};
  },[]);
  useEffect(()=>{
    const id=action?'payment-action-editor':editor?'bank-account-editor':null;
    if(!id)return;
    const frame=requestAnimationFrame(()=>{const form=document.getElementById(id);form?.scrollIntoView({block:'nearest'});form?.querySelector<HTMLInputElement>('input')?.focus({preventScroll:true});});
    return()=>cancelAnimationFrame(frame);
  },[action?.path,editor?.account.userId,editor?.verify]);
  const execute=async(work:()=>Promise<unknown>,message:[string,string],after?:()=>void)=>{
    if(inFlight.current)return;
    inFlight.current=true;Busy(true);ErrorMessage(null);Feedback(null);
    try{
      await work();
      if(!alive.current)return;
      after?.();
      Feedback(message);
      await load();
      await onChanged();
    }catch(e){if(alive.current)ErrorMessage(e);}
    finally{inFlight.current=false;if(alive.current)Busy(false);}
  };
  const changeTab=(next:string)=>{
    Tab(next);Q('');Page(0);Feedback(null);ErrorMessage(null);clearPrivate();closeAction();
    Selected([]);Checked(false);Reason('');
  };
  const candidates:Any[]=data?.candidates??[];
  const eligible=candidates.filter(r=>!r.issue);
  const selection=eligible.filter(r=>selected.includes(r.reportId));
  const accounts:Any[]=data?.accounts??[];
  const lots:Any[]=data?.lots??[];
  const isMatch=(...values:unknown[])=>values.map(v=>String(v??'')).join(' ').toLocaleLowerCase().includes(q.trim().toLocaleLowerCase());
  const candidateRows=candidates.filter(r=>isMatch(r.number,r.employee,r.lastFour));
  const accountRows=accounts.filter(a=>isMatch(a.employee,a.worker,a.lastFour));
  const lotRows=lots.filter(l=>(history?l.items.every((p:Any)=>terminal(p.state)):l.items.some((p:Any)=>!terminal(p.state)))&&isMatch(l.createdBy,...l.items.flatMap((p:Any)=>[p.reportNumber,p.employeeName,p.bankReference,p.importReference])));
  const rows=tab==='prepare'?candidateRows:tab==='accounts'?accountRows:lotRows;
  const currentPage=Math.min(page,Math.max(0,Math.ceil(rows.length/pageSize)-1));
  const shown=rows.slice(currentPage*pageSize,(currentPage+1)*pageSize);
  const beginAction=(path:string,title:[string,string],reference=false,check=false)=>{
    closeAction();Action({path,title,reference,check});
  };
  const download=async(id:string)=>{
    if(inFlight.current)return;
    inFlight.current=true;Busy(true);ErrorMessage(null);Feedback(null);
    try{
      const response=await fetch('/api'+root+'/lots/'+id+'/file',{credentials:'same-origin',cache:'no-store'});
      if(!response.ok||!(response.headers.get('content-type')||'').includes('text/plain'))
        throw new Error(t('Fișierul nu mai este disponibil. Actualizează lotul și verifică starea.','The file is no longer available. Refresh the lot and check its status.'));
      saveFile(await response.blob(),'MT100-'+id.replaceAll('-','').slice(0,16)+'.txt');
      Feedback(['Fișierul a fost descărcat. Verifică dacă lotul nu a fost deja importat înainte de încărcarea în ING.','File downloaded. Check that the lot has not already been imported before uploading to ING.']);
    }catch(e){ErrorMessage(e);}
    finally{inFlight.current=false;if(alive.current)Busy(false);}
  };
  const downloadList=()=>{
    const heading=[t('Decont','Report'),t('Angajat','Employee'),t('Rambursare RON','Reimbursement RON'),t('Ultimele caractere IBAN','Last IBAN characters'),t('Observație','Note')];
    const records=candidateRows.map(r=>[r.number,r.employee,r.amount,r.lastFour??'',issueLabel(r.issue,t)||t('Verifică plata anterioară','Check previous payment')]);
    const csv='\uFEFF'+[heading.map(v=>financeCsvCell(v)).join(';'),...records.map(row=>row.map((v,i)=>financeCsvCell(v,i===2)).join(';'))].join('\r\n');
    saveFile(new Blob([csv],{type:'text/csv;charset=utf-8'}),'reimbursements-review.csv');
  };
  const renderAction=(context:string)=>action&&<form id="payment-action-editor" className="finance-payment-editor" onSubmit={e=>{e.preventDefault();const current=action;
          if(!validateFields(e.currentTarget,[
            {key:'actionReason',message:actionReason.trim().length<3?t('Motiv / observație: introdu minimum 3 caractere.','Reason / note: enter at least 3 characters.'):''},
            {key:'reference',message:current.reference&&ref.trim().length<3?t('Referință reală din ING / extras: introdu minimum 3 caractere.','Actual ING / statement reference: enter at least 3 characters.'):''}
          ])||(current.check&&!external))return;
          void execute(()=>api(root+current.path,'POST',{reason:actionReason.trim(),reference:ref.trim()||null,checkedExternalStatus:external}),
            ['Starea a fost actualizată.','Status updated.'],closeAction);}}>
          <h4>{t(...action.title)} · {context}</h4>
          {action.reference&&<Field validationKey="reference" name={t('Referință reală din ING / extras','Actual ING / statement reference')}><input required minLength={3} maxLength={120} value={ref} disabled={busy} onChange={e=>Reference(e.target.value)}/></Field>}
          <Field validationKey="actionReason" name={t('Motiv / observație','Reason / note')}><input required minLength={3} value={actionReason} disabled={busy} onChange={e=>ActionReason(e.target.value)}/></Field>
          {action.check&&<label className="finance-payment-check"><input type="checkbox" checked={external} disabled={busy} onChange={e=>External(e.target.checked)}/>{action.path.endsWith('-retry')?t('Documentul bancar confirmă definitiv neexecutarea sau restituirea integrală. Am verificat că suma nu a fost plătită.','The bank document definitively confirms non-execution or a full return. I verified that the amount has not been paid.'):t('Am verificat independent lotul și, după caz, rezultatul real din ING. Nu voi iniția o plată duplicată.','I independently checked the lot and, where applicable, the actual ING outcome. I will not initiate a duplicate payment.')}</label>}
          <div className="actions"><button type="submit" className="primary" disabled={busy||(action.check&&!external)}>{t('Confirmă operațiunea','Confirm operation')}</button><button type="button" className="secondary" disabled={busy} onClick={closeAction}>{t('Renunță','Cancel')}</button></div>
        </form>;
  return <section className="finance-payment-workspace" aria-label={t('Rambursări angajați','Employee reimbursements')}>
    <div className="section-heading">
      <div><h3>{t('Rambursări către angajați','Employee reimbursements')}</h3>
        <p className="small muted">{t('Numai componenta personală a deconturilor postate în ERP. Verifică plățile anterioare înainte de pregătirea oricărui lot.','Only the personal portion of ERP-posted reports. Check previous payments before preparing any lot.')}</p>
      </div>
      <button type="button" className="secondary" disabled={busy} onClick={()=>{ErrorMessage(null);Feedback(null);Selected([]);Checked(false);void execute(async()=>{if(!await load())throw new Error(t('Lista nu a putut fi actualizată.','The list could not be refreshed.'));},['Lista a fost actualizată','List refreshed']);}}>{t('Actualizează rambursările','Refresh reimbursements')}</button>
    </div>
    {data&&!data.exportEnabled&&<p role="status" className="issue warning">{t('Exportul bancar este dezactivat până la validarea șablonului ING. Poți configura conturi și pregăti loturi.','Bank export is disabled until the ING template is verified. You can configure accounts and prepare lots.')}</p>}
    {!!error&&<p role="alert" className="issue blocking">{errorText(error,t)}</p>}
    {feedback&&<p role="status" className="success">{t(...feedback)}</p>}
    {busy&&<p role="status">{t('Operațiune în curs…','Operation in progress…')}</p>}
    {!data&&!error&&<p role="status">{t('Se încarcă rambursările…','Loading reimbursements…')}</p>}
    {data&&<>
      {!editor&&<nav className="finance-payment-tabs" aria-label={t('Etapele rambursărilor','Reimbursement stages')}>
        <button type="button" className="secondary" aria-pressed={tab==='prepare'} disabled={busy} onClick={()=>changeTab('prepare')}><Banknote size={18} aria-hidden="true"/>{t('De pregătit','To prepare')} ({candidates.length})</button>
        <button type="button" className="secondary" aria-pressed={tab==='lots'} disabled={busy} onClick={()=>changeTab('lots')}><ListChecks size={18} aria-hidden="true"/>{t('Loturi și confirmări','Lots & confirmations')} ({lots.filter(l=>l.items.some((p:Any)=>!terminal(p.state))).length})</button>
        <button type="button" className="secondary" aria-pressed={tab==='accounts'} disabled={busy} onClick={()=>changeTab('accounts')}><ShieldCheck size={18} aria-hidden="true"/>{t('Conturi bancare','Bank accounts')}</button>
      </nav>}
      {!editor&&<Field name={tab==='accounts'?t('Caută angajat','Search employee'):t('Caută decont, angajat sau referință','Search report, employee or reference')}>
        <input value={q} disabled={busy} onChange={e=>{Q(e.target.value);Page(0);}} />
      </Field>}
      {tab==='prepare'&&<>
        <div className="finance-payment-kpis">
          <span><strong>{candidateRows.length}</strong> {t('de verificat','to review')}</span>
          <span>{t('Total personal din listă','Personal total in list')}: <strong>{money(sum(candidateRows.map(r=>r.amount)),t)}</strong></span>
          <span>{t('Selectate','Selected')}: <strong>{selection.length} · {money(sum(selection.map(r=>r.amount)),t)}</strong></span>
        </div>
        <div className="actions">
          <button type="button" className="secondary" disabled={busy||!candidateRows.some(r=>!r.issue)} onClick={()=>{Selected([...new Set([...selected,...candidateRows.filter(r=>!r.issue).map(r=>r.reportId)])]);Checked(false);}}>{t('Selectează eligibilele filtrate','Select filtered eligible reports')}</button>
          <button type="button" className="secondary" disabled={busy||!selection.length} onClick={()=>{Selected([]);Checked(false);}}>{t('Deselectează toate','Clear selection')}</button>
          <button type="button" className="secondary" disabled={busy||!candidateRows.length} onClick={downloadList}>{t('Descarcă lista de verificare CSV','Download review list CSV')}</button>
        </div>
        <div className="finance-payment-list">
          {shown.map(r=><div className="finance-payment-row" key={r.reportId}>
            <label className="finance-payment-selection"><input type="checkbox" checked={selected.includes(r.reportId)} disabled={busy||!!r.issue}
              onChange={e=>{Selected(old=>e.target.checked?[...old,r.reportId]:old.filter(id=>id!==r.reportId));Checked(false);}} aria-label={t('Selectează decontul ','Select report ')+r.number}/>
              <div><strong>{r.number}</strong><small>{r.employee}</small><small>{t('Cont beneficiar','Beneficiary account')}: {masked(r.lastFour)}</small>
              {r.issue&&<small>{issueLabel(r.issue,t)}</small>}</div>
            </label>
            <div className="right"><strong>{money(r.amount,t)}</strong><div><button type="button" className="text-button" disabled={busy} onClick={()=>open(r.reportId)}>{t('Deschide decontul','Open report')}</button></div></div>
          </div>)}
        </div>
        {!shown.length&&<p className="muted">{t('Nu există deconturi în selecție.','No reports in this selection.')}</p>}
        {selection.length>0&&<div className="finance-payment-editor">
          <strong>{t('Pregătire lot','Prepare lot')} · {selection.length} · {money(sum(selection.map(r=>r.amount)),t)}</strong>
          <label className="finance-payment-check"><input type="checkbox" checked={checked} disabled={busy} onChange={e=>Checked(e.target.checked)}/>{t('Am verificat că deconturile selectate nu au fost plătite anterior, inclusiv în afara aplicației.','I checked that the selected reports have not already been paid, including outside this application.')}</label>
          <Field validationKey="reason" name={t('Motiv / observație','Reason / note')}><input value={reason} disabled={busy} onChange={e=>Reason(e.target.value)} minLength={3}/></Field>
          <button type="button" className="primary" disabled={busy||!checked}
            onClick={e=>{if(!checked||!validateFields(e.currentTarget.closest('.finance-payment-editor'),[{key:'reason',message:reason.trim().length<3?t('Motiv / observație: introdu minimum 3 caractere.','Reason / note: enter at least 3 characters.'):''}]))return;void execute(()=>api(root+'/prepare','POST',{reportIds:selection.map(r=>r.reportId),checkedPriorPayments:checked,reason:reason.trim()}),
              ['Lot pregătit. Așteaptă verificarea independentă.','Lot prepared. Awaiting independent verification.'],()=>{Selected([]);Checked(false);Reason('');Tab('lots');Q('');Page(0);History(false);});}}>{t('Pregătește lotul de rambursare','Prepare reimbursement lot')}</button>
        </div>}
      </>}
      {tab==='accounts'&&<>
        <p className="small muted">{t('Numai Finance poate configura conturile. Alt utilizator Finance trebuie să confirme IBAN-ul și titularul pe baza documentului bancar. În liste se afișează numai ultimele patru caractere.','Only Finance can configure accounts. Another Finance user must verify the IBAN and beneficiary against the bank document. Lists show only the last four characters.')}</p>
        {!editor&&<div className="finance-payment-list">{shown.map(a=><div className="finance-payment-row" key={a.userId}>
          <div><strong>{a.employee}</strong><small>{a.worker||'—'} · {masked(a.lastFour)}</small><small>{a.verified?t('Cont verificat','Verified account'):a.version?t('De verificat independent','Independent verification required'):t('Cont neconfigurat','Account not configured')}</small></div>
          <div className="actions">
            {a.canEdit&&<button type="button" className="secondary" disabled={busy} onClick={()=>{clearPrivate();Editor({account:a,verify:false});}}>{a.version?t('Schimbă contul','Change account'):t('Adaugă cont','Add account')}</button>}
            {a.canVerify&&<button type="button" className="secondary" disabled={busy} onClick={()=>{clearPrivate();Editor({account:a,verify:true});}}>{t('Verifică independent','Verify independently')}</button>}
          </div>
        </div>)}</div>}
        {!editor&&!shown.length&&<p className="muted">{t('Nu există angajați în selecție.','No employees in this selection.')}</p>}
        {editor&&<form id="bank-account-editor" className="finance-payment-editor" onSubmit={e=>{e.preventDefault();const current=editor;
          if(!validateFields(e.currentTarget,[
            {key:'beneficiary',message:!beneficiary.trim()?t('Titular cont: introdu numele titularului.','Account holder: enter the account holder name.'):''},
            {key:'iban',message:!iban.trim()?t('IBAN: introdu contul bancar.','IBAN: enter the bank account.'):''},
            {key:'accountReason',message:accountReason.trim().length<3?t('Motiv / document verificat: introdu minimum 3 caractere.','Reason / document checked: enter at least 3 characters.'):''}
          ]))return;
          void execute(()=>api(root+'/accounts/'+encodeURIComponent(current.account.userId)+(current.verify?'/verify':''),'POST',
            {...(current.verify?{version:current.account.version}:{}),iban,beneficiary,reason:accountReason.trim()}),
            current.verify?['Contul a fost verificat.','Account verified.']:['Cont salvat. Necesită verificare independentă.','Account saved. Independent verification required.'],clearPrivate);}}>
          <h4>{editor.verify?t('Confirmă datele bancare','Confirm bank details'):t('Configurează contul bancar','Configure bank account')} · {editor.account.employee}</h4>
          <p className="small muted">{editor.verify?t('Reintrodu datele din documentul original, nu dintr-un mesaj neverificat.','Re-enter details from the original document, not an unverified message.'):t('Salvarea unei modificări invalidează verificarea anterioară.','Saving a change invalidates previous verification.')}</p>
          <div className="form-grid"><Field validationKey="beneficiary" name={t('Titular cont','Account holder')}><input required autoComplete="off" disabled={busy} value={beneficiary} onChange={e=>Beneficiary(e.target.value)} maxLength={70}/></Field>
          <Field validationKey="iban" name="IBAN"><input required autoComplete="off" spellCheck={false} disabled={busy} value={iban} onChange={e=>Iban(e.target.value)} maxLength={40}/></Field>
          <Field validationKey="accountReason" name={t('Motiv / document verificat','Reason / document checked')}><input required minLength={3} disabled={busy} value={accountReason} onChange={e=>AccountReason(e.target.value)}/></Field></div>
          <div className="actions"><button type="submit" className="primary" disabled={busy}>{editor.verify?t('Confirmă verificarea','Confirm verification'):t('Salvează contul','Save account')}</button><button type="button" className="secondary" disabled={busy} onClick={clearPrivate}>{t('Anulează','Cancel')}</button></div>
        </form>}
      </>}
      {tab==='lots'&&<>
        <div className="actions"><button type="button" className="secondary" aria-pressed={!history} disabled={busy} onClick={()=>{History(false);Page(0);closeAction();}}>{t('În lucru','In progress')}</button><button type="button" className="secondary" aria-pressed={history} disabled={busy} onClick={()=>{History(true);Page(0);closeAction();}}>{t('Istoric finalizat','Completed history')}</button></div>
        {shown.map(lot=>{
          const states=[...new Set<string>(lot.items.map((p:Any)=>p.state))];
          return <details className="finance-payment-lot" key={lot.id}>
            <summary><strong>{displayDateTime(lot.createdAt,t)} · {money(lot.total,t)}</strong><span>{lot.count} {t('plăți','payments')} · {states.map(s=>paymentStateLabel(s,t)).join(' / ')}</span></summary>
            <div className="finance-payment-lot-body"><p className="small muted">{t('Pregătit de','Prepared by')}: {lot.createdBy||'—'}</p>
              <p>{states.map(s=>paymentNextStep(s,t)).join(' ')}</p>
              <div className="actions">
                {lot.canExport&&<button type="button" className="primary" disabled={busy||!data.exportEnabled} onClick={()=>beginAction('/lots/'+lot.id+'/export',['Aprobă lotul și generează TXT','Approve lot and generate TXT'],false,true)}>{t('Aprobă și generează TXT','Approve and generate TXT')}</button>}
                {lot.canCancel&&<button type="button" className="secondary" disabled={busy} onClick={()=>beginAction('/lots/'+lot.id+'/cancel',['Anulează lotul neexportat','Cancel unexported lot'])}>{t('Anulează lotul','Cancel lot')}</button>}
                {lot.canDownload&&<button type="button" className="secondary" disabled={busy} onClick={()=>void download(lot.id)}>{t('Descarcă fișier bancar TXT','Download bank TXT file')}</button>}
                {lot.canSubmit&&<button type="button" className="primary" disabled={busy} onClick={()=>beginAction('/lots/'+lot.id+'/submitted',['Confirmă importul în ING','Confirm import in ING'],true,true)}>{t('Confirmă importul ING','Confirm ING import')}</button>}
              </div>
              {states.includes('Prepared')&&!lot.canExport&&<p className="small muted">{t('Este necesar un alt utilizator Finance pentru aprobarea lotului.','A different Finance user must approve this lot.')}</p>}
              {lot.fileHash&&<details className="small"><summary>{t('Referință tehnică export','Export technical reference')}</summary><p>{t('Format ING MT100 – plăți interne RON','ING MT100 format – domestic RON payments')}</p><p style={{overflowWrap:'anywhere'}}>{lot.fileHash}</p></details>}
              <div className="finance-payment-list">{lot.items.map((p:Any)=><div className="finance-payment-row" key={p.id}>
                <div><strong>{p.reportNumber} · {money(p.amount,t)}</strong><small>{p.employeeName} · {masked(p.lastFour)}</small><span className="finance-payment-status" data-state={p.state}>{paymentStateLabel(p.state,t)}</span><small>{displayDateTime(p.updatedAt,t)}</small>
                  {p.importReference&&<small>{t('Referință import','Import reference')}: {p.importReference}</small>}
                  {p.bankReference&&<small>{t('Referință bancă','Bank reference')}: {p.bankReference}</small>}
                  {(p.state==='Rejected'||p.state==='RetryRequested')&&<small>{paymentNextStep(p.state,t)}</small>}</div>
                <div className="actions"><button type="button" className="text-button" disabled={busy} onClick={()=>open(p.reportId)}>{t('Deschide','Open')}</button>
                {p.canConfirm&&p.state!=='RetryRequested'&&<button type="button" className="primary" disabled={busy} onClick={()=>beginAction('/items/'+p.id+'/paid',['Confirmă plata efectivă','Confirm actual payment'],true,true)}>{t('Confirmă plata','Confirm payment')}</button>}
                {p.canReject&&<button type="button" className="secondary" disabled={busy} onClick={()=>beginAction('/items/'+p.id+'/rejected',['Înregistrează plata nefinalizată','Record unsuccessful payment'],true,true)}>{t('Plată nefinalizată','Payment unsuccessful')}</button>}
                {p.canRequestRetry&&<button type="button" className="secondary" disabled={busy} onClick={()=>beginAction('/items/'+p.id+'/request-retry',['Solicită o nouă rambursare','Request another reimbursement'],true,true)}>{t('Solicită reluarea','Request retry')}</button>}
                {p.canRelease&&<button type="button" className="primary" disabled={busy} onClick={()=>beginAction('/items/'+p.id+'/release-retry',['Aprobă independent reluarea','Independently approve retry'],true,true)}>{t('Aprobă reluarea','Approve retry')}</button>}
                {p.state==='RetryRequested'&&p.canWithdraw&&<details className="payment-secondary-actions"><summary>{t('Alte acțiuni','Other actions')}</summary>
                  {p.canConfirm&&<button type="button" className="secondary" disabled={busy} onClick={()=>beginAction('/items/'+p.id+'/paid',['Confirmă plata efectivă','Confirm actual payment'],true,true)}>{t('Confirmă plata','Confirm payment')}</button>}
                  <button type="button" className="text-button" disabled={busy} onClick={()=>beginAction('/items/'+p.id+'/withdraw-retry',['Retrage solicitarea','Withdraw request'])}>{t('Retrage solicitarea','Withdraw request')}</button>
                </details>}
                </div>
              </div>)}</div>
              {action&&(action.path.startsWith('/lots/'+lot.id+'/')||lot.items.some((p:Any)=>action.path.startsWith('/items/'+p.id+'/')))&&renderAction(lot.items.find((p:Any)=>action.path.startsWith('/items/'+p.id+'/'))?.reportNumber||displayDateTime(lot.createdAt,t))}
            </div>
          </details>;
        })}
        {!shown.length&&<p className="muted">{t('Nu există loturi în această selecție.','No lots in this selection.')}</p>}

      </>}
      {!editor&&<Pager page={currentPage} count={rows.length} set={Page} t={t}/>} 
    </>}
  </section>;
}
