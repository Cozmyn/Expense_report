import { displayDateTime } from './i18n.mjs';
import { NativeSelect } from './components/ui/select';
import { WalletCards } from 'lucide-react';
import { CalculationVersions } from './FinanceControls';
import { formatMoney } from './decimal.mjs';
import React, { useEffect, useState } from 'react';
import { api } from './api';
import { useVerifiedRead } from './useVerifiedRead';
import { WorkspaceSearch, WorkspacePager } from './components/ui/WorkspaceListControls';
import { workspacePageWindow, workspaceTextMatches } from './workspaceCatalog.mjs';
import { Field, validateFields } from './Fields';
type Any = Record<string, any>;
export default function FinancialWorkspace({
  report,
  t,
  run,
  refresh,
  finance,
  editable,
  me,
  masters,
  compact = false,
}: Any) {
  const [rows, R] = useState<Any[]>([]);
  const gate=useVerifiedRead();
  const load=()=>gate.read(()=>api(`/reports/${report.id}/financials`),R);
  useEffect(() => {
    run(load);
  }, [report.id, report.version]);
  return (
    <section className="panel" data-ui-workflow="finance-calculation">
      <h2><WalletCards className="lm-workflow-heading-icon" size={22} aria-hidden="true" />{t('Calcul și curs valutar', 'Calculations & exchange rates')}</h2>
      {!compact && <p className="muted">
        {t(
          'Finance verifică sumele finale. Pentru RON nu este necesar un curs valutar. Pentru valută, estimarea în RON este folosită la aprobare; înainte de închiderea decontului Finance confirmă estimarea, suma din bancă (dacă există reconciliere) sau un curs / o sumă justificată. Diferențele de rotunjire nu devin bază TVA 0%.',
          'Finance checks final amounts. RON needs no exchange rate. For foreign currency, approval uses the RON estimate; before completing the report Finance confirms that estimate, the bank amount (if matched), or a documented rate / amount. Rounding differences never become zero-rated VAT base.',
        )}
      </p>}
      {gate.state==='loading'&&<p role="status">{t('Se încarcă calculele…','Loading calculations…')}</p>}
      {gate.state==='failed'&&<div className="issue warning" role="alert">{t('Calculele nu au putut fi citite.','Calculations could not be loaded.')} <button type="button" className="secondary" onClick={()=>run(load)}>{t('Reîncearcă','Retry')}</button></div>}
      {rows.map((row) => (
        <FinancialLine
          key={row.id}
          row={row}
          report={report}
          t={t}
          run={run}
          refresh={refresh}
          editable={finance && editable && !gate.blocked}
        />
      ))}
      {gate.state==='ready'&&!rows.length && (
        <p>
          {t('Adaugă un bon pentru a vedea calculul.', 'Add a receipt to see its calculation.')}
        </p>
      )}
      {finance && !compact && (
        <aside className="finance-settings-notice" aria-label={t('Configurare financiară', 'Finance configuration')}>
          <strong>{t('Reguli aplicate, nu configurare globală', 'Applied rules, not global configuration')}</strong>
          <p className="small muted">
            {t(
              'Aici verifici numai calculele acestui decont. Politicile TVA și regulile valutare globale sunt administrate de Admin.',
              'Review calculations for this report here. Global VAT and currency policies are managed by Admin.',
            )}
          </p>
          <span className="small">{t('Contactează administratorul pentru modificări globale.', 'Contact an administrator for global changes.')}</span>
        </aside>
      )}
    </section>
  );
}
function FinancialLine({ row, report, t, run, refresh, editable }: Any) {
  const [mode, M] = useState('rate'),
    [value, V] = useState(''),
    [reason, Reason] = useState('');
  const p = row.preview;
  const money = (n: any, decimals = 2) =>
    formatMoney(n, t('ro-RO','en-GB'), decimals);
  const acceptSource = (source: string) =>
    run(async () => {
      const proposed = await api(
        `/finance/reports/${report.id}/lines/${row.id}/fx-proposals`,
        'POST',
        {
          version: report.version,
          reason,
          source,
          rate: null,
          ronAmount: null,
          transactionId: source === 'BANK_STATEMENT' ? row.bankMatches[0].transactionId : null,
        },
      );
      await api(`/finance/reports/${report.id}/lines/${row.id}/fx-decisions`, 'POST', {
        version: proposed.report.version,
        reason,
        proposalId: proposed.proposal.id,
      });
      await refresh();
    });
  const send = (action: string, body: Any) =>
    run(async () => {
      await api(`/finance/reports/${report.id}/lines/${row.id}/${action}`, 'POST', {
        version: report.version,
        reason,
        ...body,
      });
      await refresh();
    });
  return (
    <article className="expense">
      <h3>
        {t('Bon', 'Receipt')} {row.position} · {money(p.postingData.amount)} {p.postingData.currency}
      </h3>
      <p className="small muted">{p.postingData.currency === 'RON'
        ? t('Bon în RON: verifică suma și confirmă baza și totalul; nu introduce curs.', 'RON receipt: review amount and confirm base and total; no exchange rate needed.')
        : row.fxDecisionId
          ? t('Cursul / suma finală a fost confirmată. Verifică și confirmă calculul.', 'Final rate / amount is confirmed. Review and confirm the calculation.')
          : t('1. Completează motivul. 2. Alege estimarea, suma din bancă sau propune și aplică valoarea manuală. 3. Confirmă baza și totalul.', '1. Enter a reason. 2. Choose the estimate, bank amount, or propose and apply a manual value. 3. Confirm base and total.')}</p>
      <div className="form-grid">
        <p>
          {t('Estimare aprobată', 'Approval estimate')}
          <br />
          <strong>{money(p.estimatedRon)} RON</strong>
        </p>
        <p>
          {t('Valoare finală', 'Final amount')}
          <br />
          <strong>{money(p.finalRon)} RON</strong>
        </p>
        <p>
          {t('Diferență rotunjire', 'Rounding difference')}
          <br />
          <strong>{money(p.roundingRon)} RON</strong>
        </p>
      </div>
      <p className="small muted">
        {t('Politică TVA', 'VAT policy')}:{' '}
        {p.vatPolicy?.rule?.authority ||
          t('Reguli confirmate de beneficiar', 'Owner-confirmed rules')}
      </p>
      {p.vat && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Cotă', 'Rate')}</th>
                <th>{t('Bază introdusă', 'Entered base')}</th>
                <th>{t('Bază calculată', 'Calculated base')}</th>
                <th>{t('TVA tipărit', 'Printed VAT')}</th>
              </tr>
            </thead>
            <tbody>
              {p.vat.components.map((c: Any, i: number) => (
                <tr key={i}>
                  <td>{c.rateBps / 100}%</td>
                  <td>{c.rawBase == null ? '—' : money(c.rawBase, p.policy.exponent)}</td>
                  <td>{c.roundedBase == null ? '—' : money(c.roundedBase, p.policy.exponent)}</td>
                  <td>{c.paidVat == null ? '—' : money(c.paidVat, p.policy.exponent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {p.issues.map((i: Any, k: number) => (
        <p className={'issue ' + (i.blocking ? 'blocking' : 'warning')} key={k}>
          {t(i.ro, i.en)}
        </p>
      ))}
      {editable && (
        <>
          <Field name={t('Motiv verificare', 'Review reason')}>
            <input value={reason} minLength={3} onChange={(e) => Reason(e.target.value)} />
          </Field>
          {p.postingData.currency !== 'RON' && (
            <div className="actions">
              <button
                className="secondary"
                disabled={reason.trim().length < 3}
                onClick={() => acceptSource('ESTIMATE')}
              >
                {t('Confirmă estimarea RON', 'Confirm RON estimate')}
              </button>
              {row.bankMatches.length > 0 && (
                <button
                  className="secondary"
                  disabled={reason.trim().length < 3}
                  onClick={() => acceptSource('BANK_STATEMENT')}
                >
                  {t('Confirmă suma din bancă', 'Confirm bank amount')}
                </button>
              )}
            </div>
          )}
          {p.postingData.currency !== 'RON' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send('fx-proposals', {
                  source: 'MANUAL',
                  rate: mode === 'rate' ? value : null,
                  ronAmount: mode === 'ron' ? value : null,
                  transactionId: null,
                });
              }}
            >
              <div className="form-grid">
                <Field name={t('Mod ajustare', 'Adjustment method')}>
                  <NativeSelect value={mode} onChange={(e) => M(e.target.value)}>
                    <option value="rate">{t('Curs RON', 'RON rate')}</option>
                    <option value="ron">{t('Sumă finală RON', 'Final RON amount')}</option>
                  </NativeSelect>
                </Field>
                <Field
                  name={
                    mode === 'rate'
                      ? t('Curs propus', 'Proposed rate')
                      : t('Sumă propusă RON', 'Proposed RON amount')
                  }
                >
                  <input
                    type="number"
                    step="any"
                    required
                    value={value}
                    onChange={(e) => V(e.target.value)}
                  />
                </Field>
              </div>
              <button className="secondary" disabled={reason.trim().length < 3}>
                {t('Propune ajustarea', 'Propose adjustment')}
              </button>
            </form>
          )}
          {row.proposals.map((proposal: Any) => (
            <div className="simple-row" key={proposal.id}>
              <span>
                {proposal.rate
                  ? `${t('Curs', 'Rate')}: ${proposal.rate}`
                  : `RON: ${proposal.ronAmount}`}{' '}
                · {proposal.reason}
              </span>
              <button
                className="secondary"
                disabled={
                  reason.trim().length < 3 ||
                  row.decisions.some((d: Any) => d.proposalId === proposal.id)
                }
                onClick={() => send('fx-decisions', { proposalId: proposal.id })}
              >
                {t('Aplică valoarea Finance', 'Apply Finance amount')}
              </button>
            </div>
          ))}
          <button
            className="primary"
            disabled={reason.trim().length < 3 || p.issues.some((i: Any) => i.blocking)}
            onClick={() => send('verify-financials', { exceptionPolicy: null })}
          >
            {t('Confirmă baza și totalul', 'Confirm base & total')}
          </button>
        </>
      )}
      <CalculationVersions report={report} line={row} t={t} run={run} />
      <section>
        <h4>
          {t('Istoric calcul și FX', 'Calculation & FX history')} (
          {row.calculations.length + row.decisions.length})
        </h4>
        {row.decisions.map((d: Any) => (
          <p key={d.id}>
            {displayDateTime(d.at,t)} · {d.actor} · {money(d.finalRon)} RON · {d.reason}
          </p>
        ))}
        {row.calculations.map((c: Any) => (
          <p key={c.id}>
            {displayDateTime(c.at,t)} · {c.actor} · <code>{c.outputHash}</code>
          </p>
        ))}
        {!row.calculations.length && !row.decisions.length && (
          <p>{t('Încă nu există confirmări Finance.', 'No Finance confirmations yet.')}</p>
        )}
      </section>
    </article>
  );
}

export function CurrencySettings({ t, run, refresh = async () => {} }: Any) {
  const [policies, P] = useState<Any[]>([]);
  const [form, F] = useState<Any>({
    currency: 'EUR',
    from: new Date().toISOString().slice(0, 10),
    exponent: 2,
    rateDecimals: 6,
    rounding: 0,
    roundingToleranceRon: '2',
    estimateRate: '',
    reason: '',
  });
  const gate=useVerifiedRead();
  const [query,Query]=useState(''),[page,Page]=useState(0),[notice,Notice]=useState('');
  const load=()=>gate.read(()=>api('/finance/currency-policies'),P);
  const result=workspacePageWindow(policies.filter(p=>workspaceTextMatches([p.currency,p.reason,p.version],query)),page);
  useEffect(() => {
    run(load);
  }, []);
  const set = (key: string, value: any) => F({ ...form, [key]: value });
  return (
    <section>
      <h4>
        {t('Administrare monede și rotunjire', 'Currency & rounding administration')}
      </h4>
      <p>
        {t(
          'Versiunile sunt păstrate în istoric. Data de valabilitate controlează politica de calcul; noul curs estimativ se aplică la completările următoare, fără a rescrie estimările aprobate. Toleranța maximă este 2 RON.',
          'Versions are retained. The effective date controls calculation policy; the new estimated rate applies to subsequent entries without rewriting approved estimates. Maximum tolerance is RON 2.',
        )}
      </p>
      <div className="actions"><button type="button" className="secondary" disabled={gate.saving||gate.state==='loading'} onClick={()=>run(load)}>{t('Actualizează versiunile','Refresh versions')}</button></div>
      {gate.state==='loading'&&<p role="status">{t('Se încarcă versiunile…','Loading versions…')}</p>}
      {gate.state==='failed'&&<p role="alert" className="issue warning">{t('Versiunile nu au putut fi verificate. Salvarea este blocată.','Versions could not be verified. Saving is blocked.')}</p>}
      {notice&&<p role="status">{notice}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if(!validateFields(e.currentTarget,[{key:'reason',message:form.reason.trim().length<3?t('Motiv: introdu minimum 3 caractere.','Reason: enter at least 3 characters.'):''}]))return;
          run(()=>gate.write(async () => {
            await api('/finance/currency-policies', 'POST', {
              currency: form.currency,
              from: form.from,
              reason: form.reason,
              policy: {
                exponent: Number(form.exponent),
                rateDecimals: Number(form.rateDecimals),
                rounding: Number(form.rounding),
                roundingToleranceRon: form.roundingToleranceRon,
                estimateRate: form.estimateRate || null,
              },
            });
            Notice(t('Versiune salvată.','Version saved.'));F(v=>({...v,reason:''}));Query(form.currency);Page(0);
            await load();
            await refresh();
          }));
        }}
      >
        <div className="form-grid">
          <Field name={t('Monedă', 'Currency')}>
            <input
              required
              pattern="[A-Z]{3}"
              maxLength={3}
              value={form.currency}
              onChange={(e) => set('currency', e.target.value.toUpperCase())}
            />
          </Field>
          <Field name={t('Valabil din', 'Effective from')}>
            <input
              type="date"
              required
              value={form.from}
              onChange={(e) => set('from', e.target.value)}
            />
          </Field>
          <Field name={t('Zecimale sume', 'Amount decimals')}>
            <input
              type="number"
              min="0"
              max="6"
              required
              value={form.exponent}
              onChange={(e) => set('exponent', e.target.value)}
            />
          </Field>
          <Field name={t('Zecimale curs', 'Rate decimals')}>
            <input
              type="number"
              min="0"
              max="12"
              required
              value={form.rateDecimals}
              onChange={(e) => set('rateDecimals', e.target.value)}
            />
          </Field>
          <Field name={t('Metodă rotunjire', 'Rounding method')}>
            <NativeSelect value={form.rounding} onChange={(e) => set('rounding', e.target.value)}>
              <option value="0">{t('Jumătate: departe de zero', 'Half away from zero')}</option>
              <option value="1">{t('Jumătate: către par', 'Half to even')}</option>
            </NativeSelect>
          </Field>
          <Field name={t('Toleranță RON', 'RON tolerance')}>
            <input
              required
              type="number"
              step="0.01"
              min="0"
              max="2"
              value={form.roundingToleranceRon}
              onChange={(e) => set('roundingToleranceRon', e.target.value)}
            />
          </Field>
          <Field name={t('Curs estimativ RON', 'Estimated RON rate')}>
            <input
              type="number"
              step="any"
              min="0.000000000001"
              value={form.estimateRate}
              onChange={(e) => set('estimateRate', e.target.value)}
            />
          </Field>
          <Field validationKey="reason" name={t('Motiv', 'Reason')}>
            <input
              required
              minLength={3}
              value={form.reason}
              onChange={(e) => set('reason', e.target.value)}
            />
          </Field>
        </div>
        <button className="primary" disabled={gate.blocked}>{t('Salvează versiunea', 'Save version')}</button>
      </form>
      <h3>{t('Istoric versiuni','Version history')}</h3>
      <WorkspaceSearch t={t} label={t('Caută monedă sau motiv','Search currency or reason')} value={query} onChange={(v:string)=>{Query(v);Page(0);}}/>
      <div className="queue">
        {gate.state==='ready'&&!result.total&&<p className="muted">{t('Nicio versiune în selecția curentă.','No versions in the current selection.')}</p>}
        {result.rows.map((p) => (
          <div className="simple-row" key={p.id}>
            <strong>
              {p.currency} · v{p.version}
            </strong>
            <span>
              {p.from} · {p.reason}
            </span>
          </div>
        ))}
      </div>
      <WorkspacePager t={t} window={result} label={t('versiuni','versions')} onPage={Page}/>
    </section>
  );
}
