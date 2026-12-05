import { NumericInput } from './components/ui/NumericInput';
import { importErrorMessage, displayDate } from './i18n.mjs';
import { minimum, compare, negate, sub, sum, formatMoney } from './decimal.mjs';
import { useEffect, useRef, useState } from 'react';
import { Upload, CheckCircle2, AlertCircle, RefreshCw, Wallet, FileSpreadsheet, ArrowUpRight } from 'lucide-react';
import { api } from './api';
import { Field, validateFields } from './Fields';
import { ImportProgress } from './ImportProgress';

type Any = Record<string, any>;
const pageSize=40;
const keysByMode:Record<string,string[]>={description:['reference','date','merchant','settledRon'],columns:['reference','date','merchant','amount','currency','settledRon']};
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const aliases:Record<string,string[]>={
  reference:['reference','referinta','referintatranzactie','transactionreference','transactionid','idtranzactie','numarreferinta'],
  date:['date','data','datatranzactiei','transactiondate','bookingdate','datacontabilizarii'],
  merchant:['merchant','description','descriere','detalii','detaliitranzactie','comerciant','transactiondescription','paymentdetails'],
  settledRon:['settledron','sumaron','amountron','debitron','valoareron','sumaefectivaron','bookedron','settlementamount'],
  amount:['amount','originalamount','sumaoriginala','sumavaluta','originalcurrencyamount'],
  currency:['currency','moneda','valuta','originalcurrency','monedaoriginala'],
};
function mapped(headers:string[],prior:Any){
  return Object.fromEntries(Object.keys(aliases).map(k=>[k,headers.includes(prior[k])?prior[k]:headers.find(h=>aliases[k].includes(normalize(h)))||'']));
}
function Pager({page,count,set,t}:{page:number,count:number,set:(n:number)=>void,t:Any['t']}){
  if(count<=pageSize)return null;
  return <div className="actions finance-pagination">
    <button type="button" className="secondary" disabled={page===0} onClick={()=>set(page-1)}>{t('Anterior','Previous')}</button>
    <span>{page*pageSize+1}–{Math.min(count,(page+1)*pageSize)} / {count}</span>
    <button type="button" className="secondary" disabled={(page+1)*pageSize>=count} onClick={()=>set(page+1)}>{t('Următor','Next')}</button>
  </div>;
}

export default function Reconciliation({t,masters,label,run,open}:Any){
  const [data,D]=useState<Any>({transactions:[],matches:[]}),[lines,L]=useState<Any[]>([]),[suggestions,S]=useState<Any[]>([]);
  const [loaded,Loaded]=useState(false),[busy,Busy]=useState(false),[failed,Failed]=useState(false);
  const [importOpen,ImportOpen]=useState(false),[card,C]=useState(''),[csv,Csv]=useState(''),[headers,H]=useState<string[]>([]),[columns,Cols]=useState<Any>({});
  const [mode,Mode]=useState('description'),[numberFormat,NumberFormat]=useState('dot'),[debitNegative,DebitNegative]=useState(true);
  const [principal,Principal]=useState(false),[fileName,FileName]=useState(''),[preview,P]=useState<Any|null>(null),[receipt,Receipt]=useState<Any|null>(null);
  const [filterCard,FilterCard]=useState(''),[from,From]=useState(''),[to,To]=useState(''),[query,Q]=useState(''),[filter,Filter]=useState('unresolved'),[page,Page]=useState(0),[previewPage,PreviewPage]=useState(0);
  const [tx,Tx]=useState(''),[line,Line]=useState(''),[amount,A]=useState(''),[undo,Undo]=useState(''),[undoReason,UndoReason]=useState('');
  const [reviewMessage,ReviewMessage]=useState<number|null>(null);
  const running=useRef(false),allocationRef=useRef<HTMLElement>(null),amountRef=useRef<HTMLInputElement>(null),fileRef=useRef<HTMLInputElement>(null);
  const locale=t('ro-RO','en-GB');
  const ron=(n:unknown)=>formatMoney(n,locale)+' RON';
  const original=(n:unknown,currency:string)=>formatMoney(n,locale,Math.max(2,Math.min(6,(String(n).split('.')[1]||'').replace(/0+$/,'').length)))+' '+currency;
  const cards=masters.filter((m:Any)=>m.kind==='cards');
  const cardLabel=(id:string)=>{const m=cards.find((x:Any)=>x.id===id);if(!m)return id;let last='';try{last=JSON.parse(m.json).lastFour||'';}catch{}return label(m)+(last?' · '+last:'');};
  const load=async()=>{
    try{
      const [d,l,s]=await Promise.all([api('/finance/transactions'),api('/finance/lines'),api('/finance/suggestions')]);
      D(d);L(l);S(s);Loaded(true);Failed(false);
    }catch(e){Failed(true);throw e;}
  };
  useEffect(()=>{run(load);},[]);
  const execute=(work:()=>Promise<void>)=>{
    if(running.current)return;
    running.current=true;Busy(true);
    run(async()=>{try{await work();}finally{running.current=false;Busy(false);}});
  };
  const resetPreview=()=>{P(null);PreviewPage(0);Receipt(null);Principal(false);};
  const setCard=(id:string)=>{
    C(id);Csv('');H([]);Cols({});FileName('');resetPreview();
    if(fileRef.current)fileRef.current.value='';
  };
  const keys=keysByMode[mode];
  const mappedColumns=keys.map(k=>columns[k]||'');
  const mappingReady=keys.every(k=>!!columns[k])&&new Set(mappedColumns).size===keys.length;
  const bank={cardId:card,csv,columns,mode,numberFormat,debitNegative,confirmPrincipal:principal};
  const readFile=(file:File)=>{
    Csv('');H([]);Cols({});resetPreview();FileName(file.name);
    execute(async()=>{
      const form=new FormData();form.append('file',file);
      const result=await api('/finance/transactions/file','POST',form);
      const next=mapped(result.headers,{});
      H(result.headers);Csv(result.csv);Cols(next);
      Mode(next.amount&&next.currency?'columns':'description');
    });
  };
  const check=()=>execute(async()=>{
    P(null);Receipt(null);PreviewPage(0);
    P(await api('/finance/transactions/preview','POST',bank));
  });
  const confirm=()=>execute(async()=>{
    if(!preview||preview.errors?.length||preview.duplicates?.length)return;
    const result=await api('/finance/transactions/import','POST',bank);
    Receipt(result);P(null);Csv('');H([]);Cols({});FileName('');Principal(false);
    FilterCard(card);Filter('unresolved');Page(0);
    if(fileRef.current)fileRef.current.value='';
    await load();
  });
  const matchesByTransaction=new Map<string,Any[]>();
  for(const match of data.matches){const list=matchesByTransaction.get(match.transactionId)||[];list.push(match);matchesByTransaction.set(match.transactionId,list);}
  const bySuggestion=new Map<string,Any>(suggestions.map(s=>[s.transaction.id,s]));
  const ledger=data.transactions.map((transaction:Any)=>{
    const allocations=matchesByTransaction.get(transaction.id)||[];
    const remaining=sub(transaction.amount,sum(allocations.map(m=>m.amount)));
    return {...transaction,allocations,remaining,status:compare(remaining,'0')===0?'matched':allocations.length?'partial':'unmatched'};
  }).sort((a:Any,b:Any)=>String(b.date).localeCompare(String(a.date))||String(a.reference).localeCompare(String(b.reference)));
  const scoped=ledger.filter((r:Any)=>(!filterCard||r.cardId===filterCard)&&(!from||r.date>=from)&&(!to||r.date<=to)&&
    (!query.trim()||[r.reference,r.merchant,cardLabel(r.cardId),...r.allocations.map((m:Any)=>m.reportNumber)].join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
  const resolved=scoped.filter((r:Any)=>r.status==='matched');
  const partial=scoped.filter((r:Any)=>r.status==='partial');
  const unmatched=scoped.filter((r:Any)=>r.status==='unmatched');
  const visible=scoped.filter((r:Any)=>filter==='all'||(filter==='unresolved'?r.status!=='matched':r.status===filter));
  const currentPage=Math.min(page,Math.max(0,Math.ceil(visible.length/pageSize)-1));
  const shown=visible.slice(currentPage*pageSize,(currentPage+1)*pageSize);
  const waitingReceipts=lines.filter(l=>!l.reconciled&&!l.overrideReason&&compare(l.remaining,'0')!==0&&
    (!filterCard||l.data.cardId===filterCard)&&(!from||l.data.date>=from)&&(!to||l.data.date<=to));
  const [receiptPage,ReceiptPage]=useState(0);
  const currentReceiptPage=Math.min(receiptPage,Math.max(0,Math.ceil(waitingReceipts.length/pageSize)-1));
  const activeTransaction=ledger.find((r:Any)=>r.id===tx);
  const selected=lines.find(l=>l.id===line);
  const compatible=lines.filter(l=>l.canMatch!==false&&activeTransaction&&l.data.cardId===activeTransaction.cardId&&l.data.currency===activeTransaction.currency&&
    compare(l.remaining,'0')===compare(activeTransaction.remaining,'0')&&compare(l.remaining,'0')!==0);
  const candidateList=(bySuggestion.get(tx)?.candidates||[]).filter((c:Any)=>compatible.some(l=>l.id===c.id));
  const amountValue=amount.trim();
  const valid=!!selected&&!!activeTransaction&&/^-?\d+(?:\.\d{1,6})?$/.test(amountValue)&&compare(amountValue,'0')!==0&&
    compare(amountValue,'0')===compare(activeTransaction.remaining,'0')&&compare(amountValue,'0')===compare(selected.remaining,'0')&&
    compare(compare(amountValue,'0')<0?negate(amountValue):amountValue,compare(activeTransaction.remaining,'0')<0?negate(activeTransaction.remaining):activeTransaction.remaining)<=0&&
    compare(compare(amountValue,'0')<0?negate(amountValue):amountValue,compare(selected.remaining,'0')<0?negate(selected.remaining):selected.remaining)<=0;
  const selectReceipt=(id:string,transaction:Any=activeTransaction)=>{
    Line(id);const l=lines.find(x=>x.id===id);
    if(!l||!transaction){A('');return;}
    A(compare(transaction.remaining,'0')<0?negate(minimum(negate(transaction.remaining),negate(l.remaining))):minimum(transaction.remaining,l.remaining));
  };
  const review=(transaction:Any)=>{
    Tx(transaction.id);Line('');A('');Undo('');UndoReason('');
    const candidates=(bySuggestion.get(transaction.id)?.candidates||[]).filter((c:Any)=>lines.some(l=>l.id===c.id&&l.canMatch!==false));
    if(candidates.length===1&&compare(candidates[0].amount,transaction.remaining)===0)selectReceipt(candidates[0].id,transaction);
    requestAnimationFrame(()=>allocationRef.current?.scrollIntoView({block:'nearest',behavior:'smooth'}));
  };
  const confirmAllocation=(event:React.MouseEvent<HTMLButtonElement>)=>{
    if(busy||failed)return;
    if(!validateFields(event.currentTarget.closest('section'),[
      {key:'receipt',message:!selected?t('Bon eligibil: selectează bonul.','Eligible receipt: select a receipt.'):''},
      {key:'amount',message:selected&&!valid?t('Sumă alocată în moneda originală: introdu o sumă nenulă, cu același semn și care nu depășește soldul bonului sau al tranzacției.','Amount allocated in original currency: enter a nonzero amount with the same sign that does not exceed the receipt or transaction balance.'):''}
    ])||!selected||!activeTransaction||!valid)return;
    return execute(async()=>{
    const detail=await api('/reports/'+selected.reportId);
    await api('/finance/matches','POST',{reportId:selected.reportId,version:detail.report.version,lineId:selected.id,transactionId:activeTransaction.id,amount:amountValue});
    Tx('');Line('');A('');await load();
  });};
  const autoMatch=()=>execute(async()=>{
    ReviewMessage(null);
    const result=await api('/finance/transactions/auto-match','POST',{cardId:filterCard||null});
    ReviewMessage(result.matched);await load();
  });
  const undoMatch=(event:React.MouseEvent<HTMLButtonElement>,m:Any)=>{
    if(!m.reportId||!m.canUndo||busy||failed)return;
    if(!validateFields(event.currentTarget.closest('.statement-allocation'),[{key:'undoReason',message:undoReason.trim().length<3?t('Motiv anulare: introdu minimum 3 caractere.','Undo reason: enter at least 3 characters.'):''}]))return;
    return execute(async()=>{
    const detail=await api('/reports/'+m.reportId);
    await api('/finance/matches/'+m.id+'/undo','POST',{version:detail.report.version,reason:undoReason.trim()});
    Undo('');UndoReason('');await load();
  });};
  const fieldLabel=(key:string)=>({
    reference:t('Referință unică a tranzacției','Unique transaction reference'),
    date:t('Data tranzacției / contabilizării','Transaction / booking date'),
    merchant:t('Descrierea tranzacției','Transaction description'),
    amount:t('Suma originală','Original amount'),
    currency:t('Moneda originală','Original currency'),
    settledRon:t('Suma efectivă din extras (RON)','Actual booked statement amount (RON)'),
  } as Record<string,string>)[key]||key;
  const statusLabel=(s:string)=>s==='matched'?t('Asociat integral','Fully matched'):s==='partial'?t('Parțial asociat','Partly matched'):t('Fără bon asociat','No receipt matched');
  const tabs=[['unresolved',t('De rezolvat','To resolve'),unmatched.length+partial.length],['all',t('Toate tranzacțiile','All transactions'),scoped.length],['matched',t('Asociate integral','Fully matched'),resolved.length]];
  return <>
    <div className="page-heading"><div><h1>{t('Carduri și tranzacții','Cards and transactions')}</h1>
      <p>{t('Verifică dacă fiecare plată cu cardul companiei are bon. Valoarea debitată în RON, nu cursul estimativ, se folosește pentru ERP după reconcilierea extrasului confirmat.','Check that every company card purchase has a receipt. The actual booked RON, not the estimated FX, is used for ERP after reconciling the confirmed statement.')}</p>
    </div><button type="button" className="primary" disabled={busy} onClick={()=>ImportOpen(!importOpen)} aria-expanded={importOpen}><Upload size={18}/>{importOpen?t('Închide importul','Close import'):t('Importă extras bancar','Import bank statement')}</button></div>
    {importOpen&&<section className="panel lm-data-view" aria-label={t('Import extras bancar','Bank statement import')}>
      <h2>{t('Import extras CSV / XLSX','Import CSV / XLSX statement')}</h2>
      <ImportProgress t={t} step={receipt?3:preview&&!preview.errors?.length&&!preview.duplicates?.length?2:csv?1:0}/>
      <div className="form-grid">
        <Field name={t('Card companie','Company card')}><select value={card} disabled={busy} onChange={e=>setCard(e.target.value)}>
          <option value="">{t('Alege cardul','Choose card')}</option>{cards.filter((m:Any)=>m.active).map((m:Any)=><option key={m.id} value={m.id}>{cardLabel(m.id)}</option>)}
        </select></Field>
        <Field name={t('Selectează extrasul','Browse statement')} note={t('Un singur card; CSV sau XLSX, maximum 5 MB.','One card; CSV or XLSX, up to 5 MB.')}>
          <input ref={fileRef} type="file" accept=".csv,.xlsx" disabled={busy||!card} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)readFile(file);}}/>
        </Field>
      </div>
      <a className="text-button" href="/api/finance/transactions/template/description">{t('Exemplu extras cu suma în descriere','Example statement with amount in description')}</a>
      {fileName&&<p className="small muted">{t('Fișier selectat','Selected file')}: {fileName}</p>}
      {csv&&<>
        <Field name={t('Unde este suma originală?','Where is the original amount?')}><select value={mode} disabled={busy} onChange={e=>{Mode(e.target.value);resetPreview();}}>
          <option value="description">{t('În descriere (sau doar RON)','In the description (or RON only)')}</option>
          <option value="columns">{t('În coloane de sumă și monedă','In separate amount and currency columns')}</option>
        </select></Field>
        <div className="form-grid">{keys.map(k=><Field key={k} name={fieldLabel(k)}>
          <select value={columns[k]||''} disabled={busy} onChange={e=>{Cols({...columns,[k]:e.target.value});resetPreview();}}>
            <option value="">{t('Selectează coloana','Choose column')}</option>{headers.filter(Boolean).map((h,i)=><option key={h+'-'+i} value={h}>{h}</option>)}
          </select>
        </Field>)}</div>
        <div className="form-grid">
          <Field name={t('Separator zecimal al extrasului','Statement decimal separator')}><select value={numberFormat} disabled={busy} onChange={e=>{NumberFormat(e.target.value);resetPreview();}}>
            <option value="dot">1234.56</option><option value="comma">1234,56</option>
          </select></Field>
          <Field name={t('Semnul debitului în extras','Purchase debit sign in statement')}><select value={debitNegative?'negative':'positive'} disabled={busy} onChange={e=>{DebitNegative(e.target.value==='negative');resetPreview();}}>
            <option value="negative">{t('Negativ (−100 RON înseamnă plată)','Negative (−100 RON is a purchase)')}</option><option value="positive">{t('Pozitiv (+100 RON înseamnă plată)','Positive (+100 RON is a purchase)')}</option>
          </select></Field>
        </div>
        <p className="small muted">{t('Exemplu: „Hotel EUR 100,00” și debit 502,37 RON. Suma de asociere este 100 EUR; suma pentru ERP este 502,37 RON.','Example: “Hotel EUR 100.00” and a 502.37 RON debit. Matching uses 100 EUR; ERP uses 502.37 RON.')}</p>
        <button type="button" className="secondary" disabled={busy||!mappingReady} onClick={check}>{busy?t('Se verifică…','Checking…'):t('Verifică importul','Preview import')}</button>
      </>}
      {preview&&<>
        <div className="statement-kpis" role="status">
          <div className="import-count" data-tone="success"><strong>{preview.created}</strong><span>{t('Tranzacții noi','New transactions')}</span></div>
          <div className="import-count" data-tone="neutral"><strong>{preview.unchanged}</strong><span>{t('Deja importate','Already imported')}</span></div>
          <div className="import-count" data-tone={preview.errors.length+preview.duplicates.length?'danger':'neutral'}><strong>{preview.errors.length+preview.duplicates.length}</strong><span>{t('De corectat','To correct')}</span></div>
        </div>
        {!!preview.errors.length&&<div role="alert" className="issue blocking">{preview.errors.slice(0,30).map((e:Any)=><p key={e.row}>{t('Rând','Row')} {e.row}: {importErrorMessage(e,t)}</p>)}{preview.errors.length>30&&<p>{t('Alte erori:','Additional errors:')} {preview.errors.length-30}</p>}</div>}
        {!!preview.duplicates.length&&<p className="issue blocking">{t('Referințe în conflict:','Conflicting references:')} {preview.duplicates.slice(0,30).join(', ')}</p>}
        <div className="table-wrap" role="region" aria-label={t('Previzualizare extras','Statement preview')} tabIndex={0}><table><thead><tr>{[t('Referință / dată','Reference / date'),t('Descriere','Description'),t('Suma originală','Original amount'),t('RON extras','Booked RON')].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{preview.rows.slice(previewPage*pageSize,(previewPage+1)*pageSize).map((r:Any)=><tr key={r.id}><td>{r.reference}<small>{displayDate(r.date,t)}</small></td><td>{r.merchant}</td><td>{original(r.amount,r.currency)}</td><td>{ron(r.settledRon)}</td></tr>)}</tbody></table></div>
        <Pager page={previewPage} count={preview.rows.length} set={PreviewPage} t={t}/>
        {!preview.errors.length&&!preview.duplicates.length&&<>
          {preview.rows.some((r:Any)=>r.currency==='RON'&&compare(r.amount,r.settledRon)!==0)&&<p className="issue warning">{t('Există sume originale RON diferite de debitul bancar. Importă pentru verificare și separă costurile înainte de asociere.','Some original RON amounts differ from booked RON. Import for review and separate charges before matching.')}</p>}
          <label className="finance-payment-check"><input type="checkbox" checked={principal} disabled={busy||preview.rows.some((r:Any)=>r.currency==='RON'&&compare(r.amount,r.settledRon)!==0)} onChange={e=>Principal(e.target.checked)}/>{t('Am verificat cardul, semnul și suma RON aferentă cumpărăturilor. Nu include comisioane sau adaosuri care trebuie contabilizate separat. Asociază automat potrivirile exacte și folosește RON din extras.','I verified the card, debit sign and booked purchase RON. It excludes charges or markup that must be booked separately. Automatically match exact pairs and use statement RON.')}</label>
          {!principal&&<p className="small muted">{t('Fără această confirmare, tranzacțiile noi rămân pentru verificare manuală.','Without this confirmation, new transactions remain for manual review.')}</p>}
          <button type="button" className="primary" disabled={busy||!preview.count} onClick={confirm}>{principal?t('Importă și asociază automat','Import and auto-match'):t('Importă pentru verificare','Import for review')}</button>
        </>}
      </>}
      {receipt&&<div className="success" role="status"><CheckCircle2 size={18}/> {t('Import finalizat','Import completed')}: {receipt.count} {t('noi','new')}, {receipt.unchanged} {t('deja existente','already imported')}, {receipt.matched} {t('asociate automat','automatically matched')}.</div>}
    </section>}
    <section className="panel lm-data-view" aria-label={t('Reconciliere carduri','Card reconciliation')}>
      <div className="section-heading"><h2><Wallet size={22} aria-hidden="true"/> {t('Controlul extraselor','Statement coverage')}</h2>
        <button type="button" className="secondary" disabled={busy||!loaded||failed} onClick={autoMatch}><RefreshCw size={16}/>{t('Asociază potrivirile exacte','Match exact pairs')}</button></div>
      {failed&&<p className="issue blocking" role="alert">{t('Datele nu au putut fi actualizate. Reîncarcă pagina înainte de reconciliere.','Data could not be refreshed. Reload the page before reconciling.')}</p>}
      {reviewMessage!==null&&<p className="success" role="status">{reviewMessage} {t('potriviri exacte asociate.','exact pairs matched.')}</p>}
      <div className="form-grid statement-filters">
        <Field name={t('Filtru card','Filter card')}><select value={filterCard} onChange={e=>{FilterCard(e.target.value);Page(0);}} disabled={busy}><option value="">{t('Toate cardurile','All cards')}</option>{cards.map((m:Any)=><option key={m.id} value={m.id}>{cardLabel(m.id)}</option>)}</select></Field>
        <Field name={t('De la','From')}><input type="date" value={from} disabled={busy} onChange={e=>{From(e.target.value);Page(0);}}/></Field>
        <Field name={t('Până la','To')}><input type="date" value={to} disabled={busy} onChange={e=>{To(e.target.value);Page(0);}}/></Field>
        <Field name={t('Caută referință / descriere','Search reference / description')}><input type="search" value={query} onChange={e=>{Q(e.target.value);Page(0);}}/></Field>
      </div>
      <div className="statement-kpis">
        <div className="import-count" data-tone="success"><CheckCircle2 size={19}/><strong>{loaded?resolved.length:'—'}</strong><span>{t('Asociate integral','Fully matched')}</span></div>
        <div className="import-count" data-tone={partial.length?'warning':'neutral'}><AlertCircle size={19}/><strong>{loaded?partial.length:'—'}</strong><span>{t('Parțial asociate','Partly matched')}</span></div>
        <div className="import-count" data-tone={unmatched.length?'danger':'neutral'}><FileSpreadsheet size={19}/><strong>{loaded?unmatched.length:'—'}</strong><span>{t('Fără bon asociat','No receipt matched')}</span></div>
        <div className="import-count" data-tone="neutral"><Wallet size={19}/><strong>{loaded?waitingReceipts.length:'—'}</strong><span>{t('Bonuri fără asociere completă','Receipts not fully matched')}</span></div>
      </div>
      <p className="small muted">{t('Total net extras pentru filtrele selectate','Net statement total for selected filters')}: <strong>{ron(sum(scoped.map((r:Any)=>r.settledRon)))}</strong> · {t('Tranzacțiile parțiale și ambigue necesită verificare.','Partial and ambiguous transactions need review.')}</p>
      <div className="actions statement-tabs">{tabs.map(([id,text,count])=><button type="button" key={id} className={filter===id?'primary':'secondary'} aria-pressed={filter===id} onClick={()=>{Filter(String(id));Page(0);}}>{text} ({count})</button>)}</div>
      {!loaded&&!failed?<p role="status">{t('Se încarcă extrasul…','Loading statement…')}</p>:!shown.length?<p className="muted">{t('Nu există tranzacții pentru această selecție.','No transactions match this selection.')}</p>:<div className="table-wrap" role="region" aria-label={t('Tranzacții bancare','Bank transactions')} tabIndex={0}>
        <table className="statement-ledger"><thead><tr>{[t('Tranzacție','Transaction'),t('Suma originală','Original amount'),t('RON extras','Booked RON'),t('Stare','Status'),t('Deconturi / acțiune','Reports / action')].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>
          {shown.map((r:Any)=><tr key={r.id}>
            <td><strong>{r.reference}</strong><small>{displayDate(r.date,t)} · {cardLabel(r.cardId)}</small><span className="statement-description">{r.merchant}</span></td>
            <td>{original(r.amount,r.currency)}</td><td><strong>{ron(r.settledRon)}</strong></td>
            <td><span className="statement-status" data-status={r.status}>{statusLabel(r.status)}</span>{r.status!=='matched'&&<small>{t('Rămas','Remaining')}: {original(r.remaining,r.currency)}</small>}</td>
            <td>{r.allocations.map((m:Any)=><div className="statement-allocation" key={m.id}>
              <button type="button" className="text-button" disabled={!m.reportId} onClick={()=>open(m.reportId)}>{m.reportNumber||t('Decont','Report')} {m.position?'/ '+m.position:''}<ArrowUpRight size={14}/></button><small>{ron(m.ron)}</small>
              {m.canUndo&&<button type="button" className="text-button" disabled={busy||failed} onClick={()=>{Undo(undo===m.id?'':m.id);UndoReason('');}}>{t('Anulează asocierea','Undo match')}</button>}
              {undo===m.id&&<><Field validationKey="undoReason" name={t('Motiv anulare','Undo reason')}><input value={undoReason} disabled={busy} onChange={e=>UndoReason(e.target.value)}/></Field><button type="button" className="secondary danger" disabled={busy||failed} onClick={e=>undoMatch(e,m)}>{t('Confirmă anularea','Confirm undo')}</button></>}
            </div>)}
            {r.status!=='matched'&&<button type="button" className="secondary" disabled={busy||failed} onClick={()=>review(r)}>{t('Verifică asocierea','Review match')}</button>}</td>
          </tr>)}
        </tbody></table>
      </div>}
      <Pager page={currentPage} count={visible.length} set={Page} t={t}/>
      {activeTransaction&&<section className="finance-payment-editor" ref={allocationRef} aria-label={t('Verifică și confirmă alocarea','Review and confirm allocation')}>
        <div className="section-heading"><h3>{t('Asociere tranzacție','Match transaction')} · {activeTransaction.reference}</h3><button type="button" className="text-button" disabled={busy} onClick={()=>{Tx('');Line('');A('');}}>{t('Închide','Close')}</button></div>
        <p>{activeTransaction.merchant} · <strong>{original(activeTransaction.remaining,activeTransaction.currency)}</strong> · {ron(activeTransaction.settledRon)}</p>
        {bySuggestion.get(tx)?.ambiguous&&<p className="issue warning">{t('Există mai multe potriviri. Verifică bonul, data și comerciantul; nu se asociază automat.','There are several matches. Verify receipt, date and merchant; no automatic match is made.')}</p>}
        {!!candidateList.length&&<div className="statement-candidates"><strong>{t('Bonuri sugerate','Suggested receipts')}</strong>{candidateList.map((c:Any)=>{const l=compatible.find(x=>x.id===c.id);return <button type="button" key={c.id} className={'secondary '+(line===c.id?'is-current':'')} onClick={()=>{selectReceipt(c.id);amountRef.current?.focus();}} disabled={busy}>
          <span>{l?.reportNumber} · {l?.data.supplier||l?.data.description} · {l?.data.date}</span><strong>{original(c.amount,activeTransaction.currency)}</strong>
        </button>;})}</div>}
        <Field validationKey="receipt" name={t('Bon eligibil','Eligible receipt')}><select value={line} disabled={busy} onChange={e=>selectReceipt(e.target.value)}><option value="">{t('Alege bonul','Choose receipt')}</option>{compatible.map(l=><option key={l.id} value={l.id}>{l.reportNumber} · {l.position}. {l.data.supplier||l.data.description} · {original(l.remaining,l.data.currency)} · {l.data.date}</option>)}</select></Field>
        <Field validationKey="amount" name={t('Sumă alocată în moneda originală','Amount allocated in original currency')}><NumericInput ref={amountRef} value={amount} step="any" disabled={busy} onChange={e=>A(e.target.value)}/></Field>
        <p className="small muted">{t('Suma RON este preluată proporțional din extras; o asociere completă folosește exact principalul bancar.','RON is allocated proportionally from the statement; a complete allocation uses the exact bank principal.')}</p>
        <button type="button" className="primary" disabled={busy||failed} onClick={confirmAllocation}>{t('Confirmă alocarea','Confirm allocation')}</button>
      </section>}
    </section>
    <details className="panel" onToggle={()=>ReceiptPage(0)}><summary><strong>{t('Bonuri fără asociere completă','Receipts not fully matched')} ({waitingReceipts.length})</strong></summary>
      <p className="small muted">{t('Aceste bonuri au nevoie de un extras sau de verificarea unei alocări existente.','These receipts need a statement or review of an existing allocation.')}</p>
      {waitingReceipts.slice(currentReceiptPage*pageSize,(currentReceiptPage+1)*pageSize).map(l=><div className="simple-row" key={l.id}><span><strong>{l.reportNumber} · {l.data.supplier||l.data.description}</strong><small>{l.data.date} · {cardLabel(l.data.cardId)}</small></span><strong>{original(l.remaining,l.data.currency)}</strong><button type="button" className="text-button" onClick={()=>open(l.reportId)}>{t('Deschide decontul','Open report')}</button></div>)}
      <Pager page={currentReceiptPage} count={waitingReceipts.length} set={ReceiptPage} t={t}/>
    </details>
  </>;
}
