import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Download, RefreshCw, Store, Clock3, CheckCircle2 } from 'lucide-react';
import { WorkspaceSearch, WorkspacePager } from './components/ui/WorkspaceListControls';
import { workspacePageWindow, workspaceTextMatches } from './workspaceCatalog.mjs';
import { displayDate, displayDateTime } from './i18n.mjs';
import { api } from './api';
import { Field, validateFields } from './Fields';

type Any = Record<string, any>;

// A single editor is pinned to one supplier. Search and pagination cannot
// silently move the typed account/reason to another supplier.
function VendorResolutionEditor({ vendor, t, run, onCommitted, onClose, disabled, onSaving }: Any) {
  const [account, Account] = useState('');
  const [from, From] = useState('');
  const [reason, Reason] = useState('');
  const [saving, Saving] = useState(false);
  const locked=useRef(false);
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.focus({preventScroll:true});heading.current?.scrollIntoView({block:'nearest'});},[]);
  const close=()=>{
    if(saving||locked.current)return;
    if((account||from||reason)&&!window.confirm(t('Renunți la datele nesalvate pentru acest furnizor?','Discard unsaved values for this supplier?')))return;
    onClose();
  };
  const resolve=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    const cleanAccount=account.trim(),cleanReason=reason.trim();
    if(disabled||locked.current)return;
    if(!validateFields(event.currentTarget,[{key:'account',message:!cleanAccount?t('Cont furnizor ERP: introdu contul.','ERP vendor account: enter the account.'):''},{key:'reason',message:cleanReason.trim().length<3?t('Motiv: introdu minimum 3 caractere.','Reason: enter at least 3 characters.'):''}]))return;
    const question=t('Asociezi contul ERP ','Assign ERP account ')+cleanAccount+t(' furnizorului ',' to supplier ')+vendor.supplier+' (CUI '+vendor.cui+')?';
    if(!window.confirm(question))return;
    locked.current=true;Saving(true);onSaving(true);
    try {
      // A confirmed mutation must not be repeated just because reloading
      // the list fails. Refresh is a distinct, read-only operation.
      const success=await run(async()=>{
        await api('/finance/vendors/'+vendor.id+'/resolve','POST',{
          account:cleanAccount,from:from||vendor.documentDate,reason:cleanReason,
        });
        return true;
      });
      if(success)await onCommitted(vendor);
    } finally {locked.current=false;Saving(false);onSaving(false);}
  };
  return <section className="lm-vendor-editor" aria-label={t('Editor cont furnizor','Supplier account editor')}>
    <div className="section-heading"><div><h2 tabIndex={-1} ref={heading}>{t('Asociere cont ERP','ERP account assignment')}</h2>
      <p className="small muted">{t('Furnizor selectat: ','Selected supplier: ')}<strong>{vendor.supplier}</strong> · CUI {vendor.cui}</p></div>
      <button type="button" className="secondary" disabled={saving} onClick={close}>{t('Închide editorul','Close editor')}</button>
    </div>
    <form data-ui-workflow="finance-inline" className="finance-inline-editor" onSubmit={resolve}>
      <div className="form-grid">
        <Field validationKey="account" name={t('Cont furnizor ERP','ERP vendor account')}><input required autoComplete="off" disabled={saving||disabled} value={account} onChange={e=>Account(e.target.value)}/></Field>
        <Field name={t('Valabil din (implicit: data primului bon)','Effective from (default: first receipt date)')}><input type="date" disabled={saving||disabled} value={from} onChange={e=>From(e.target.value)}/></Field>
        <Field validationKey="reason" name={t('Motiv','Reason')}><input required minLength={3} disabled={saving||disabled} value={reason} onChange={e=>Reason(e.target.value)}/></Field>
      </div>
      <p className="small muted">{t('Se va modifica doar acest furnizor. Verifică numele, contul și data de valabilitate.','Only this supplier will change. Verify the name, account and effective date.')}</p>
      <div className="actions">
        <button className="primary" type="submit" disabled={saving||disabled}>{saving?t('Se salvează…','Saving…'):t('Asociază contul acestui furnizor','Assign this supplier account')}</button>
        <button className="secondary" type="button" disabled={saving} onClick={close}>{t('Anulează','Cancel')}</button>
      </div>
    </form>
  </section>;
}
export function FinanceQueue({t,run}:Any){
  const [snapshot,Snapshot]=useState<{vendors:Any[];history:Any[];readAt:string}|null>(null);
  const [loading,Loading]=useState(false),[failed,Failed]=useState(false),[saving,Saving]=useState(false);
  const [view,View]=useState<'pending'|'history'>('pending');
  const [query,Query]=useState(''),[page,Page]=useState(0);
  const [selected,Selected]=useState<Any|null>(null);
  const [feedback,Feedback]=useState('');
  const controller=useRef<AbortController|null>(null);
  const section=useRef<HTMLElement>(null);
  const openButton=useRef<HTMLButtonElement|null>(null);
  const mounted=useRef(true);
  const load=async()=>{
    controller.current?.abort();
    const c=new AbortController();controller.current=c;
    Loading(true);Failed(false);
    try{
      const [vendors,history]=await Promise.all([
        api<Any[]>('/finance/vendors','GET',undefined,{signal:c.signal}),
        api<Any[]>('/finance/vendor-accounts','GET',undefined,{signal:c.signal}),
      ]);
      if(!Array.isArray(vendors)||!Array.isArray(history))throw Error('Invalid supplier snapshot');
      if(c.signal.aborted)return;
      Snapshot({vendors,history,readAt:new Date().toISOString()});
      Selected(old=>old?vendors.find(v=>v.id===old.id&&v.state==='Pending')||null:null);
    }catch{if(!c.signal.aborted)Failed(true);}
    finally{if(controller.current===c){controller.current=null;if(!c.signal.aborted)Loading(false);}}
  };
  useEffect(()=>{mounted.current=true;void load();return()=>{mounted.current=false;controller.current?.abort();controller.current=null;};},[]);
  const pending=(snapshot?.vendors||[]).filter(v=>v.state==='Pending');
  const history=snapshot?.history||[];
  const rows=(view==='pending'?pending:history).filter(row=>workspaceTextMatches(view==='pending'?[row.supplier,row.cui,row.documentDate]:[row.cui,row.account,row.from,row.to],query));
  const result=workspacePageWindow(rows,page,25);
  const close=()=>{Selected(null);requestAnimationFrame(()=>{
    if(!mounted.current)return;
    if(openButton.current?.isConnected&&!openButton.current.disabled)openButton.current.focus({preventScroll:true});
    else section.current?.focus({preventScroll:true});
  });};
  const committed=async(vendor:Any)=>{
    if(!mounted.current)return;
    // Remove the just-confirmed request from the visible snapshot even
    // if the subsequent read fails; no second submission from stale data.
    Snapshot(old=>old?{...old,vendors:old.vendors.filter(v=>v.id!==vendor.id)}:old);
    Feedback(t('Cont ERP asociat pentru ','ERP account assigned for ')+vendor.supplier);
    close();await load();
  };
  const changeView=(next:'pending'|'history')=>{if(selected||saving)return;View(next);Page(0);Query('');};
  const editable=!!snapshot&&!loading&&!failed&&!saving;
  return <div className="lm-supplier-workspace">
    <div className="page-heading"><div><span className="eyebrow">{t('FINANCE · DATE DE FURNIZOR','FINANCE · SUPPLIER DATA')}</span>
      <h1>{t('Furnizori și conturi ERP','Suppliers & ERP accounts')}</h1>
      <p>{t('Rezolvă solicitările individuale și consultă conturile ERP versionate, fără să părăsești aria Finance.','Resolve individual requests and inspect versioned ERP accounts within Finance.')}</p></div>
      {(!selected||failed)&&<button type="button" className="secondary" disabled={loading||saving} onClick={()=>void load()}><RefreshCw size={18} aria-hidden="true"/>{t('Actualizează furnizorii','Refresh suppliers')}</button>}
    </div>
    {!selected&&<div className="lm-operation-metrics" aria-label={t('Situație furnizori','Supplier summary')}>
      <button type="button" className="lm-operation-metric" aria-pressed={view==='pending'} disabled={!!selected||saving} onClick={()=>changeView('pending')}>
        <span className="lm-operation-metric-icon" data-tone="warning"><Clock3 size={22} aria-hidden="true"/></span><span><strong>{snapshot?pending.length:'—'}</strong><small>{t('Solicitări în așteptare','Pending requests')}</small></span>
      </button>
      <button type="button" className="lm-operation-metric" aria-pressed={view==='history'} disabled={!!selected||saving} onClick={()=>changeView('history')}>
        <span className="lm-operation-metric-icon"><Store size={22} aria-hidden="true"/></span><span><strong>{snapshot?history.length:'—'}</strong><small>{t('Înregistrări conturi ERP','ERP account records')}</small></span>
      </button>
    </div>}
    {feedback&&<p className="success" role="status"><CheckCircle2 size={18} aria-hidden="true"/>{feedback}</p>}
    {failed&&<p role="alert" className="issue warning">{t('Datele furnizorilor nu au putut fi actualizate. Lista existentă poate fi depășită; asocierile sunt blocate până la o citire reușită.','Supplier data could not be refreshed. Existing results may be stale; assignments are blocked until a successful read.')}</p>}
    {selected&&<VendorResolutionEditor key={selected.id} vendor={selected} t={t} run={run} onClose={close} disabled={loading||failed} onCommitted={committed} onSaving={Saving}/>}
    {!selected&&<section className="panel lm-data-view lm-supplier-list" ref={section} tabIndex={-1} aria-label={view==='pending'?t('Solicitări furnizori','Supplier requests'):t('Istoric conturi furnizori ERP','Supplier ERP account history')}>
      <div className="section-heading"><div><h2>{view==='pending'?t('Furnizori de completat','Suppliers to resolve'):t('Istoric conturi furnizori ERP','Supplier ERP account history')}</h2>
        <p className="small muted">{snapshot?t('Ultima citire reușită: ','Last successful read: ')+displayDateTime(snapshot.readAt,t):t('Datele vor apărea după prima citire.','Data will appear after the first read.')}</p></div></div>
      <WorkspaceSearch t={t} label={view==='pending'?t('Caută furnizor, CUI sau dată','Search supplier, tax ID or date'):t('Caută CUI, cont sau dată','Search tax ID, account or date')} value={query} onChange={v=>{Query(v);Page(0);}} disabled={saving}/>
      {loading&&<p role="status">{t('Se actualizează datele…','Refreshing data…')}</p>}
      {snapshot&&<>
        {result.rows.length>0?<div className="table-wrap" role="region" tabIndex={0} aria-label={view==='pending'?t('Lista solicitărilor','Request list'):t('Tabel conturi ERP','ERP account table')}>
          <table className="lm-operation-table"><thead><tr>{(view==='pending'?[t('Furnizor','Supplier'),'CUI',t('Data documentului','Document date'),t('Acțiune','Action')]:['CUI',t('Cont ERP','ERP account'),t('Valabil din','Effective from'),t('Valabil până la','Effective to')]).map((label,i)=><th key={i} scope="col">{label}</th>)}</tr></thead>
          <tbody>{result.rows.map(row=>view==='pending'?<tr key={row.id}>
            <td><strong>{row.supplier}</strong></td><td>{row.cui}</td><td>{row.documentDate?displayDate(row.documentDate,t):'—'}</td>
            <td><button type="button" className="secondary" disabled={!editable||!!selected} onClick={event=>{openButton.current=event.currentTarget;Feedback('');Selected(row);}}>{t('Asociază cont ERP','Assign ERP account')}</button></td>
          </tr>:<tr key={row.id}><td>{row.cui}</td><td className="lm-numeric-value">{row.account}</td><td>{row.from?displayDate(row.from,t):'—'}</td><td>{row.to?displayDate(row.to,t):t('Fără termen','Open-ended')}</td></tr>)}</tbody></table>
        </div>:<p className="muted">{query?t('Niciun rezultat pentru căutarea curentă.','No results for the current search.'):view==='pending'?t('Nicio solicitare în așteptare.','No pending requests.'):t('Nu există înregistrări de conturi ERP.','No ERP account records.')}</p>}
        <WorkspacePager t={t} window={result} label={view==='pending'?t('solicitări','requests'):t('înregistrări','records')} onPage={Page} disabled={saving}/>
      </>}
    </section>}
  </div>;
}

function ExportBatchRow({ batch, report, me, t, run, refresh, load }: Any) {
  const [reference, Reference] = useState('');
  const [voidReason, VoidReason] = useState('');
  const [reopenReason, ReopenReason] = useState('');
  const [reversal, Reversal] = useState('');
  const [saving, Saving] = useState(false);
  const canReopen = me.roles.includes('FinanceReopen');
  const status = batch.state === 'Posted'
    ? t('Postat în ERP', 'Posted in ERP')
    : batch.state === 'Exported'
      ? t('Exportat · nepostat', 'Exported · not posted')
      : batch.state==='Voided'?t('Anulat','Voided'):batch.state==='Reversed'?t('Reversat','Reversed'):batch.state;

  const execute = async (action: string, body: Any, question: string) => {
    if (saving || !window.confirm(question)) return;
    Saving(true);
    try {
      const success = await run(async () => {
        await api('/finance/batches/' + batch.id + '/' + action, 'POST', {
          version: report.version,
          ...body,
        });
        await refresh();
        await load();
        return true;
      });
      if (success) {
        Reference('');
        VoidReason('');
        ReopenReason('');
        Reversal('');
      }
    } finally {
      Saving(false);
    }
  };

  return (
    <article className="batch">
      <strong>{t('Ciclul', 'Cycle')} {batch.cycle} · {status}</strong>
      <small>{batch.at?displayDateTime(batch.at,t):''}{batch.reference?' · '+batch.reference:''}</small>
      {batch.combined&&<small>{batch.fileName}</small>}
      {batch.downloadAvailable!==false?<a className="text-button" href={'/api/batches/' + batch.id + '/xlsx'}>
        <Download size={15} aria-hidden="true" />
        {batch.combined?t('Descarcă Excel comun','Download shared Excel'):t('Descarcă XLSX', 'Download XLSX')}
      </a>:<small className="muted">{t('Fișier comun anulat / reversat','Combined file voided / reversed')}</small>}
      {batch.state === 'Posted' && canReopen && (
        <form data-ui-workflow="finance-inline" className="finance-inline-editor" onSubmit={(event) => {
          event.preventDefault();
          if (reopenReason.trim().length < 3 || reversal.trim().length < 3) return;
          execute('reopen', { reason: reopenReason.trim(), reversalReference: reversal.trim() },
            t('Redeschizi exportul din ciclul ', 'Reopen export from cycle ') +
            batch.cycle + t(' după reversarea în ERP cu referința ', ' after external ERP reversal reference ') +
            reversal.trim() + '?');
        }}>
          <p className="small muted">
            {t('Reversarea trebuie efectuată separat în ERP. Acest buton doar înregistrează redeschiderea în aplicație.',
              'Reversal must happen separately in the ERP. This action only records reopening here.')}
          </p>
          <div className="form-grid">
            <Field name={t('Referință reversare ERP', 'ERP reversal reference')}>
              <input required minLength={3} value={reversal} onChange={(event) => Reversal(event.target.value)} />
            </Field>
            <Field name={t('Motiv redeschidere', 'Reopen reason')}>
              <input required minLength={3} value={reopenReason}
                onChange={(event) => ReopenReason(event.target.value)} />
            </Field>
          </div>
          <button type="submit" className="secondary danger"
            disabled={saving || reopenReason.trim().length < 3 || reversal.trim().length < 3}>
            {t('Redeschide după reversare ERP', 'Reopen after ERP reversal')}
          </button>
        </form>
      )}
      {batch.state === 'Exported' && me.roles.includes('Finance') && (
        <>
          <form data-ui-workflow="finance-inline" className="finance-inline-editor" onSubmit={(event) => {
            event.preventDefault();
            if (!reference.trim()) return;
            execute('posted', { reference: reference.trim() },
              t('Înregistrezi postarea exportului din ciclul ', 'Record posting of export from cycle ') +
              batch.cycle + t(' cu referința ERP ', ' with ERP reference ') + reference.trim() + '?');
          }}>
            <p className="small muted">
              {t('Confirmă doar după postarea efectivă în ERP; această acțiune nu postează automat în ERP.',
                'Confirm only after posting in the ERP; this action does not post automatically.')}
            </p>
            <Field name={t('Referință postare ERP', 'ERP posting reference')}>
              <input required value={reference} onChange={(event) => Reference(event.target.value)} />
            </Field>
            <button className="primary" type="submit" disabled={saving || !reference.trim()}>
              {t('Confirmă postarea', 'Confirm posting')}
            </button>
          </form>
          {canReopen && batch.canVoid===false&&<small className="muted">{t('Anularea este blocată: există deconturi din fișier deja postate.','Void is blocked: other reports in the workbook are posted.')}</small>}
          {canReopen && batch.canVoid!==false && (
            <form data-ui-workflow="finance-inline" className="finance-inline-editor" onSubmit={(event) => {
              event.preventDefault();
              if (voidReason.trim().length < 3) return;
              execute('void', { reason: voidReason.trim() },
                batch.combined?t('Anulezi toate deconturile încă nepostate din fișierul Excel comun?','Void all unposted reports in the shared Excel workbook?'):
                  t('Anulezi exportul din ciclul ', 'Void export from cycle ') + batch.cycle +
                  t('? Istoricul rămâne păstrat.', '? Its history will remain available.'));
            }}>
              <Field name={t('Motiv anulare', 'Void reason')}>
                <input required minLength={3} value={voidReason}
                  onChange={(event) => VoidReason(event.target.value)} />
              </Field>
              <button type="submit" className="secondary danger"
                disabled={saving || voidReason.trim().length < 3}>
                {batch.combined?t('Anulează exportul comun','Void combined export'):t('Anulează exportul', 'Void export')}
              </button>
            </form>
          )}
        </>
      )}
    </article>
  );
}

export function BatchPanel({ report, me, t, run, refresh }: Any) {
  const [batches, Batches] = useState<Any[]>([]);
  const load = () => api('/finance/batches')
    .then((rows: Any[]) => Batches(rows.filter((batch) => batch.reportId === report.id)));
  useEffect(() => {
    if (me.roles.includes('Finance')) run(load);
  }, [report.version]);
  return (
    <div className="queue">
      <h3>{t('Exporturi salvate', 'Saved export batches')}</h3>
      {batches.map((batch) => (
        <ExportBatchRow key={batch.id} batch={batch} report={report} me={me}
          t={t} run={run} refresh={refresh} load={load} />
      ))}
      {!batches.length && (
        <p className="muted">{t('Nu există exporturi încă.', 'No export batches yet.')}</p>
      )}
    </div>
  );
}
