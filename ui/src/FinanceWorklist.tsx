import { Fragment, useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, Search, ArrowUpRight, ListTodo, ClipboardCheck, FileSpreadsheet, Wallet, CheckCircle2, Clock3, Archive, ChevronDown, PencilLine, X, type LucideIcon } from 'lucide-react';
import { api, localizeRequestError } from './api';
import { Field } from './Fields';
import { ReimbursementWorkspace } from './ReimbursementWorkspace';
import { displayDate, displayDateTime } from './i18n.mjs';
import { formatMoney, compare } from './decimal.mjs';
import { StatePanel } from './components/ui/StatePanel';
import { financeViews, financeBucket, financeInView, financeStateLabel, financeNextStep, financeFilter, financeTotals, financeCsvCell, paymentStateLabel, paymentNextStep } from './financeWorklist.mjs';

type Any = Record<string,any>;
const viewNames:Record<string,[string,string]>={
  active:['Active','Active'],
  review:['De revizuit','To review'],
  erp:['ERP de procesat','ERP work'],
  payment:['Rambursări','Reimbursements'],
  finish:['De finalizat','To close'],
  waiting:['Așteptare / ciorne','Waiting / drafts'],
  archive:['Arhivă','Archive'],
};
const viewIcons:Record<string,LucideIcon>={active:ListTodo,review:ClipboardCheck,erp:FileSpreadsheet,payment:Wallet,finish:CheckCircle2,waiting:Clock3,archive:Archive};
const emptyFilters={q:'',employee:'',payment:'',from:'',to:'',state:''};
const pageSize=30;

export function FinanceWorklist({t,open,edit,masters=[],label,view='active',onView,openOverview,openHistory}:Any) {
  const [rows,Rows]=useState<Any[]|null>(null);
  const [loading,Loading]=useState(false);
  const [failed,Failed]=useState(false);
  const [updated,Updated]=useState<string|null>(null);
  const [filters,Filters]=useState({...emptyFilters});
  const [page,Page]=useState(0);
  const [order,Order]=useState('oldest');
  const [detail,Detail]=useState<string|null>(null);
  const [exporting,Exporting]=useState(false);
  const [erpSelection,ErpSelection]=useState<string[]>([]);
  const [erpResult,ErpResult]=useState<Any[]|null>(null);
  const [erpError,ErpError]=useState('');
  const [zipBusy,ZipBusy]=useState(false);
  const [erpBusy,ErpBusy]=useState(false);
  const [exportFeedback,ExportFeedback]=useState<Any|null>(null);
  const advancedFilterSummary = useRef<HTMLElement>(null);
  const controller=useRef<AbortController|null>(null);
  const busy=useRef(false);
  const name=(key:string)=>t(...viewNames[key]);
  const amount=(value:any)=>formatMoney(value??'0',t('ro-RO','en-GB'))+' RON';
  const date=(value:string|null)=>value?displayDate(value,t):'—';
  const load=async()=>{
    if(busy.current)return;
    const c=new AbortController();controller.current=c;busy.current=true;
    Loading(true);Failed(false);
    try{
      const data=await api<Any[]>('/finance/workspace','GET',undefined,{signal:c.signal});
      if(!Array.isArray(data))throw Error('Invalid response');
      if(!c.signal.aborted){Rows(data);Updated(new Date().toISOString());}
    }catch{if(!c.signal.aborted){Rows(null);Updated(null);Failed(true);}}
    finally{if(controller.current===c){controller.current=null;busy.current=false;if(!c.signal.aborted)Loading(false);}}
  };
  useEffect(()=>{
    void load();
    return ()=>{controller.current?.abort();controller.current=null;busy.current=false;};
  },[]);
  const list=rows??[];
  const valid=!(filters.from&&filters.to&&filters.from>filters.to);
  const filtered=financeFilter(list,view,filters);
  const sorted=(set:Any[])=>[...set].sort((a,b)=>{
    if(order==='amount')return compare(view==='payment'?b.personal:b.total,view==='payment'?a.personal:a.total);
    const key=(r:Any)=>view==='archive'?(r.closedAt||r.updated):(view==='payment'?r.postedAt:r.updated)||r.created||'';
    const result=String(key(a)).localeCompare(String(key(b)));
    return order==='recent'?-result:result;
  });
  const selected=sorted(filtered);
  const total=financeTotals(selected);
  const exportable=selected.filter(r=>r.state==='READY_FOR_ERP'&&r.canExport===true);
  const chosen=exportable.filter(r=>erpSelection.includes(r.id));
  const exportErp=async()=>{
    if(!chosen.length||erpBusy||chosen.length>500)return;
    if(!window.confirm(t('Confirmi generarea exporturilor ERP pentru deconturile selectate?','Generate ERP exports for the selected reports?')+' ('+chosen.length+')'))return;
    ErpBusy(true);ErpError('');ErpResult(null);
    try{
      const response=await api('/finance/exports/selected','POST',{items:chosen.map(r=>({id:r.id,version:r.version})),confirmed:true});
      ErpResult(response.results);ErpSelection([]);await load();
    }catch(error){ErpError(localizeRequestError(error,t));}
    finally{ErpBusy(false);}
  };
  const downloadZip=async(batchIds:string[])=>{
    if(zipBusy||!batchIds.length)return;
    ZipBusy(true);ErpError('');
    try{
      const blob=await api<Blob>('/finance/exports/download','POST',{batchIds},{responseType:'blob'});
      const url=URL.createObjectURL(blob);
      const link=document.createElement('a');link.href=url;link.download='Exporturi-ERP-'+new Date().toISOString().slice(0,10)+'.zip';
      document.body.append(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(error){ErpError(localizeRequestError(error,t));}
    finally{ZipBusy(false);}
  };
  const erpReady=list.filter(r=>r.state==='READY_FOR_ERP').length;
  const erpPending=list.filter(r=>r.state==='ERP_EXPORTED').length;
  const erpPosted=list.filter(r=>r.erpState==='Posted'||(!r.erpState&&r.state==='POSTED')).length;
  const counts=Object.fromEntries(financeViews.map(v=>[v,list.filter(r=>financeInView(r,v)).length]));
  const employees=Array.from(new Map(list.map(r=>[r.employeeId,r.employeeName])).entries())
    .sort((a,b)=>String(a[1]).localeCompare(String(b[1])));
  const cards=Array.from(new Set<string>(list.flatMap(r=>r.cardIds||[])));
  const cardName=(id:string)=>{const card=masters.find((m:Any)=>m.kind==='cards'&&m.id===id);return card?label(card):t('Card indisponibil','Card unavailable');};
  const paymentType=(r:Any)=>r.payments?.length>1?t('Mixt','Mixed'):
    r.payments?.includes('Personal')?t('Personal','Personal'):
    r.payments?.includes('CompanyCard')?t('Card companie','Company card'):'—';
  const activeAdvancedFilters = [
    {key:'employee', label:t('Angajat','Employee'), value:filters.employee, display:employees.find(([id])=>id===filters.employee)?.[1] || t('Angajat selectat','Selected employee')},
    {key:'payment', label:t('Tip plată / card','Payment type / card'), value:filters.payment,
      display:filters.payment==='Personal'?t('Plată personală','Personal payment'):filters.payment==='CompanyCard'?t('Card companie','Company card'):filters.payment.startsWith('card:')?cardName(filters.payment.slice(5)):filters.payment},
    {key:'state', label:t('Stare','Status'), value:filters.state, display:filters.state?financeStateLabel(filters.state,t):''},
    {key:'from', label:t('De la','From'), value:filters.from, display:date(filters.from)},
    {key:'to', label:t('Până la','To'), value:filters.to, display:date(filters.to)},
  ].filter(item=>item.value);
  const setFilter=(key:string,value:string)=>{ErpSelection([]);Filters(old=>({...old,[key]:value}));Page(0);Detail(null);ExportFeedback(null);};
  const selectView=(value:string)=>{ErpSelection([]);ErpResult(null);ErpError('');onView(value);Page(0);Detail(null);ExportFeedback(null);Filters(old=>({...old,state:'',from:'',to:''}));Order(value==='archive'?'recent':'oldest');};
  const currentPage=Math.min(page,Math.max(0,Math.ceil(selected.length/pageSize)-1));
  const shown=selected.slice(currentPage*pageSize,(currentPage+1)*pageSize);
  const openRow=(r:Any)=>open(r.id,['erp','payment','finish'].includes(financeBucket(r))?'erp':'expenses');
  const download=async()=>{
    if(!selected.length||busy.current||exporting)return;
    Exporting(true);ExportFeedback(null);
    const c=new AbortController();controller.current=c;busy.current=true;
    try{
      // Refresh eligibility and amounts immediately before producing any list.
      const fresh=await api<Any[]>('/finance/workspace','GET',undefined,{signal:c.signal});
      if(!Array.isArray(fresh))throw Error('Invalid response');
      if(c.signal.aborted)return;
      Rows(fresh);Updated(new Date().toISOString());Failed(false);
      const current=sorted(financeFilter(fresh,view,filters));
      if(!current.length){ExportFeedback({empty:true});return;}
      const headings=[
        t('Număr decont','Report number'),t('Angajat','Employee'),t('Cod angajat','Employee code'),t('Centru de cost','Cost centre'),
        t('Scop','Purpose'),t('Stare','Status'),t('Următorul pas','Next step'),t('Actualizat la','Last updated'),
        t('Postat ERP la','ERP posting date'),t('Referință ERP','ERP reference'),t('Personal RON','Personal RON'),
        t('Card RON','Card RON'),t('Total RON','Total RON'),t('Închis la','Closed on'),
      ];
      const values=current.map(r=>[
        r.number,r.employeeName,r.employeeWorker,r.costCenter,r.purpose,financeStateLabel(r.state,t)+(r.paymentState?' / '+paymentStateLabel(r.paymentState,t):''),r.paymentState?paymentNextStep(r.paymentState,t):financeNextStep(r.state,t),
        r.updated?displayDateTime(r.updated,t):'',r.postedAt?displayDateTime(r.postedAt,t):'',r.erpReference,
        r.personal??'0',r.card??'0',r.total??'0',r.closedAt?displayDateTime(r.closedAt,t):'',
      ]);
      const csv='\uFEFF'+[headings.map(v=>financeCsvCell(v)).join(';'),...values.map(row=>row.map((v,i)=>financeCsvCell(v,i>=10&&i<=12)).join(';'))].join('\r\n');
      const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
      const link=document.createElement('a');link.href=url;link.download='finance-'+view+'-'+new Date().toISOString().slice(0,10)+'.csv';
      document.body.append(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
      ExportFeedback({count:current.length});
    }catch{if(!c.signal.aborted){Rows(null);Updated(null);Failed(true);ExportFeedback({error:true});}}
    finally{if(controller.current===c){controller.current=null;busy.current=false;if(!c.signal.aborted)Exporting(false);}}
  };
  return <section className="panel finance-workspace finance-focus-workspace lm-data-view">
    <div className="section-heading finance-focus-heading">
      <div><h2>{t('Activități Finance','Finance tasks')}</h2>
      <p className="small muted" role="status">{failed?t('Lista nu este disponibilă.','The list is unavailable.'):updated?t('Actualizat la ','Updated at ')+displayDateTime(updated,t):t('Se încarcă lista…','Loading worklist…')}</p></div>
      <div className="actions">
        <button className="secondary" type="button" disabled={loading||exporting} onClick={()=>void load()}><RefreshCw size={16} aria-hidden="true"/>{t('Actualizează lista','Refresh list')}</button>
        <button className="secondary" type="button" onClick={openOverview}>{t('Status live global','Global live status')}</button>
      </div>
    </div>
    {failed&&<p role="alert" className="issue blocking">{t('Nu s-a putut obține lista actuală. Reîncearcă actualizarea înainte de a verifica sau exporta deconturi.','The current list could not be retrieved. Refresh before reviewing or exporting reports.')}</p>}
    <nav className="finance-focus-nav" aria-label={t('Liste de lucru Finance','Finance worklists')}>
      {financeViews.map(v=>{const Icon=viewIcons[v];return <button className={'finance-focus-tab '+(view===v?'is-current':'')} data-worklist={v} key={v} type="button"
        aria-pressed={view===v} disabled={exporting||erpBusy} onClick={()=>selectView(v)}>
        <span className="workflow-icon" aria-hidden="true"><Icon size={25}/></span><span className="finance-tab-label">{name(v)}</span><strong>{rows===null?'—':counts[v]}</strong>
        {v==='payment'&&rows!==null&&<small>{amount(financeTotals(list).payment)}</small>}
      </button>;})}
    </nav>
    {view==='payment'?<ReimbursementWorkspace t={t} open={(id:string)=>open(id,'erp')} onChanged={load}/>:<div className="finance-focus-content">
      <div className="section-heading">
        <div>
          <h3>{view==='active'?t('Deconturi active','Active reports'):view==='archive'?t('Arhivă deconturi','Report archive'):name(view)}</h3>
          
        </div>
        <button type="button" className="secondary" disabled={!selected.length||loading||exporting||failed} onClick={()=>void download()}>
          <Download size={16} aria-hidden="true"/>{exporting?t('Se pregătește lista…','Preparing list…'):t('Descarcă lista CSV','Download list CSV')}
        </button>
      </div>
      {exportFeedback&&<p role="status" className="small">{exportFeedback.error?t('Lista nu a putut fi pregătită. Actualizează și reîncearcă.','The list could not be prepared. Refresh and retry.'):exportFeedback.empty?t('După actualizare, nu mai există deconturi în selecție.','After refreshing, no reports remain in the selection.'):t('Lista a fost pregătită cu date actualizate: ','List prepared with refreshed data: ')+exportFeedback.count+' '+t('deconturi','reports')}</p>}
      {view==='erp'&&<section className="finance-payment-editor">
        <p><strong>{chosen.length}</strong> {t('deconturi selectate pentru export','reports selected for export')}</p>
        <div className="actions" role="group" aria-label={t('Stări ERP','ERP statuses')}>
          <button type="button" className={'secondary '+(filters.state==='READY_FOR_ERP'?'is-current':'')} aria-pressed={filters.state==='READY_FOR_ERP'} disabled={erpBusy} onClick={()=>setFilter('state',filters.state==='READY_FOR_ERP'?'':'READY_FOR_ERP')}>{t('De exportat','To export')} · {erpReady}</button>
          <button type="button" className={'secondary '+(filters.state==='ERP_EXPORTED'?'is-current':'')} aria-pressed={filters.state==='ERP_EXPORTED'} disabled={erpBusy} onClick={()=>setFilter('state',filters.state==='ERP_EXPORTED'?'':'ERP_EXPORTED')}>{t('Exportate · nepostate','Exported · not posted')} · {erpPending}</button>
          <button type="button" className="secondary" onClick={openHistory}>{t('Istoric exporturi','Export history')} · {t('Postate','Posted')} {erpPosted}</button>
          <a className="text-button" href="/api/finance/erp/example.xlsx" title={t('Date sintetice; nu importa în ERP.','Synthetic data; do not import into ERP.')}><FileSpreadsheet size={16} aria-hidden="true"/>{t('Exemplu XLSX de test','Test XLSX example')}</a>
        </div>
        <div className="actions">
          <button type="button" className="secondary" disabled={erpBusy||loading||failed||!exportable.length} onClick={()=>ErpSelection(exportable.map(r=>r.id))}>{t('Selectează toate eligibilele','Select all eligible')}</button>
          <button type="button" className="secondary" disabled={erpBusy||!chosen.length} onClick={()=>ErpSelection([])}>{t('Deselectează toate','Clear selection')}</button>
          <button type="button" className="primary" disabled={erpBusy||loading||failed||!chosen.length||chosen.length>500} onClick={()=>void exportErp()}>{t('Generează exporturile ERP','Generate ERP exports')}</button>
        </div>
        {chosen.length>500&&<p role="alert">{t('Selectează maximum 500 deconturi per operațiune.','Select up to 500 reports per operation.')}</p>}
        {erpError&&<p role="alert" className="issue blocking">{erpError} {t('Verifică lista și istoricul înainte de a reîncerca.','Check the list and history before retrying.')}</p>}
        {erpResult&&<div className="actions"><strong role="status">{erpResult.length} {t('exporturi generate','exports generated')}</strong>
          <button type="button" className="primary" disabled={zipBusy||!erpResult.length} onClick={()=>void downloadZip(erpResult.map(r=>r.batchId))}><Download size={16} aria-hidden="true"/>{zipBusy?t('Se pregătește arhiva…','Preparing archive…'):t('Descarcă toate XLSX (ZIP)','Download all XLSX (ZIP)')}</button>
          <button type="button" className="secondary" onClick={openHistory}>{t('Istoric exporturi','Export history')}</button>
          {erpResult.length===1&&<a className="text-button" href={'/api/batches/'+erpResult[0].batchId+'/xlsx'}>{t('Descarcă XLSX','Download XLSX')} · {erpResult[0].report?.number||t('Decont','Report')}</a>}
        </div>}
      </section>}
      <div className="list-toolbar finance-focus-toolbar">
        <div className="search"><Search size={17} aria-hidden="true"/><input aria-label={t('Caută deconturi','Search reports')} placeholder={t('Număr, angajat, scop, centru de cost…','Number, employee, purpose, cost centre…')} value={filters.q} onChange={e=>setFilter('q',e.target.value)} disabled={exporting||erpBusy}/></div>
        <select aria-label={t('Ordonează deconturile','Sort reports')} value={order} disabled={exporting||erpBusy} onChange={e=>{Order(e.target.value);Page(0);}}>
          <option value="oldest">{t('Cele mai vechi întâi','Oldest first')}</option>
          <option value="recent">{t('Cele mai recente întâi','Newest first')}</option>
          <option value="amount">{t('Sumă descrescător','Amount, high to low')}</option>
        </select>
        <button type="button" className="secondary" disabled={exporting||erpBusy} onClick={()=>{ErpSelection([]);Filters({...emptyFilters});Page(0);Detail(null);ExportFeedback(null);}}>{t('Resetează filtrele','Reset filters')}</button>
      </div>
      <details className="finance-extra-filters">
        <summary ref={advancedFilterSummary}><span>{t('Filtre suplimentare','Additional filters')}</span>{activeAdvancedFilters.length>0&&<span className="lm-active-filter-count">{activeAdvancedFilters.length}</span>}</summary>
        <div className="form-grid finance-workspace-filters">
          <Field name={t('Angajat','Employee')}><select value={filters.employee} disabled={exporting||erpBusy} onChange={e=>setFilter('employee',e.target.value)}>
            <option value="">{t('Toți angajații','All employees')}</option>{employees.map(([id,n])=><option key={String(id)} value={String(id)}>{n}</option>)}
          </select></Field>
          <Field name={t('Tip plată / card','Payment type / card')}><select value={filters.payment} disabled={exporting||erpBusy} onChange={e=>setFilter('payment',e.target.value)}>
            <option value="">{t('Toate','All')}</option><option value="Personal">{t('Plată personală','Personal payment')}</option><option value="CompanyCard">{t('Toate cardurile companiei','All company cards')}</option>
            {cards.map(id=><option key={id} value={'card:'+id}>{cardName(id)}</option>)}
          </select></Field>
          <Field name={t('Stare','Status')}><select value={filters.state} disabled={exporting||erpBusy} onChange={e=>setFilter('state',e.target.value)}>
            <option value="">{t('Toate stările listei','All worklist statuses')}</option>
            {Array.from(new Set(list.filter(r=>financeInView(r,view)).map(r=>r.state))).sort().map(s=><option key={s} value={s}>{financeStateLabel(s,t)}</option>)}
          </select></Field>
          <Field name={t('Perioada de la','Period from')} note={view!=='archive'?t('Disponibilă în arhivă; restanțele active nu sunt ascunse.','Available in the archive; active backlog is not hidden.'):undefined}><input type="date" disabled={view!=='archive'||exporting} value={filters.from} max={filters.to||undefined} onChange={e=>setFilter('from',e.target.value)}/></Field>
          <Field name={t('Perioada până la','Period to')}><input type="date" disabled={exporting||erpBusy} value={filters.to} min={filters.from||undefined} onChange={e=>setFilter('to',e.target.value)}/></Field>
        </div>
      </details>
      {activeAdvancedFilters.length>0&&<div className="lm-finance-filter-chips" role="group" aria-label={t('Filtre suplimentare active','Active additional filters')}>
        {activeAdvancedFilters.map(item=><button type="button" className="lm-filter-chip" key={item.key}
          disabled={exporting||erpBusy}
          aria-label={t('Elimină filtrul','Remove filter')+': '+item.label+' · '+String(item.display)}
          onClick={()=>{setFilter(item.key,'');advancedFilterSummary.current?.focus({preventScroll:true});}}>
          <span>{item.label}: {String(item.display)}</span><X size={16} aria-hidden="true"/>
        </button>)}
      </div>}
      {!valid&&<p className="issue blocking" role="alert">{t('Data de început trebuie să fie înainte de data finală.','The start date must be on or before the end date.')}</p>}
      {rows!==null&&<div className="finance-focus-totals" role="status">
        <span><strong>{selected.length}</strong> {t('deconturi selectate','selected reports')}</span>
        {view==='payment'?<span>{t('Rambursare personală de verificat','Reimbursement to verify')}: <strong>{amount(total.payment)}</strong></span>:
        <><span>{t('Personal','Personal')}: <strong>{amount(total.personal)}</strong></span><span>{t('Card companie','Company card')}: <strong>{amount(total.card)}</strong></span><span>{t('Total','Total')}: <strong>{amount(total.total)}</strong></span></>}
      </div>}
      {rows!==null&&valid&&!selected.length&&<StatePanel
        icon={<Search size={26}/>} tone="info"
        title={t('Nu există deconturi pentru această selecție.','No reports match this selection.')}
        description={t('Modifică filtrele sau alege altă listă Finance.','Change the filters or choose another Finance worklist.')}/>}
      {rows===null&&loading&&<div className="lm-finance-loading" aria-hidden="true"><div/><div/><div/></div>}
      {!!shown.length&&<div className="table-wrap finance-focus-table" role="region" aria-label={name(view)} tabIndex={0}><table className="finance-ledger finance-ledger-compact">
        <thead><tr><th>{t('Decont / angajat','Report / employee')}</th><th>{t('Stare','Status')}</th><th>{view==='archive'?t('Închis / actualizat','Closed / updated'):view==='payment'?t('Postat la','Posted on'):t('Actualizat','Updated')}</th>
          <th className="right">{view==='payment'?t('Rambursare RON','Reimbursement RON'):t('Total RON','Total RON')}</th><th>{t('Acțiuni','Actions')}</th></tr></thead>
        <tbody>{shown.map(r=><Fragment key={r.id}><tr>
          <td>{view==='erp'&&r.state==='READY_FOR_ERP'&&r.canExport===true&&<label className="master-history-toggle"><input type="checkbox" checked={erpSelection.includes(r.id)} disabled={erpBusy} onChange={e=>ErpSelection(old=>e.target.checked?[...old,r.id]:old.filter(id=>id!==r.id))} aria-label={t('Selectează decontul ','Select report ')+r.number}/></label>}<button className="report-link" type="button" onClick={()=>openRow(r)}><strong>{r.number}</strong><small title={r.purpose||t('Decont fără titlu','Untitled report')}>{r.purpose||t('Decont fără titlu','Untitled report')}</small></button><small className="lm-cell-line" title={[r.employeeName,r.employeeWorker].filter(Boolean).join(' · ')}>{r.employeeName||'—'}{r.employeeWorker?' · '+r.employeeWorker:''}</small></td>
          <td><span className={'badge '+String(r.state).toLowerCase()}>{financeStateLabel(r.state,t)}</span>{r.paymentState&&<small className="lm-cell-line" title={paymentStateLabel(r.paymentState,t)}>{paymentStateLabel(r.paymentState,t)}</small>}{r.erpExportedAt&&<small className="lm-cell-line" title={t('Export generat la','Export generated at')+' '+displayDateTime(r.erpExportedAt,t)}>{t('Export','Export')} {date(r.erpExportedAt)}</small>}{view==='erp'&&r.state==='READY_FOR_ERP'&&!r.canExport&&<small className="lm-cell-line" title={t('Necesită alt operator Finance sau verificarea exportului existent.','Requires another Finance operator or review of an existing export.')}>{t('Verificare ERP','ERP review')}</small>}</td>
          <td>{date(view==='archive'?r.closedAt||r.updated:view==='payment'?r.postedAt:r.updated)}</td>
          <td className="right amount">{amount(view==='payment'?r.personal:r.total)}{view!=='payment'&&<small>{paymentType(r)}</small>}</td>
          <td><div className="finance-row-actions lm-icon-actions">
            <button className="icon" type="button" title={t('Deschide','Open')} onClick={()=>openRow(r)} aria-label={t('Deschide decontul ','Open report ')+r.number}><ArrowUpRight size={19} aria-hidden="true"/></button>
            {r.erpBatchId&&<a className="icon" href={'/api/batches/'+r.erpBatchId+'/xlsx'} title={t('Descarcă exportul XLSX','Download XLSX export')} aria-label={t('Descarcă exportul XLSX ','Download XLSX export ')+r.number}><Download size={18} aria-hidden="true"/></a>}
            {r.canEdit&&<button type="button" className="icon" title={t('Editează','Edit')} aria-label={t('Editează decontul ','Edit report ')+r.number} onClick={()=>edit(r.id)}><PencilLine size={18} aria-hidden="true"/></button>}
            <button type="button" className="icon lm-finance-detail-toggle" title={detail===r.id?t('Ascunde detaliile','Hide details'):t('Detalii','Details')} aria-label={detail===r.id?t('Ascunde detaliile','Hide details'):t('Detalii','Details')} aria-expanded={detail===r.id}
              aria-controls={detail===r.id?'finance-row-detail-'+r.id:undefined}
              onClick={()=>Detail(detail===r.id?null:r.id)}><ChevronDown size={18} aria-hidden="true"/></button>
          </div></td>
        </tr>
        {detail===r.id&&<tr className="lm-finance-expanded-row"><td colSpan={5}>
          <div className="finance-row-detail" id={'finance-row-detail-'+r.id}>
            <dl className="lm-finance-detail-grid">
              <div><dt>{t('Scop','Purpose')}</dt><dd>{r.purpose||'—'}</dd></div>
              <div><dt>{t('Următorul pas','Next step')}</dt><dd>{r.paymentState?paymentNextStep(r.paymentState,t):financeNextStep(r.state,t)}</dd></div>
              {view==='erp'&&r.state==='READY_FOR_ERP'&&!r.canExport&&<div><dt>ERP</dt><dd>{t('Necesită alt operator Finance sau verificarea exportului existent.','Requires another Finance operator or review of an existing export.')}</dd></div>}
              <div><dt>{t('Centru de cost','Cost centre')}</dt><dd>{r.costCenter||'—'}</dd></div>
              <div><dt>{t('Bonuri','Receipts')}</dt><dd>{r.receipts??0}</dd></div>
              <div><dt>{t('Personal','Personal')}</dt><dd>{amount(r.personal)}</dd></div>
              <div><dt>{t('Card','Card')}</dt><dd>{amount(r.card)}</dd></div>
              {!!r.cardIds?.length&&<div><dt>{t('Carduri','Cards')}</dt><dd>{r.cardIds.map(cardName).join(', ')}</dd></div>}
              <div><dt>{t('Aprobatori','Approvers')}</dt><dd>{r.approvers?.length?r.approvers.map((a:Any)=>a.name+' ('+(a.approved?t('aprobat','approved'):t('neaprobat','not approved'))+')').join(', '):'—'}</dd></div>
              {r.erpExportedAt&&<div><dt>{t('Export ERP generat la','ERP export generated at')}</dt><dd>{displayDateTime(r.erpExportedAt,t)} · {t('Ciclul','Cycle')} {r.erpCycle}</dd></div>}
              {r.erpFileName&&<div><dt>{t('Fișier ERP','ERP file')}</dt><dd title={r.erpFileName}>{r.erpFileName}</dd></div>}
              {r.erpReference&&<div><dt>{t('Referință ERP','ERP reference')}</dt><dd>{r.erpReference}</dd></div>}
              {r.closedAt&&<div><dt>{t('Închis la','Closed on')}</dt><dd>{displayDateTime(r.closedAt,t)}</dd></div>}
            </dl>
          </div>
        </td></tr>}
        </Fragment>)}</tbody>
      </table></div>}
      {selected.length>pageSize&&<div className="actions finance-pagination"><button type="button" className="secondary" disabled={currentPage===0} onClick={()=>{Page(currentPage-1);Detail(null);}}>{t('Anterior','Previous')}</button>
        <span>{currentPage*pageSize+1}–{Math.min(selected.length,(currentPage+1)*pageSize)} / {selected.length}</span>
        <button type="button" className="secondary" disabled={(currentPage+1)*pageSize>=selected.length} onClick={()=>{Page(currentPage+1);Detail(null);}}>{t('Următor','Next')}</button></div>}
    </div>}
  </section>;
}
