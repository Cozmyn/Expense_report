import { useEffect, useRef, useState } from 'react';
import { ScanLine, ShieldCheck, RefreshCw, FileCheck2, CheckCircle2 } from 'lucide-react';
import { api, localizeRequestError } from './api';
import { Field, validateFields } from './Fields';
import { Input } from './components/ui/input';
import { WorkspaceSearch, WorkspacePager } from './components/ui/WorkspaceListControls';
import { workspacePageWindow, workspaceTextMatches } from './workspaceCatalog.mjs';
type Any=Record<string,any>;
const supplierKey=(value:string)=>value.trim().replace(/^RO\s*/i,'').replace(/\s/g,'');

/** Original, separately verified sources only. A source selection belongs to
 * the normalized VAT ID of the successful lookup, never merely to the input. */
export default function SupplierTemplates({t,run}:Any){
  const [cui,C]=useState(''),[layoutId,Layout]=useState(''),[name,Name]=useState(''),[reason,Reason]=useState('');
  const [versions,Versions]=useState<Any[]|null>(null),[samples,Samples]=useState<Any[]>([]),[loadedKey,LoadedKey]=useState('');
  const [selected,Selected]=useState<string[]>([]),[query,Query]=useState(''),[page,Page]=useState(0),[scope,Scope]=useState('all');
  const [sampleQuery,SampleQuery]=useState(''),[samplePage,SamplePage]=useState(0);
  const [loadingVersions,LoadingVersions]=useState(false),[looking,Looking]=useState(false),[saving,Saving]=useState(false);
  const [versionsFailed,VersionsFailed]=useState(false),[error,ErrorMessage]=useState(''),[feedback,Feedback]=useState('');
  const [target,Target]=useState<Any|null>(null),[toggleReason,ToggleReason]=useState('');
  const readController=useRef<AbortController|null>(null),lookupController=useRef<AbortController|null>(null),command=useRef(false);
  const active=useRef(true);
  const key=supplierKey(cui);
  const busy=loadingVersions||looking||saving;
  const refresh=async()=>{
    readController.current?.abort();
    const c=new AbortController();readController.current=c;
    LoadingVersions(true);VersionsFailed(false);
    try{
      const data=await api<Any[]>('/finance/supplier-ocr-templates','GET',undefined,{signal:c.signal});
      if(!Array.isArray(data))throw Error(t('Răspuns invalid pentru șabloane.','Invalid layouts response.'));
      if(!c.signal.aborted)Versions(data);
    }catch(error){if(!c.signal.aborted){VersionsFailed(true);ErrorMessage(localizeRequestError(error,t));}}
    finally{if(readController.current===c){readController.current=null;LoadingVersions(false);}}
  };
  useEffect(()=>{active.current=true;void refresh();return()=>{active.current=false;readController.current?.abort();lookupController.current?.abort();};},[]);
  const resetSources=()=>{
    lookupController.current?.abort();LoadedKey('');Samples([]);Selected([]);SampleQuery('');SamplePage(0);
  };
  const lookup=async(root:HTMLElement|null)=>{
    if(busy||target)return;
    if(!validateFields(root,[{key:'cui',message:!/^\d+$/.test(key)?t('CUI furnizor: introdu un cod fiscal numeric valid.','Supplier VAT ID: enter a valid numeric tax ID.'):''}]))return;
    resetSources();ErrorMessage('');Feedback('');
    const c=new AbortController();lookupController.current=c;
    Looking(true);
    try{
      const data=await api<Any[]>('/finance/supplier-ocr-templates/examples?cui='+encodeURIComponent(key),'GET',undefined,{signal:c.signal});
      if(!Array.isArray(data))throw Error(t('Răspuns invalid pentru documente.','Invalid documents response.'));
      if(!c.signal.aborted){Samples(data);LoadedKey(key);}
    }catch(error){if(!c.signal.aborted)ErrorMessage(localizeRequestError(error,t));}
    finally{if(lookupController.current===c){lookupController.current=null;Looking(false);}}
  };
  const selectedIds=selected.filter(id=>samples.some(sample=>sample.bundle===id));
  const canCreate=!!key&&loadedKey===key&&/^[A-Za-z0-9_-]{2,40}$/.test(layoutId.trim())&&!!name.trim()&&name.trim().length<=100&&selectedIds.length>=2&&reason.trim().length>=3&&!busy&&!versionsFailed&&versions!==null&&!target;
  const execute=async(work:()=>Promise<unknown>,onSuccess:()=>void,message:string)=>{
    if(command.current||busy||versionsFailed||versions===null)return;
    command.current=true;Saving(true);Feedback('');ErrorMessage('');
    try{
      const committed=await run(async()=>{await work();return true;});
      if(committed&&active.current){onSuccess();Feedback(message);await refresh();}
    }finally{command.current=false;if(active.current)Saving(false);}
  };
  const create=(root:HTMLElement|null)=>{
    if(!validateFields(root,[
      {key:'evidence',message:selectedIds.length<2?t('Documente verificate: selectează cel puțin două documente distincte.','Verified documents: select at least two distinct documents.'):''},
      {key:'layout',message:!/^[A-Za-z0-9_-]{2,40}$/.test(layoutId.trim())?t('Cod șablon/filială: între 2 și 40 de caractere, litere, cifre, cratimă sau underscore.','Layout/branch ID: 2 to 40 letters, digits, hyphens or underscores.'):''},
      {key:'name',message:!name.trim()||name.trim().length>100?t('Denumire șablon: introdu o denumire de maximum 100 de caractere.','Layout name: enter a name of at most 100 characters.'):''},
      {key:'reason',message:reason.trim().length<3?t('Motiv audit: introdu minimum 3 caractere.','Audit reason: enter at least 3 characters.'):''}
    ])||!canCreate)return;
    void execute(()=>api('/finance/supplier-ocr-templates','POST',{
      cui:key,layoutId:layoutId.trim(),name:name.trim(),verifiedGroups:selectedIds,reason:reason.trim(),
    }),()=>{Selected([]);Reason('');Layout('');Name('');},t('Versiunea șablonului a fost creată.','Layout revision created.'));
  };
  const toggle=(root:HTMLElement|null)=>{
    if(!target||!validateFields(root,[{key:'toggleReason',message:toggleReason.trim().length<3?t('Motiv modificare stare: introdu minimum 3 caractere.','Status change reason: enter at least 3 characters.'):''}]))return;
    const item=target;
    void execute(()=>api('/finance/supplier-ocr-templates/'+encodeURIComponent(item.cui)+'/'+encodeURIComponent(item.layoutId)+'/toggle?enabled='+String(!item.enabled),'POST',{reason:toggleReason.trim()}),
      ()=>{Target(null);ToggleReason('');},t('Starea șablonului a fost modificată.','Layout status updated.'));
  };
  const list=versions||[];
  const result=workspacePageWindow(list.filter(item=>(scope==='all'||(scope==='enabled'?item.enabled:!item.enabled))&&workspaceTextMatches([item.cui,item.name,item.layoutId,item.revision],query)),page);
  const sourceResult=workspacePageWindow(samples.filter(item=>workspaceTextMatches([item.bundle,...(Array.isArray(item.fields)?item.fields:[])],sampleQuery)),samplePage,20);
  return <section data-ui-workflow="supplier-templates" className="panel supplier-template-manager lm-final-flow">
    <div className="section-heading lm-final-section-heading"><div><h2><ScanLine size={22} aria-hidden="true"/>{t('Șabloane OCR versionate ale furnizorilor','Versioned supplier OCR layouts')}</h2>
      <p className="muted">{t('Un layout poate avea versiuni distincte pentru filiale, facturi sau case de marcat. Dezactivarea păstrează istoricul.','A layout can have separate revisions for branches, invoices or cash registers. Disabling preserves history.')}</p></div></div>
    {error&&<p role="alert" className="issue warning">{error}</p>}
    {feedback&&<p role="status" className="success"><CheckCircle2 size={18} aria-hidden="true"/>{feedback}</p>}
    {versionsFailed&&<p role="status" className="issue warning">{t('Citirea șabloanelor a eșuat. Modificările sunt blocate până la o citire reușită.','Layout read failed. Changes are blocked until a successful read.')}</p>}
    <section className="lm-final-step">
      <div className="lm-final-step-heading"><span>1</span><div><h3>{t('Identifică furnizorul','Identify supplier')}</h3><p>{t('Caută doar documente verificate manual pentru acest CUI.','Find only manually verified documents for this VAT ID.')}</p></div></div>
      <form className="form-grid lm-final-lookup" onSubmit={event=>{event.preventDefault();void lookup(event.currentTarget);}}>
        <Field validationKey="cui" name={t('CUI furnizor','Supplier VAT ID')}><Input value={cui} disabled={busy||!!target} inputMode="text" onChange={event=>{
          const next=event.target.value;C(next);if(supplierKey(next)!==key){resetSources();Layout('');Name('');Reason('');Feedback('');ErrorMessage('');}
        }} placeholder="18546294"/></Field>
        <button type="submit" className="secondary" disabled={busy||!!target}>{looking?t('Se caută…','Searching…'):t('Găsește documentele verificate','Find verified source documents')}</button>
      </form>
      {loadedKey===key&&!!key&&!samples.length&&<p className="issue warning">{t('Nu există documente verificate eligibile pentru acest CUI.','No eligible verified documents for this VAT ID.')}</p>}
    </section>
    {loadedKey===key&&!!key&&<section className="lm-final-step">
      <div className="lm-final-step-heading"><span>2</span><div><h3>{t('Alege dovezile','Choose evidence')}</h3><p>{t('Minimum două documente originale distincte, selectate pentru același CUI.','At least two separate original documents, selected for the same VAT ID.')}</p></div></div>
      <p role="status" className="lm-final-count"><FileCheck2 size={18} aria-hidden="true"/>{selectedIds.length} / {samples.length} {t('documente selectate','documents selected')}</p>
      {!!samples.length&&<>
        <WorkspaceSearch t={t} label={t('Caută referință sau câmp verificat','Search reference or verified field')} value={sampleQuery} onChange={v=>{SampleQuery(v);SamplePage(0);}} disabled={saving}/>
        <Field validationKey="evidence" name={t('Documente verificate (minimum două)','Verified documents (two minimum)')}><fieldset className="lm-operation-fieldset" disabled={busy||!!target}>
          {sourceResult.rows.map(sample=><label key={sample.bundle} className="simple-row lm-template-source">
            <input type="checkbox" checked={selected.includes(sample.bundle)} onChange={e=>Selected(old=>e.target.checked?[...new Set([...old,sample.bundle])]:old.filter(x=>x!==sample.bundle))}/>
            <span><strong>{t('Document verificat','Verified document')}: {sample.bundle}</strong><small>{Array.isArray(sample.fields)?sample.fields.join(', '):''}</small></span>
          </label>)}
          {!sourceResult.total&&<p className="muted">{t('Nicio dovadă nu corespunde căutării.','No evidence matches the search.')}</p>}
        </fieldset></Field>
        <WorkspacePager t={t} window={sourceResult} label={t('documente','documents')} onPage={SamplePage} disabled={saving}/>
      </>}
    </section>}
    <section className="lm-final-step">
      <div className="lm-final-step-heading"><span>3</span><div><h3>{t('Pregătește versiunea','Prepare revision')}</h3><p>{t('Codul identifică layoutul; motivul rămâne în audit.','The ID identifies the layout; the reason remains in audit.')}</p></div></div>
      {(!key||loadedKey!==key||samples.length<2)&&<p className="small muted">{t('Înainte de a crea o versiune, caută CUI-ul și verifică existența a cel puțin două documente eligibile.','Before creating a version, look up the VAT ID and ensure at least two eligible documents are available.')}</p>}
      <form onSubmit={e=>{e.preventDefault();create(e.currentTarget.closest('[data-ui-workflow="supplier-templates"]'));}}>
        <fieldset className="lm-operation-fieldset" disabled={busy||!!target||loadedKey!==key||!key}>
          <div className="form-grid">
            <Field validationKey="layout" name={t('Cod șablon/filială','Layout/branch ID')}><Input required value={layoutId} onChange={e=>Layout(e.target.value)} pattern="[A-Za-z0-9_-]{2,40}" maxLength={40}/></Field>
            <Field validationKey="name" name={t('Denumire șablon','Layout name')}><Input required value={name} onChange={e=>Name(e.target.value)} maxLength={100}/></Field>
            <Field validationKey="reason" name={t('Motiv audit (obligatoriu)','Audit reason (required)')}><Input required minLength={3} value={reason} onChange={e=>Reason(e.target.value)}/></Field>
          </div>
          <button type="submit" className="primary" disabled={busy||versionsFailed||versions===null||!!target||loadedKey!==key||!key||samples.length<2}>{saving?t('Se salvează…','Saving…'):t('Creează o versiune nouă','Create a new layout version')}</button>
        </fieldset>
      </form>
    </section>
    <section className="lm-final-step">
      <div className="section-heading"><div><h3>{t('Versiuni active și dezactivate','Enabled and disabled versions')}</h3><p className="small muted">{t('Istoricul este separat de editorul dovezilor.','History is separate from the evidence editor.')}</p></div>
        <button type="button" className="secondary" disabled={busy||!!target} onClick={()=>{ErrorMessage('');void refresh();}}><RefreshCw size={17} aria-hidden="true"/>{t('Actualizează șabloanele','Refresh layouts')}</button></div>
      <div className="actions lm-operation-scopes" role="group" aria-label={t('Stare șablon','Layout status')}>
        {([['all','Toate','All'],['enabled','Active','Enabled'],['disabled','Dezactivate','Disabled']] as const).map(([v,ro,en])=><button type="button" key={v} className="secondary" aria-pressed={scope===v} onClick={()=>{Scope(v);Page(0);}}>{t(ro,en)}</button>)}
      </div>
      <WorkspaceSearch t={t} label={t('Caută CUI, layout sau versiune','Search VAT ID, layout or revision')} value={query} onChange={v=>{Query(v);Page(0);}}/>
      {target&&<div className="lm-final-confirm" aria-label={t('Confirmare modificare șablon','Confirm layout change')}>
        <h4>{target.enabled?t('Dezactivare layout','Disable layout'):t('Reactivare layout','Re-enable layout')}</h4>
        <p><strong>{target.cui} · {target.name} · {target.layoutId}</strong></p>
        <Field validationKey="toggleReason" name={t('Motiv modificare stare','Status change reason')}><Input value={toggleReason} disabled={busy} onChange={e=>ToggleReason(e.target.value)} minLength={3}/></Field>
        <div className="actions"><button type="button" className={target.enabled?'secondary danger':'primary'} disabled={busy||versionsFailed} onClick={e=>toggle(e.currentTarget.closest('.lm-final-confirm'))}>{t('Confirmă modificarea stării','Confirm status change')}</button>
          <button type="button" className="secondary" disabled={saving} onClick={()=>{Target(null);ToggleReason('');}}>{t('Anulează','Cancel')}</button></div>
      </div>}
      {loadingVersions&&<p role="status">{t('Se încarcă versiunile…','Loading revisions…')}</p>}
      {versions!==null&&<>
        {result.rows.map(item=><article key={item.cui+':'+item.layoutId} className="simple-row lm-template-row">
          <span><strong>{item.cui} · {item.name}</strong><small>{item.layoutId} · {t('Versiunea','Revision')} {item.revision}</small><small>{item.examples?.length||0} {t('dovezi istorice păstrate','preserved verified samples')}</small></span>
          <span className="lm-final-status" data-tone={item.enabled?'success':'neutral'}>{item.enabled?<ShieldCheck size={16} aria-hidden="true"/>:null}{item.enabled?t('Activ','Enabled'):t('Dezactivat','Disabled')}</span>
          <button type="button" className="secondary" disabled={busy||versionsFailed||!!target} onClick={()=>{Target(item);ToggleReason('');}}>{item.enabled?t('Dezactivează doar acest șablon','Disable only this layout'):t('Reactivează șablonul','Re-enable layout')}</button>
        </article>)}
        {!result.total&&<p className="muted">{t('Niciun șablon în această selecție.','No layouts in this selection.')}</p>}
        <WorkspacePager t={t} window={result} label={t('layouturi','layouts')} onPage={Page} disabled={saving}/>
      </>}
    </section>
  </section>;
}
