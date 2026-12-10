import { NumericInput } from './components/ui/NumericInput';
import { WorkspaceSearch, WorkspacePager } from './components/ui/WorkspaceListControls';
import { workspacePageWindow, workspaceTextMatches } from './workspaceCatalog.mjs';
import { displayDateTime, displayDate, uiLabel } from './i18n.mjs';
import React, { useEffect, useRef, useState } from 'react';
import { useVerifiedRead } from './useVerifiedRead';
import { api } from './api';
import { Field, validateFields } from './Fields';
import { formatMoney, formatOriginal, parseFinancialJson } from './decimal.mjs';
import DocumentViewer from './DocumentViewer';
type Any = Record<string, any>;
const day = () => new Date().toISOString().slice(0, 10);
const money = (v: unknown) =>
  formatMoney(v, localStorage.getItem('decont.language') === 'en' ? 'en-GB' : 'ro-RO');
export function VehicleSettings({ t, run, refresh }: Any) {
  const [data, D] = useState<Any | null>(null),
    [percentage, P] = useState('50'),
    [from, F] = useState(day()),
    [reason, R] = useState(''),
    [codes, C] = useState<Any>({});
  const gate=useVerifiedRead();
  const [page,Page]=useState(0),[notice,Notice]=useState('');
  const result=workspacePageWindow((data?.versions||[]) as Any[],page);
  const load=()=>gate.read(()=>api('/finance/vehicle-deductibility'),next=>{
    D(next);
    if (!data) {
      const current = next.versions.find(
        (v: Any) => v.active && v.from <= day() && (!v.to || v.to >= day()),
      );
      if (current) {
        const settings = parseFinancialJson(current.json);
        P(String(settings.percentage));
        C(Object.fromEntries(Object.entries(settings).filter(([key]) => key.endsWith('Code'))));
      }
    }
  });
  useEffect(() => {
    run(load);
  }, []);
  return (
    <section data-ui-workflow="vehicle-settings">
      <h4>{t('Deductibilitate auto', 'Vehicle deductibility')}</h4>
      <p>
        {t(
          'Implicit 50% pentru cheltuielile auto, indiferent de metoda de plată. O versiune nouă păstrează istoricul și cere reverificarea Finance a calculelor afectate.',
          'Default 50% for vehicle expenses, regardless of payment method. A new version preserves history and requires affected calculations to be reviewed by Finance.',
        )}
      </p>
      <div className="actions"><button type="button" className="secondary" disabled={gate.saving||gate.state==='loading'} onClick={()=>run(load)}>{t('Actualizează politica auto','Refresh vehicle policy')}</button></div>
      {gate.state==='failed'&&<p role="alert" className="issue warning">{t('Politica nu a putut fi verificată. Salvarea este blocată.','Policy could not be verified. Saving is blocked.')}</p>}
      {notice&&<p role="status">{notice}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if(!validateFields(e.currentTarget,[{key:'reason',message:reason.trim().length<3?t('Motiv schimbare procent: introdu minimum 3 caractere.','Percentage change reason: enter at least 3 characters.'):''}]))return;
          run(()=>gate.write(async () => {
            await api('/finance/vehicle-deductibility', 'POST', {
              percentage,
              from,
              reason,
              taxCodes: codes,
            });
            R('');Notice(t('Versiune salvată.','Version saved.'));Page(0);
            await load();
            await refresh();
          }));
        }}
      >
        <div className="form-grid">
          <Field name={t('Procent deductibil auto', 'Vehicle deductible percentage')}>
            <NumericInput
              min="0"
              max="100"
              step="0.01"
              required
              value={percentage}
              onChange={(e) => P(e.target.value)}
            />
          </Field>
          <Field name={t('Se aplică din', 'Applies from')}>
            <input type="date" required value={from} onChange={(e) => F(e.target.value)} />
          </Field>
        </div>
        {Number(percentage) !== 50 && (
          <>
            <p className="issue warning">
              {t(
                'Pentru un alt procent, introdu codurile contabile corespunzătoare cotelor folosite. Lipsa lor blochează exportul; codurile de 50% nu se reutilizează automat.',
                'For a different percentage, enter the accounting codes for the rates used. Missing codes block export; 50% codes are not reused automatically.',
              )}
            </p>
            <div className="form-grid">
              {[11, 21].flatMap((rate) =>
                ['deductible', 'nonDeductible'].map((kind) => {
                  const key = kind + rate + 'Code';
                  return (
                    <Field
                      key={key}
                      name={
                        kind === 'deductible'
                          ? t(
                              'Cod deductibil — TVA ' + rate + '%',
                              'Deductible code — VAT ' + rate + '%',
                            )
                          : t(
                              'Cod nedeductibil — TVA ' + rate + '%',
                              'Non-deductible code — VAT ' + rate + '%',
                            )
                      }
                    >
                      <input
                        maxLength={80}
                        value={codes[key] || ''}
                        onChange={(e) => C({ ...codes, [key]: e.target.value })}
                      />
                    </Field>
                  );
                }),
              )}
            </div>
          </>
        )}
        <Field validationKey="reason" name={t('Motiv schimbare procent', 'Percentage change reason')}>
          <input required minLength={3} value={reason} onChange={(e) => R(e.target.value)} />
        </Field>
        <button className="primary" disabled={gate.blocked||!data}>
          {t('Salvează procentul auto', 'Save vehicle percentage')}
        </button>
      </form>
      <h3>{t('Istoricul procentelor', 'Percentage history')}</h3>
      {!data ? (
        <p role="status">{gate.state==='failed'?t('Date indisponibile.','Data unavailable.'):t('Se încarcă…','Loading…')}</p>
      ) : !data.versions.length ? (
        <p>{t('Se aplică procentul implicit de 50%.', 'The default 50% applies.')}</p>
      ) : (
        result.rows.map((v: Any) => {
          const d = parseFinancialJson(v.json);
          return (
            <div className="simple-row" key={v.id}>
              <strong>{formatOriginal(d.percentage,t('ro-RO','en-GB'))}%</strong>
              <span>
                {t('Din', 'From')} {displayDate(v.from,t)} ·{' '}
                {t('Versiunea', 'Version')} {d.version || '—'}
              </span>
            </div>
          );
        })
      )}
      <WorkspacePager t={t} window={result} label={t('versiuni','versions')} onPage={Page}/>
    </section>
  );
}

const strategies: Record<string, [string, string]> = {
  FOREIGN_CAR: ['Auto — străinătate', 'Vehicle — foreign'],
  FOREIGN_STANDARD: ['Străinătate', 'Foreign'],
  RO_NO_CUI: ['România fără CUI companie', 'Romania without company VAT ID'],
  RO_CUI_CAR: ['Auto — România cu CUI', 'Vehicle — Romania with VAT ID'],
  RO_CUI_STANDARD: ['România cu CUI', 'Romania with VAT ID'],
};
function TraceLines({ lines, t, onSource }: Any) {
  return (
    <div className="posting-lines">
      {lines.map((l: Any) => {
        const d = parseFinancialJson(l.sourceJson),
          map = parseFinancialJson(l.mappingJson);
        return (
          <article className="expense" key={l.id}>
            <div className="expense-head">
              <div>
                <strong>
                  {t('Rând', 'Line')} {l.sequence} · {t('Bon', 'Receipt')} {l.position}
                </strong>
                <p>
                  {d.invoice} · {d.date} ·{' '}
                  {t(...(strategies[l.strategy] || [l.strategy, l.strategy]))}
                </p>
              </div>
              <span>
                {l.cells[1]} · {l.cells[2]}
              </span>
            </div>
            <div className="expense-tags">
              <span>
                {t('Debit', 'Debit')}: {money(l.debit)} RON
              </span>
              <span>
                {t('Credit', 'Credit')}: {money(l.credit)} RON
              </span>
              {l.rateBps != null && (
                <span>
                  {t('Cotă TVA', 'VAT rate')}: {Number(l.rateBps) / 100}%
                </span>
              )}
              {l.vehiclePercentage != null && (
                <span>
                  {t('Deductibil auto', 'Vehicle deductible')}:{' '}
                  {formatOriginal(l.vehiclePercentage,t('ro-RO','en-GB'))}%
                </span>
              )}
            </div>
            <p>{d.description}</p>
            <details className="posting-line-details">
              <summary>{t('Sursă și mapare', 'Source & mapping')}</summary>
              <dl className="posting-facts">
                <dt>{t('Document original', 'Original document')}</dt>
                <dd>
                  {formatOriginal(d.amount,t('ro-RO','en-GB'))} {d.currency} · {d.invoice}
                </dd>
                <dt>{t('Cont local / subcont', 'Local account / subaccount')}</dt>
                <dd>
                  {l.cells[7]} / {l.cells[10] || '—'}
                </dd>
                <dt>{t('Centru de cost / proiect', 'Cost centre / project')}</dt>
                <dd>
                  {l.cells[4]} / {l.cells[9] || '—'}
                </dd>
                <dt>{t('Coduri TVA', 'VAT codes')}</dt>
                <dd>
                  {l.cells[16] || '—'} / {l.cells[17] || '—'}
                </dd>
                <dt>{t('Cont mapat', 'Mapped account')}</dt>
                <dd>
                  {map.mainAccount} · {map.localAccount}
                </dd>
                <dt>{t('Calcul verificat', 'Verified calculation')}</dt>
                <dd>{l.calculationId || '—'}</dd>
                <dt>{t('Versiune mapare', 'Mapping version')}</dt>
                <dd>{l.mappingId}</dd>
                <dt>{t('Identificator rând', 'Line identifier')}</dt>
                <dd>{l.id}</dd>
              </dl>
              {onSource && (
                <button className="secondary" onClick={() => onSource(l.expenseId)}>
                  {t('Vezi documentul sursă', 'View source document')}
                </button>
              )}
            </details>
          </article>
        );
      })}
    </div>
  );
}

export function PostingPreview({ report, detail, t, run, finance, canDownloadTest, canGenerateExport, refresh, busy, change }: Any) {
  const [data, D] = useState<Any | null>(null),
    [reason, R] = useState(''),
    [source, S] = useState<Any | null>(null);
  const load = () => api('/reports/' + report.id + '/erp-preview').then(D);
  useEffect(() => {
    D(null);
    run(load);
  }, [report.id, report.version]);
  const original = (id: string) => {
    const line = report.lines.find((l: Any) => l.id === id);
    const evidence = line?.evidence?.find((e: Any) => !e.archived && e.scan === 'Clean');
    const attachment = report.attachments?.find(
      (e: Any) =>
        !e.archived && e.scan === 'Clean' && JSON.parse(e.coveredLines || '[]').includes(id),
    );
    const group = detail.sourceGroups?.find((g: Any) => g.expenseId === id);
    const file = evidence || attachment;
    if (file)
      S({
        document: {
          ...file,
          reportId: report.id,
          url: '/api/' + (evidence ? 'evidence/' : 'report-attachments/') + file.id,
          previewUrl:
            file.mime === 'image/heic'
              ? `/api/reports/${report.id}/documents/${file.id}/preview`
              : undefined,
        },
        regions: group ? JSON.parse(group.regions) : [],
      });
  };
  const decide = (action: string) =>
    run(async () => {
      if (!data?.fingerprint) return;
      await api('/finance/reports/' + report.id + '/posting-review', 'POST', {
        version: report.version,
        fingerprint: data.fingerprint,
        action,
        reason,
      });
      R('');
      await refresh();
    });
  return (
    <>
      <div className="section-heading posting-preview-heading">
        <h2>{t('Previzualizare ERP', 'ERP preview')}</h2>
        <div className="actions">
          <button className="secondary" onClick={() => run(load)}>
            {t('Actualizează previzualizarea', 'Refresh preview')}
          </button>
          {canDownloadTest&&data?.frozen&&data.batchId&&data.downloadAvailable!==false&&<a className="text-button" href={'/api/batches/'+data.batchId+'/xlsx'}>{data.combined?t('Descarcă Excel comun','Download shared Excel'):t('Descarcă exportul salvat','Download saved export')}</a>}
          {canDownloadTest&&data&&!data.frozen&&data.rows?.length>0&&data.fingerprint&&!data.issues?.some((p:Any)=>p.blocking)&&['FINANCE_REVIEW','READY_FOR_ERP'].includes(report.state)&&
            <a className="secondary text-button" title={t('Nu schimbă starea. Nu importa în ERP.','Does not change status. Do not import into ERP.')} href={'/api/reports/'+report.id+'/erp-preview/xlsx?'+new URLSearchParams({version:String(report.version),fingerprint:data.fingerprint})}>{t('Descarcă XLSX de test','Download test XLSX')}</a>}
        </div>
      </div>
      {!data ? (
        <p role="status">
          {t('Se verifică documentele și calculele…', 'Checking documents and calculations…')}
        </p>
      ) : (
        <>
          {data.frozen && data.combined&&<small>{t('Rândurile acestui decont · Excel comun','Rows for this report · shared Excel')} · {data.fileName}</small>}
          {data.frozen && (
            <p className="issue ready">
              {t(
                'Export salvat: se afișează valorile istorice ale fișierului, nu mapările curente.',
                'Saved export: these are the historical file values, not current mappings.',
              )}
            </p>
          )}
          <div className="posting-preview-summary" aria-label={t('Rezumat export contabil', 'Accounting export summary')}>
            <div><strong>{data.rows?.length || 0}</strong><span>{t('rânduri în fișier', 'rows in file')}</span></div>
            <div><strong>{data.reconciliation?.length || 0}</strong><span>{t('bonuri reconciliate', 'reconciled receipts')}</span></div>
            <div><strong>{data.issues?.filter((issue: Any) => issue.blocking).length || 0}</strong>
              <span>{t('probleme care blochează', 'blocking issues')}</span></div>
          </div>
          {data.issues?.map((p: Any, i: number) => (
            <p className={'issue ' + (p.blocking ? 'blocking' : 'warning')} key={i}>
              {p.lineId &&
                `${t('Bon', 'Receipt')} ${report.lines.find((l: Any) => l.id === p.lineId)?.position}: `}
              {t(p.ro, p.en)}
            </p>
          ))}
          {canGenerateExport&&!data.frozen&&data.exportIssues?.map((p:Any,i:number)=><p key={'export-'+i} className={'issue '+(p.blocking?'blocking':'warning')}>{t(p.ro,p.en)}</p>)}
          {canGenerateExport&&!data.frozen&&report.state==='READY_FOR_ERP'&&
            <div className="actions">
              <button type="button" className="primary" disabled={busy||data.canExport!==true} onClick={()=>{
                if(window.confirm(t('Generezi exportul ERP oficial? Decontul va trece în starea Exportat, nepostat.','Generate the official ERP export? The report will become Exported, not posted.')))
                  change('/finance/reports/'+report.id+'/export',{version:report.version,reason});
              }}>{t('Generează export', 'Generate export')}</button>
            </div>}
          {!data.rows.length && (
            <p>
              {t(
                'Rezolvă verificările și finalizează verificarea Finance pentru a vedea rândurile contabile.',
                'Resolve the checks and complete Finance review to see posting lines.',
              )}
            </p>
          )}
          {data.reconciliation?.length > 0 && (
            <div className="table-wrap">
              <table>
                <caption>
                  {t(
                    'Verificare document → export (RON)',
                    'Document → export reconciliation (RON)',
                  )}
                </caption>
                <thead>
                  <tr>
                    {[
                      t('Bon', 'Receipt'),
                      t('Total document', 'Document gross'),
                      t('Bază', 'Base'),
                      t('TVA', 'VAT'),
                      t('Rotunjire', 'Rounding'),
                      t('Total exportat', 'Export gross'),
                      t('Diferență', 'Difference'),
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.reconciliation.map((r: Any) => (
                    <tr key={r.expenseId}>
                      <td>{r.position}</td>
                      <td>{money(r.sourceGrossRon)}</td>
                      <td>{money(r.baseRon)}</td>
                      <td>{money(r.vatRon)}</td>
                      <td>{money(r.roundingRon)}</td>
                      <td>{money(r.exportGrossRon)}</td>
                      <td>{money(r.differenceRon)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <TraceLines lines={data.lines || []} t={t} onSource={original} />
          {source && (
            <section className="panel">
              <button className="secondary" onClick={() => S(null)}>
                {t('Închide documentul', 'Close document')}
              </button>
              <DocumentViewer
                key={source.document.url}
                document={source.document}
                regions={source.regions}
                t={t}
              />
            </section>
          )}
          {data.rows.length > 0 && (
            <details className="posting-technical-details">
              <summary>
                {t('Fișierul Import — toate cele 24 de coloane', 'Import file — all 24 columns')}
              </summary>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      {data.headers.map((h: string) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row: string[], i: number) => (
                      <tr key={i}>
                        {row.map((v: string, k: number) => (
                          <td key={k}>{v}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          {finance &&
            !data.frozen &&
            data.fingerprint &&
            ['FINANCE_REVIEW', 'READY_FOR_ERP'].includes(report.state) && (
              <section>
                <Field name={t('Motiv verificare contabilă', 'Posting review reason')}>
                  <input minLength={3} value={reason} onChange={(e) => R(e.target.value)} />
                </Field>
                <div className="actions">
                  <button
                    className="secondary"
                    disabled={busy || reason.trim().length < 3}
                    onClick={() => decide('ACCEPT')}
                  >
                    {t('Confirmă previzualizarea', 'Accept posting preview')}
                  </button>
                  <button
                    className="secondary danger"
                    disabled={busy || reason.trim().length < 3}
                    onClick={() => decide('REJECT')}
                  >
                    {t('Respinge previzualizarea', 'Reject posting preview')}
                  </button>

                </div>
              </section>
            )}
          {data.reviews?.length > 0 && (
            <section>
              <h4>{t('Istoric verificări contabile', 'Posting review history')}</h4>
              {data.reviews.map((r: Any) => (
                <p key={r.id}>
                  {displayDateTime(r.at,t)} · {r.actor} ·{' '}
                  {r.action === 'ACCEPT' ? t('Confirmat', 'Accepted') : t('Respins', 'Rejected')} ·{' '}
                  {r.reason}
                </p>
              ))}
            </section>
          )}
        </>
      )}
    </>
  );
}

function PostingGroup({t,label,rows}:Any){
  const [query,Query]=useState(''),[page,Page]=useState(0);
  const result=workspacePageWindow((rows as Any[]).filter(row=>workspaceTextMatches([row.key||t('Neînregistrat','Not recorded')],query)),page);
  return <details className="lm-operation-disclosure">
    <summary>{label} ({rows.length})</summary>
    <WorkspaceSearch t={t} label={t('Caută în grup','Search group')} value={query} onChange={(v:string)=>{Query(v);Page(0);}}/>
    <div className="table-wrap" role="region" aria-label={label} tabIndex={0}><table><thead><tr><th scope="col">{label}</th><th scope="col">{t('Total RON','Total RON')}</th></tr></thead>
      <tbody>{result.rows.map(row=><tr key={row.key}><td>{row.key||t('Neînregistrat','Not recorded')}</td><td className="lm-numeric-value">{money(row.total)} RON</td></tr>)}</tbody>
    </table></div>
    {!result.total&&<p className="muted">{t('Nicio înregistrare pentru această căutare.','No records for this search.')}</p>}
    <WorkspacePager t={t} window={result} label={t('grupuri','groups')} onPage={Page}/>
  </details>;
}
export function PostingDashboard({ t, run, open, openWorklist }: Any) {
  const [data, D] = useState<Any | null>(null),
    [filter, F] = useState({
      from: new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10),
      to: day(),
      state: '',
    }),
    [selected, S] = useState<Any | null>(null),
    [applied, Applied]=useState(filter),
    [loading, Loading]=useState(false),
    [failed, Failed]=useState(false),
    [view, View]=useState<'batches'|'totals'|'exceptions'>('batches'),
    [exceptionPage, ExceptionPage]=useState(0),
    [exceptionQuery, ExceptionQuery]=useState('');
  const traceSequence=useRef(0);
  const [traceBusy,TraceBusy]=useState(false);
  const clearTrace=()=>{traceSequence.current++;S(null);TraceBusy(false);};
  const readTrace=(id:string)=>run(async()=>{const seq=++traceSequence.current;S(null);TraceBusy(true);try{const next=await api('/finance/batches/'+id+'/lines');if(seq===traceSequence.current)S(next);}finally{if(seq===traceSequence.current)TraceBusy(false);}});
  const switchView=(v:typeof view)=>{clearTrace();View(v);};
  const dirty=JSON.stringify(filter)!==JSON.stringify(applied);
  const load = async (page=1, criteria=applied) => {
    if(loading)return;
    clearTrace();Loading(true);Failed(false);
    try {
      const result=await api('/finance/posting-dashboard?' + new URLSearchParams({...criteria,page:String(page)}));
      D(result);Applied({...criteria});S(null);ExceptionPage(0);
    } catch(error) {Failed(true);throw error;}
    finally {Loading(false);}
  };
  const exceptions=workspacePageWindow(((data?.exceptions||[]) as Any[]).filter(row=>workspaceTextMatches([row.number,row.state],exceptionQuery)),exceptionPage);
  useEffect(() => {
    run(() => load());
  }, []);
  return (
    <section className="panel lm-data-view">
      <div className="section-heading">
        <h1>{t('Situație contabilă', 'Accounting overview')}</h1>
        <div className="actions">
          <button type="button" className="primary" onClick={openWorklist}>{t('Deconturi pentru export ERP','Reports for ERP export')}</button>
          <a className="text-button" href="/api/finance/erp/example.xlsx">{t('Exemplu XLSX de test','Test XLSX example')}</a>
        </div>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if(!loading&&filter.from<=filter.to)run(() => load(1,filter));
        }}
      >
        <div className="form-grid">
          {(['from', 'to'] as const).map((k) => (
            <Field
              key={k}
              name={
                k === 'from'
                  ? t('Exporturi din', 'Exports from')
                  : t('Exporturi până la', 'Exports to')
              }
            >
              <input
                type="date"
                required
                value={filter[k]}
                onChange={(e) => F({ ...filter, [k]: e.target.value })}
              />
            </Field>
          ))}
          <Field name={t('Stare export', 'Export status')}>
            <select value={filter.state} onChange={(e) => F({ ...filter, state: e.target.value })}>
              <option value="">{t('Toate', 'All')}</option>
              {[
                ['Exported', t('Exportat · nepostat', 'Exported · not posted')],
                ['Posted', t('Postat', 'Posted')],
                ['Voided', t('Anulat', 'Voided')],
                ['Reversed', t('Reversat', 'Reversed')],
              ].map(([v, label]) => (
                <option value={v} key={v}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <button className="secondary" disabled={loading||filter.from>filter.to}>
          {t('Aplică filtrele contabile', 'Apply accounting filters')}
        </button>
      </form>
      {dirty&&<p className="muted" role="status">{t('Filtre neaplicate. Rezultatele și paginarea folosesc ultima perioadă confirmată.','Unapplied filters. Results and pagination use the last applied period.')}</p>}
      {failed&&<p className="issue warning" role="alert">{t('Citirea a eșuat. Rezultatele anterioare pot fi depășite.','Read failed. Previous results may be stale.')}</p>}
      {!data ? (
        <p role="status">{failed?t('Nu există încă rezultate disponibile.','No results available yet.'):t('Se încarcă exporturile…', 'Loading exports…')}</p>
      ) : (
        <>
          <div className="stats">
            <div className="stat">
              <span>{t('Exporturi în perioadă', 'Exports in period')}</span>
              <strong>{data.total}</strong>
            </div>
            <div className="stat">
              <span>{t('Fără confirmare postare', 'Awaiting posting confirmation')}</span>
              <strong>{data.unmatched}</strong>
            </div>
          </div>
          {data.legacyBatches > 0 && (
            <p className="issue warning">
              {t(
                'Există exporturi istorice fără trasabilitatea nouă pe rând. Fișierele originale rămân disponibile; nu sunt regenerate.',
                'Some historical batches predate line traceability. Original files remain available and are not regenerated.',
              )}
            </p>
          )}
          <div className="lm-operation-summary">
            <button type="button" className={'secondary '+(view==='batches'?'is-current':'')} aria-pressed={view==='batches'} onClick={()=>switchView('batches')}>{t('Exporturi','Exports')} · {data.total}</button>
            <button type="button" className={'secondary '+(view==='totals'?'is-current':'')} aria-pressed={view==='totals'} onClick={()=>switchView('totals')}>{t('Totaluri contabile','Accounting totals')}</button>
            <button type="button" className={'secondary '+(view==='exceptions'?'is-current':'')} aria-pressed={view==='exceptions'} onClick={()=>switchView('exceptions')}>{t('Deconturi în verificare','Reports awaiting review')} · {data.exceptions.length}</button>
          </div>
          {view==='batches'&&<>
          <div className="table-wrap" role="region" aria-label={t('Exporturi contabile','Accounting exports')} tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {[
                    t('Decont', 'Report'),
                    t('Data', 'Date'),
                    t('Stare', 'Status'),
                    t('Referință ERP', 'ERP reference'),
                    t('Acțiuni', 'Actions'),
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.batches.map((b: Any) => {
                  const snapshot = parseFinancialJson(b.snapshotJson);
                  return (
                    <tr key={b.id}>
                      <td>
                        <button className="text-button" onClick={() => open(b.reportId)}>
                          {snapshot.number || b.reportId}
                        </button>
                        <small>
                          {t('Ciclul', 'Cycle')} {b.cycle}
                        </small>
                      </td>
                      <td>{displayDate(b.at,t)}</td>
                      <td>
                        {b.state==='Exported'?t('Exportat · nepostat','Exported · not posted'):b.state==='Posted'?t('Postat în ERP','Posted in ERP'):uiLabel('status',b.state,t)}
                      </td>
                      <td>{b.reference || '—'}</td>
                      <td>
                        <button
                          className="text-button"
                          disabled={loading} onClick={()=>readTrace(b.id)}
                        >
                          {t('Vezi rândurile salvate', 'View saved lines')}
                        </button>
                        {b.combined&&<small className="lm-cell-line" title={b.fileName}>{b.fileName}</small>}
                        {b.downloadAvailable!==false&&<a className="text-button" href={'/api/batches/' + b.id + '/xlsx'}>
                          {b.combined?t('Descarcă Excel comun','Download shared Excel'):t('Descarcă XLSX', 'Download XLSX')}
                        </a>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!data.total && (
            <p>
              {t('Nu există exporturi în perioada aleasă.', 'No exports in the selected period.')}
            </p>
          )}
          {data.total > 25 && (
            <div className="actions">
              <button
                className="secondary"
                disabled={loading||data.page === 1}
                onClick={() => run(() => load(data.page - 1))}
              >
                {t('Anterior', 'Previous')}
              </button>
              <span role="status">{(data.page-1)*25+1}–{Math.min(data.page*25,data.total)} / {data.total}</span>
              <button
                className="secondary"
                disabled={loading||data.page * 25 >= data.total}
                onClick={() => run(() => load(data.page + 1))}
              >
                {t('Următor', 'Next')}
              </button>
            </div>
          )}
          </>}
          {view==='totals'&&<section aria-label={t('Totaluri contabile','Accounting totals')}>
            <p className="muted">{t('Totalurile sunt cele returnate de server pentru întreaga perioadă, nu doar pagina curentă.','Totals are returned by the server for the whole period, not only the current page.')}</p>
            {[
              ['byDepartment',t('Pe departament','By department')],
              ['byVendor',t('Pe furnizor','By vendor')],
              ['byCategory',t('Pe categorie','By category')],
            ].map(([key,label])=><PostingGroup key={key} t={t} label={label} rows={data[key]||[]}/>)}
          </section>}
          {view==='exceptions'&&<section aria-label={t('Deconturi în verificare','Reports awaiting review')}>
            <WorkspaceSearch t={t} label={t('Caută număr sau stare','Search number or status')} value={exceptionQuery} onChange={(v:string)=>{ExceptionQuery(v);ExceptionPage(0);}}/>
            {exceptions.rows.map(r=><div key={r.id} className="simple-row">
              <button className="text-button" onClick={()=>open(r.id)}>{r.number}</button>
              <span>{r.state==='READY_FOR_ERP'?t('Gata de export','Ready for export'):t('În verificare Finance','Under Finance review')}</span>
            </div>)}
            {!exceptions.total&&<p className="muted">{t('Niciun decont în această selecție.','No reports in this selection.')}</p>}
            <WorkspacePager t={t} window={exceptions} label={t('deconturi','reports')} onPage={ExceptionPage}/>
          </section>}
        </>
      )}
      {traceBusy&&<p role="status">{t('Se citesc rândurile contabile…','Loading posting lines…')}</p>}
      {selected && view==='batches' && (
        <section className="panel">
          <div className="section-heading">
            <h2>{t('Rânduri contabile salvate', 'Saved posting lines')}</h2>
            <button className="secondary" onClick={clearTrace}>
              {t('Închide detaliile', 'Close details')}
            </button>
          </div>
          <p>
            {t('Amprentă fișier', 'File hash')}:{' '}
            <span className="posting-hash">{selected.batch.fileHash}</span>
          </p>
          <TraceLines t={t} lines={selected.lines.map((l: Any) => l.trace)} />
          {!selected.lines.length && (
            <p>
              {t(
                'Export anterior introducerii trasabilității pe rând. Descarcă originalul din istoric.',
                'Export predates per-line traceability. Download the original from history.',
              )}
            </p>
          )}
        </section>
      )}
    </section>
  );
}
