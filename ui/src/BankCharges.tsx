import { numericTextError } from './numericText.mjs';
import { NumericInput } from './components/ui/NumericInput';
import React, { useEffect, useRef, useState } from 'react';
import { WorkspaceSearch, WorkspacePager } from './components/ui/WorkspaceListControls';
import { workspacePageWindow, workspaceTextMatches } from './workspaceCatalog.mjs';
import { api } from './api';
import { Field, validateFields } from './Fields';
import { add, sub, formatMoney } from './decimal.mjs';
type Any = Record<string, any>;
export default function BankCharges({ t, run, masters, refresh }: Any) {
  const [transactions, T] = useState<Any[]>([]),
    [lines, L] = useState<Any[]>([]),
    [history, H] = useState<Any[]>([]),
    [revocations, RV] = useState<Any[]>([]),
    [tx, Tx] = useState(''),
    [report, R] = useState<Any | null>(null),
    [form, F] = useState<Any>({
      reportId: '',
      kind: 'SEPARATE_CHARGES',
      principalRon: '',
      feeRon: '0',
      markupRon: '0',
      evidenceId: '',
      category: '',
      costCenter: '',
      reason: '',
    });
  const [query,Query]=useState(''),[page,Page]=useState(0),[saving,Saving]=useState(false);
  const [transactionQuery,TransactionQuery]=useState(''),[loaded,Loaded]=useState(false),[failed,Failed]=useState(false),[reading,Reading]=useState(false);
  const [feedback,Feedback]=useState(''),[undoTarget,UndoTarget]=useState<Any|null>(null),[undoReason,UndoReason]=useState('');
  const reportSequence=useRef(0),locked=useRef(false);
  const load=async()=>{
    Reading(true);Failed(false);
    try{
      const [bank,receiptRows,classification]=await Promise.all([api('/finance/transactions'),api('/finance/lines'),api('/finance/bank-treatments')]);
      if(!Array.isArray(bank.transactions)||!Array.isArray(receiptRows)||!Array.isArray(classification.treatments)||!Array.isArray(classification.revocations))throw Error(t('Date bancare invalide.','Invalid bank data.'));
      T(bank.transactions);L(receiptRows);H(classification.treatments);RV(classification.revocations);Loaded(true);
    }catch(error){Failed(true);throw error;}finally{Reading(false);}
  };
  const blocked=saving||reading||failed||!loaded;
  useEffect(() => {
    run(load);
  }, []);
  const set = (key: string, value: any) => F(old=>({...old,[key]:value}));
  const visibleTransactions=transactions.filter(x=>x.id===tx||workspaceTextMatches([x.reference,x.merchant,x.date,x.settledRon,x.currency],transactionQuery));
  const transaction = transactions.find((x) => x.id === tx);
  const reports = Array.from(
    new Map(
      lines
        .filter(
          (l) =>
            ['FINANCE_REVIEW', 'READY_FOR_ERP', 'PENDING_VENDOR', 'PENDING_CARD_MATCH'].includes(
              l.state,
            ) &&
            (!transaction || l.data.cardId === transaction.cardId),
        )
        .map((l) => [l.reportId, l]),
    ).values(),
  );
  const historyWindow=workspacePageWindow(history.filter(h=>workspaceTextMatches([transactions.find(x=>x.id===h.transactionId)?.reference,h.reason,h.actor,h.kind],query)),page);
  const resetSelection=()=>{
    reportSequence.current++;Tx('');R(null);
    F({reportId:'',kind:'SEPARATE_CHARGES',principalRon:'',feeRon:'0',markupRon:'0',evidenceId:'',category:'',costCenter:'',reason:''});
  };
  const execute=async(work:()=>Promise<unknown>,after:()=>void,message:string)=>{
    if(blocked||locked.current)return;
    locked.current=true;Saving(true);Feedback('');
    try{await run(async()=>{
      await work();
      after();Feedback(message);
      // A committed classification/undo is not repeated on a failed refresh.
      await load();await refresh();
    });}finally{locked.current=false;Saving(false);}
  };
  const save=(event:React.MouseEvent<HTMLButtonElement>)=>{
    if(blocked||undoTarget)return;
    if(!validateFields(event.currentTarget.closest('fieldset'),[
      {key:'tx',message:!tx?t('Tranzacție de clasificat: selectează tranzacția.','Transaction to classify: select a transaction.'):''},
      {key:'reportId',message:!report||report.id!==form.reportId?t('Decont pentru costuri: selectează un decont și așteaptă încărcarea lui.','Report for charges: select a report and wait for it to load.'):''},
      {key:'evidenceId',message:!form.evidenceId?t('Extras justificativ: selectează documentul scanat și verificat.','Supporting statement: select the scanned and checked document.'):''},
      ...['principalRon','feeRon','markupRon'].map(key=>({key,message:numericTextError(form[key],{step:'0.01',required:true})!==null?t('Introdu o sumă validă, cu punct pentru zecimale (ex. 12.50).','Enter a valid amount using a decimal point (e.g. 12.50).'):''})),
      {key:'reason',message:form.reason.trim().length<3?t('Motiv clasificare: introdu minimum 3 caractere.','Classification reason: enter at least 3 characters.'):''}
    ])||!report||report.id!==form.reportId||!tx||!form.evidenceId)return;
    void execute(()=>api('/finance/transactions/'+tx+'/treatment','POST',{...form,reason:form.reason.trim(),version:report.version}),
      resetSelection,t('Clasificarea a fost salvată.','Classification saved.'));
  };
  const undo=(event:React.MouseEvent<HTMLButtonElement>)=>{
    if(!undoTarget||blocked)return;
    if(!validateFields(event.currentTarget.closest('section'),[{key:'undoReason',message:undoReason.trim().length<3?t('Motiv anulare clasificare: introdu minimum 3 caractere.','Classification reversal reason: enter at least 3 characters.'):''}]))return;
    const h=undoTarget;
    void execute(async()=>{
      const current=(await api('/reports/'+h.reportId)).report;
      await api('/finance/bank-treatments/'+h.id+'/undo','POST',{version:current.version,reason:undoReason.trim()});
    },()=>{UndoTarget(null);UndoReason('');resetSelection();},t('Anularea a fost înregistrată.','Reversal recorded.'));
  };
  return (
    <section className="panel lm-data-view">
      <h4>{t('Principal, comisioane și adaos FX', 'Principal, fees & FX markup')}</h4>
      <p>
        {t(
          'Separă costurile extrasului înainte de alocare. Principalul se folosește la FX; comisioanele și adaosul devin cheltuieli RON distincte, legate de extras.',
          'Separate statement costs before allocation. Principal is used for FX; fees and markup become separate RON expenses linked to the statement.',
        )}
      </p>
      {feedback&&<p role="status" className="success">{feedback}</p>}
      {failed&&<p role="alert" className="issue warning">{t('Datele bancare nu au putut fi recitite. Modificările sunt blocate.','Bank data could not be refreshed. Changes are blocked.')}</p>}
      {reading&&<p role="status">{t('Se citesc tranzacțiile și clasificările…','Reading transactions and classifications…')}</p>}
      <button type="button" className="secondary" disabled={saving||reading} onClick={()=>run(load)}>{t('Actualizează datele bancare','Refresh bank data')}</button>
      <fieldset className="lm-operation-fieldset" disabled={blocked||!!undoTarget}>
      <WorkspaceSearch t={t} label={t('Caută tranzacție, comerciant sau sumă','Search transaction, merchant or amount')} value={transactionQuery} onChange={TransactionQuery} disabled={blocked||!!undoTarget}/>
      <div className="form-grid">
        <Field validationKey="tx" name={t('Tranzacție de clasificat', 'Transaction to classify')}>
          <select
            value={tx}
            onChange={(e) => {
              reportSequence.current++;
              Tx(e.target.value);
              const selected = transactions.find((x) => x.id === e.target.value);
              F({
                reportId: '',
                kind:'SEPARATE_CHARGES',
                principalRon: selected?.settledRon || '',
                feeRon: '0',
                markupRon: '0',
                evidenceId: '',category:'',costCenter:'',reason:'',
              });
              R(null);
            }}
          >
            <option value="">{t('Selectează', 'Select')}</option>
            {visibleTransactions.map((x) => (
              <option value={x.id} key={x.id}>
                {x.reference} · {formatMoney(x.settledRon,t('ro-RO','en-GB'))} RON
              </option>
            ))}
          </select>
        </Field>
        <Field validationKey="reportId" name={t('Decont pentru costuri', 'Report for charges')}>
          <select
            value={form.reportId}
            onChange={(e) => {
              const id=e.target.value,seq=++reportSequence.current;
              F(old=>({...old,reportId:id,evidenceId:'',reason:''}));R(null);
              if(id)run(async()=>{const next=(await api('/reports/'+id)).report;if(seq===reportSequence.current)R(next);});
            }}
          >
            <option value="">{t('Selectează', 'Select')}</option>
            {reports.map((l: Any) => (
              <option key={l.reportId} value={l.reportId}>
                {l.reportNumber}
              </option>
            ))}
          </select>
        </Field>
        <Field name={t('Tratament extras', 'Statement treatment')}>
          <select value={form.kind} onChange={(e) => set('kind', e.target.value)}>
            <option value="SEPARATE_CHARGES">{t('Costuri separate', 'Separate charges')}</option>
            <option value="NORMAL">
              {t('Fără costuri suplimentare', 'No additional charges')}
            </option>
            <option value="REVERSAL">
              {t('Sumă negativă / reversare', 'Negative amount / reversal')}
            </option>
          </select>
        </Field>
        {[
          ['principalRon', t('Principal RON', 'Principal RON')],
          ['feeRon', t('Comision RON', 'Fee RON')],
          ['markupRon', t('Adaos FX RON', 'FX markup RON')],
        ].map(([key, name]) => (
          <Field validationKey={key} name={name} key={key}>
            <NumericInput
              step="0.01"
              value={form[key]}
              onChange={(e) => set(key, e.target.value)}
            />
          </Field>
        ))}
        <Field validationKey="evidenceId" name={t('Extras justificativ', 'Supporting statement')}>
          <select value={form.evidenceId} onChange={(e) => set('evidenceId', e.target.value)}>
            <option value="">{t('Selectează fișierul scanat', 'Select scanned file')}</option>
            {[
              ...(report?.attachments || []),
              ...(report?.lines || []).flatMap((l: Any) => l.evidence),
            ]
              .filter((a: Any) => a.scan === 'Clean')
              .map((a: Any) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </Field>
        <Field name={t('Categorie costuri bancare', 'Bank-charge category')}>
          <select value={form.category} onChange={(e) => set('category', e.target.value)}>
            <option value="">{t('Selectează', 'Select')}</option>
            {masters
              .filter((m: Any) => m.kind === 'expenseTypes' && m.active)
              .map((m: Any) => (
                <option key={m.id} value={m.code}>
                  {t(m.nameRo, m.nameEn)}
                </option>
              ))}
          </select>
        </Field>
        <Field name={t('Centru costuri bancare', 'Bank-charge cost centre')}>
          <select value={form.costCenter} onChange={(e) => set('costCenter', e.target.value)}>
            <option value="">{t('Selectează', 'Select')}</option>
            {masters
              .filter((m: Any) => m.kind === 'costCenters' && m.active)
              .map((m: Any) => (
                <option key={m.id} value={m.code}>
                  {t(m.nameRo, m.nameEn)}
                </option>
              ))}
          </select>
        </Field>
        <Field validationKey="reason" name={t('Motiv clasificare', 'Classification reason')}>
          <input value={form.reason} onChange={(e) => set('reason', e.target.value)} />
        </Field>
      </div>
      <div className="actions">
        <button
          className="secondary"
          disabled={!transaction}
          onClick={() =>
            set(
              'principalRon',
              sub(transaction!.settledRon, add(form.feeRon || '0', form.markupRon || '0')),
            )
          }
        >
          {t('Recompune principalul', 'Reconcile principal')}
        </button>
        <button
          className="primary"
          disabled={blocked||!!undoTarget}
          onClick={save}
        >
          {t('Confirmă clasificarea', 'Confirm classification')}
        </button>
      </div>
      </fieldset>
      <p>
        {t(
          'Atașează extrasul unui bon sau documentelor decontului, apoi selectează-l aici după scanare.',
          'Attach the statement to a receipt or report documents, then select it here after scanning.',
        )}
      </p>
      <h2>{t('Istoricul clasificărilor','Classification history')}</h2>
      <WorkspaceSearch t={t} label={t('Caută referință, motiv sau operator','Search reference, reason or operator')} value={query} onChange={(v:string)=>{Query(v);Page(0);}}/>
      {undoTarget&&<section className="lm-final-confirm" aria-label={t('Anularea clasificării selectate','Undo selected classification')}>
        <h3>{t('Confirmă anularea','Confirm reversal')}</h3>
        <p><strong>{transactions.find(x=>x.id===undoTarget.transactionId)?.reference||undoTarget.transactionId}</strong> · {formatMoney(undoTarget.principalRon,t('ro-RO','en-GB'))} RON</p>
        <Field validationKey="undoReason" name={t('Motiv anulare clasificare','Classification reversal reason')}><input value={undoReason} disabled={blocked} onChange={e=>UndoReason(e.target.value)}/></Field>
        <div className="actions"><button type="button" className="secondary danger" disabled={blocked} onClick={undo}>{t('Confirmă anularea clasificării','Confirm undo classification')}</button>
          <button type="button" className="secondary" disabled={saving} onClick={()=>{UndoTarget(null);UndoReason('');}}>{t('Anulează','Cancel')}</button></div>
      </section>}
      {historyWindow.rows.map((h) => (
        <div className="expense" key={h.id}>
          <strong>{transactions.find((x) => x.id === h.transactionId)?.reference}</strong>
          <p>
            {t('Principal / comision / adaos', 'Principal / fee / markup')}:{' '}
            {formatMoney(h.principalRon,t('ro-RO','en-GB'))} / {formatMoney(h.feeRon,t('ro-RO','en-GB'))} / {formatMoney(h.markupRon,t('ro-RO','en-GB'))} RON
          </p>
          <p>
            {h.reason} · {h.actor}
          </p>
          {revocations.some((r: Any) => r.treatmentId === h.id) ? (
            <p>{t('Anulată — păstrată în istoric', 'Undone — retained in history')}</p>
          ) : (
            <button
              className="secondary danger"
              disabled={blocked||!!undoTarget}
              onClick={()=>{UndoTarget(h);UndoReason('');}}
            >
              {t('Anulează clasificarea', 'Undo classification')}
            </button>
          )}
        </div>
      ))}
      {loaded&&!historyWindow.total&&<p className="muted">{t('Nicio clasificare în această selecție.','No classifications in this selection.')}</p>}
      <WorkspacePager t={t} window={historyWindow} label={t('clasificări','classifications')} onPage={Page}/>
    </section>
  );
}
