import { displayDateTime, displayDate, eventTitle, uiLabel, importErrorMessage, auditActions } from './i18n.mjs';
import { formatMoney, parseFinancialJson, compare, sum } from './decimal.mjs';
import { stateText } from './ReportDisplay';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { Field } from './Fields';
import { DataTable } from './components/ui/DataTable';
import { reportPage } from './reportView.mjs';
import { reportingGroupTotals, reportingGroupRows } from './reportingView.mjs';
import { StatePanel } from './components/ui/StatePanel';
import { Search, ChevronLeft, ChevronRight, ArrowDown, X } from 'lucide-react';
import { TableHeader, TableBody, TableRow, TableHead, TableCell } from './components/ui/table';
import { NativeSelect } from './components/ui/select';
import { Input } from './components/ui/input';
type Any = Record<string, any>;
export function Comments({ detail, t, run, refresh, allowed }: Any) {
  const [text, T] = useState(''),
    [line, L] = useState('');
  return (
    <details className="panel report-comments" open={(detail.comments || []).length > 0 || undefined}>
      <summary>{t('Observații pe decont și bonuri', 'Report and receipt comments')} ({(detail.comments || []).length})</summary>
      {(detail.comments || []).map((c: Any) => (
        <article className="simple-row" key={c.id}>
          <div>
            <strong>
              {c.lineId
                ? t('Bon', 'Receipt') +
                  ' ' +
                  detail.report.lines.find((l: Any) => l.id === c.lineId)?.position
                : t('Decont', 'Report')}
            </strong>
            <p>{c.text}</p>
            <small>
              {c.actor} · {displayDateTime(c.at,t)} · {t('revizia', 'revision')}{' '}
              {c.revision}
            </small>
          </div>
        </article>
      ))}
      {allowed && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api('/reports/' + detail.report.id + '/comments', 'POST', {
                version: detail.report.version,
                lineId: line || null,
                text,
              });
              T('');
              await refresh();
            });
          }}
        >
          <Field name={t('Bonul comentat (opțional)', 'Receipt to comment on (optional)')}>
            <select value={line} onChange={(e) => L(e.target.value)}>
              <option value="">{t('Tot decontul', 'Whole report')}</option>
              {detail.report.lines.map((l: Any) => (
                <option key={l.id} value={l.id}>
                  {l.position}. {l.data.description}
                </option>
              ))}
            </select>
          </Field>
          <Field name={t('Comentariu', 'Comment')}>
            <textarea
              minLength={3}
              maxLength={2000}
              required
              value={text}
              onChange={(e) => T(e.target.value)}
            />
          </Field>
          <button className="secondary">{t('Adaugă observația', 'Add comment')}</button>
        </form>
      )}
    </details>
  );
}
export { ConfigurationImport } from './MasterImport';

function CostCenterOwnerImport({ t, run, refresh }: Any) {
  const [preview, Preview] = useState<Any | null>(null);
  const [reason, Reason] = useState('');
  return (
    <section data-ui-workflow="owner-import" className="cost-centre-owner-import" aria-label={t('Import responsabil manager', 'Manager owner import')}>
      <h3>{t('Importă responsabilii centrelor de cost', 'Import cost-centre owners')}</h3>
      <p className="small muted">{t(
        'Folosește coduri de centre de cost existente și username-uri de manageri activi. Importul este verificat integral înainte de confirmare.',
        'Use existing cost centre codes and active manager usernames. The entire import is validated before confirmation.'
      )}</p>
      <a className="text-button" href="/api/admin/cost-center-owners/template">
        {t('Descarcă exemplul CSV cu antet', 'Download sample CSV with headers')}
      </a>
      <Field name={t('Fișier responsabili CSV / XLSX', 'Owners CSV / XLSX file')}>
        <input type="file" accept=".csv,.xlsx" onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          run(async () => {
            const form = new FormData();
            form.append('file', file);
            Preview(await api('/admin/cost-center-owners/import/preview', 'POST', form));
          });
        }} />
      </Field>
      {preview && (
        <>
          <p role="status">{preview.count} {t('rânduri valide', 'valid rows')} · {preview.errors.length} {t('erori', 'errors')}</p>
          {preview.errors.map((e: Any) =>
            <p key={e.row} role="alert" className="issue blocking">{t('Rând', 'Row')} {e.row}: {importErrorMessage(e,t)}</p>)}
          <div className="table-wrap">
            <table>
              <thead><tr><th>{t('Centru de cost', 'Cost centre')}</th><th>{t('Manager responsabil', 'Responsible manager')}</th></tr></thead>
              <tbody>{preview.rows.map((r: Any) =>
                <tr key={r.costCenterCode}><td>{r.costCenterCode}</td><td>{r.managerUsername}</td></tr>)}</tbody>
            </table>
          </div>
          <Field name={t('Motiv import', 'Import reason')}>
            <input value={reason} onChange={(e) => Reason(e.target.value)} minLength={3} />
          </Field>
          <button className="primary" type="button"
            disabled={!preview.count || preview.errors.length !== 0 || reason.trim().length < 3}
            onClick={() => run(async () => {
              await api('/admin/cost-center-owners/import/confirm', 'POST', {
                rows: preview.rows, reason,
              });
              Preview(null);
              Reason('');
              await refresh();
            })}>
            {t('Confirmă importul responsabililor', 'Confirm owner import')}
          </button>
        </>
      )}
    </section>
  );
}
export function Assignments({ t, run, section = 'organization' }: Any) {
  const ownerPage=section==='owners';
  const [rows, R] = useState<Any[]>([]),
    [users, U] = useState<Any[]>([]),
    [costCentres, CC] = useState<Any[]>([]),
    [owners, Owners] = useState<Any[]>([]),
    [chosenOwners, ChooseOwners] = useState<Record<string, string>>({}),
    [ownerReason, OwnerReason] = useState(''),
    [form, F] = useState<Any>({
      userId: '',
      managerId: '',
      organizationCode: '',
      active: true,
      from: new Date().toISOString().slice(0, 10),
      to: '',
      reason: '',
    }),
    [end, E] = useState(new Date().toISOString().slice(0, 10));
  const load = async () => {
    const [assignments, users, owners, masters] = await Promise.all([
      ownerPage ? Promise.resolve([]) : api('/admin/assignments'), api('/admin/users'),
      ownerPage ? api('/admin/cost-center-owners') : Promise.resolve([]),
      ownerPage ? api('/configuration/masters') : Promise.resolve([]),
    ]);
    R(assignments);
    U(users);
    Owners(owners);
    const today = new Date().toISOString().slice(0, 10);
    CC(masters.filter((m: Any) =>
      m.kind === 'costCenters' && m.active && m.from <= today && (!m.to || m.to >= today))
      .sort((a: Any, b: Any) => a.code.localeCompare(b.code)));
  };
  useEffect(() => {
    run(load);
  }, []);
  return (
    <section className="panel lm-data-view">
      <h1>
        {ownerPage ? t('Responsabili pe centre de cost','Cost-centre approval owners') : t('Alocări organizaționale','Organization assignments')}
      </h1>
      <p className="small muted">{t(
        'Responsabilul de aprobare se alege din proprietarul centrului de cost, nu din managerul organizațional. Pentru mai multe centre se însumează cheltuielile în RON pentru fiecare centru.',
        'Approval follows the cost centre owner, not the organisational manager. Multiple receipt amounts are summed in RON by cost centre.'
      )}</p>
      {!ownerPage && <>
      <h2>{t('Alocări organizaționale (independente de aprobare)', 'Organisation assignments (not approval routing)')}</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api('/admin/assignments', 'POST', { ...form, to: form.to || null });
            await load();
          });
        }}
      >
        <div className="form-grid">
          {['userId', 'managerId'].map((k) => (
            <Field key={k} name={k === 'userId' ? t('Angajat', 'Employee') : t('Manager organizațional', 'Organisational manager')}>
              <select
                required
                value={form[k]}
                onChange={(e) => F({ ...form, [k]: e.target.value })}
              >
                <option value="">{t('Selectează', 'Select')}</option>
                {users
                  .filter((u) => u.active && (k === 'userId' || u.roles.includes('Manager')))
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </Field>
          ))}
          {['organizationCode', 'from', 'to', 'reason'].map((k) => (
            <Field
              key={k}
              name={t(
                (
                  {
                    organizationCode: 'Cod organizație (opțional)',
                    from: 'Valabil din',
                    to: 'Valabil până la (opțional)',
                    reason: 'Motiv',
                  } as Any
                )[k],
                k,
              )}
            >
              <input
                type={['from', 'to'].includes(k) ? 'date' : 'text'}
                required={['from', 'reason'].includes(k)}
                value={form[k]}
                onChange={(e) => F({ ...form, [k]: e.target.value })}
              />
            </Field>
          ))}
          <Field name={t('Acces pe perioada alocării', 'Access during assignment')}>
            <select
              value={String(form.active)}
              onChange={(e) => F({ ...form, active: e.target.value === 'true' })}
            >
              <option value="true">{t('Activ', 'Active')}</option>
              <option value="false">{t('Dezactivat', 'Disabled')}</option>
            </select>
          </Field>
        </div>
        <button className="primary">{t('Creează alocarea', 'Create assignment')}</button>
      </form>
      </>}
      {ownerPage && <>
      <CostCenterOwnerImport t={t} run={run} refresh={load} />
      <section className="cost-centre-ownership" aria-label={t('Manageri responsabili de centrele de cost', 'Cost centre owner managers')}>
        <h2>{t('Responsabili pentru aprobarea deconturilor', 'Expense approval owners')}</h2>
        <p className="small muted">{t(
          'Fiecare centru de cost trebuie să aibă un manager activ cu rol Manager. Salvează modificările cu motiv; deconturile aflate în aprobare vor fi rerutate când responsabilul se schimbă.',
          'Every cost centre requires an active Manager owner. Record a reason when assigning one; pending approvals are rerouted when ownership changes.'
        )}</p>
        <Field name={t('Motivul modificării responsabilului', 'Reason for changing owner')}>
          <input type="text" value={ownerReason} required
            onChange={(e) => OwnerReason(e.target.value)} />
        </Field>
        <div className="cost-centre-owner-list">
          {costCentres.map((centre: Any) => {
            const saved = owners.find((o: Any) => o.costCenterCode === centre.code);
            const selected = chosenOwners[centre.code] ?? saved?.managerId ?? '';
            return (
              <div className="cost-centre-owner-row" key={centre.id}>
                <div>
                  <strong>{centre.code}</strong>
                  <p className="small muted">{t(centre.nameRo, centre.nameEn)}</p>
                </div>
                <Field name={t('Manager responsabil', 'Responsible manager')}>
                  <select value={selected}
                    aria-label={t('Manager pentru ', 'Manager for ') + centre.code}
                    onChange={(e) => ChooseOwners((old) => ({ ...old, [centre.code]: e.target.value }))}>
                    <option value="">{t('Alege managerul', 'Choose owner')}</option>
                    {users.filter((u) => u.active && u.roles.includes('Manager'))
                      .map((u) => (<option key={u.id} value={u.id}>{u.name}</option>))}
                  </select>
                </Field>
                <button type="button" className="secondary"
                  disabled={!selected || ownerReason.trim().length < 3 || selected === saved?.managerId}
                  onClick={() => run(async () => {
                    await api('/admin/cost-center-owners/' + encodeURIComponent(centre.code), 'PUT', {
                      costCenterCode: centre.code,
                      managerId: selected,
                      reason: ownerReason,
                    });
                    await load();
                    ChooseOwners((old) => {
                      const next = { ...old };
                      delete next[centre.code];
                      return next;
                    });
                  })}>
                  {t('Salvează responsabilul', 'Save owner')}
                </button>
              </div>
            );
          })}
        </div>
        {!costCentres.length && <p className="issue warning">{t(
          'Nu există centre de cost active. Configurează întâi nomenclatorul.',
          'There are no active cost centres. Configure the master list first.'
        )}</p>}
      </section>
      </>}
      {!ownerPage && <>
      <h2>{t('Istoricul alocărilor','Assignment history')}</h2>
      <Field name={t('Data închiderii unei alocări', 'Assignment end date')}>
        <input type="date" value={end} onChange={(e) => E(e.target.value)} />
      </Field>
      {rows.map((a) => (
        <div className="simple-row" key={a.id}>
          <span>
            {users.find((u) => u.id === a.userId)?.name} →{' '}
            {users.find((u) => u.id === a.managerId)?.name}
            <small>
              {a.from} → {a.to || '∞'} · {a.organizationCode}
            </small>
          </span>
          <button
            className="secondary"
            disabled={form.reason.length < 3}
            onClick={() =>
              run(async () => {
                await api('/admin/assignments/' + a.id + '/retire', 'POST', {
                  to: end,
                  reason: form.reason,
                });
                await load();
              })
            }
          >
            {t('Închide perioada', 'Close period')}
          </button>
        </div>
      ))}
      </>}
    </section>
  );
}
export { FinanceWorklist } from './FinanceWorklist';

export function Reporting({ t, run, open }: Any) {
  const [rows, R] = useState<Any[]>([]),
    [group, G] = useState('month'),
    [q, Q] = useState(''),
    [savedReady, SavedReady] = useState(false),
    [filterFeedback, FilterFeedback] = useState('');
  const [selectedGroup, SelectedGroup] = useState<string | null>(null);
  const [groupPage, GroupPage] = useState(0);
  const [receiptPage, ReceiptPage] = useState(0);
  const receiptHeading = useRef<HTMLHeadingElement>(null);
  const unassigned = t('Nealocat', 'Unassigned');
  const clearGroup = () => { SelectedGroup(null); ReceiptPage(0); };
  // Language can change the existing localized unassigned bucket name.
  useEffect(() => { SelectedGroup(null); ReceiptPage(0); GroupPage(0); }, [unassigned]);
  const allowedGroups = ['month', 'employee', 'costCenter', 'category', 'supplier',
    'gl', 'project', 'cardId', 'state'];
  useEffect(() => {
    run(async () => {
      const [results, preferences] = await Promise.all([
        api('/reporting'),
        api('/preferences/reporting-filters'),
      ]);
      R(results);
      if (preferences && typeof preferences === 'object') {
        if (allowedGroups.includes(preferences.group)) G(preferences.group);
        if (typeof preferences.q === 'string') Q(preferences.q.slice(0, 300));
      }
      SavedReady(true);
    });
  }, []);
  // Keep the existing saved-search and CSV scope; grouping/drill-down
  // is a display-only operation over those already authorized results.
  const scoped = useMemo(() => rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q.toLowerCase())), [rows, q]);
  const totals = useMemo(() => reportingGroupTotals(scoped, group, unassigned), [scoped, group, unassigned]);
  const entries = useMemo(() => Object.entries(totals).map(([key, value]) => ({key, value})), [totals]);
  const groupResults = reportPage(entries, groupPage, 25);
  const receiptRows = useMemo(() => reportingGroupRows(scoped, group, selectedGroup, unassigned), [scoped, group, selectedGroup, unassigned]);
  const receiptResults = reportPage(receiptRows, receiptPage, 30);
  const groupLabel = (key: string) => group === 'state' ? uiLabel('status', key, t) : key;
  const chooseGroup = (key: string) => {
    SelectedGroup(old => old === key ? null : key);
    ReceiptPage(0);
    receiptHeading.current?.focus({ preventScroll: true });
    receiptHeading.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  };
  const pageControls = (results: {page:number;pageCount:number;start:number;visible:readonly unknown[]}, total:number, change:(n:number)=>void, name:string) => results.pageCount>1 && (
    <nav className="lm-reporting-pagination" aria-label={name}>
      <button className="secondary" type="button" disabled={results.page===0} onClick={()=>change(results.page-1)}><ChevronLeft size={16} aria-hidden="true"/>{t('Anterior','Previous')}</button>
      <span aria-live="polite">{results.start+1}–{results.start+results.visible.length} / {total}</span>
      <button className="secondary" type="button" disabled={results.page===results.pageCount-1} onClick={()=>change(results.page+1)}>{t('Următor','Next')}<ChevronRight size={16} aria-hidden="true"/></button>
    </nav>
  );
  const download = () => {
    const keys = [
      'number',
      'employee',
      'date',
      'category',
      'supplier',
      'cui',
      'costCenter',
      'project',
      'cardId',
      'gl',
      'currency',
      'amount',
      'finalRon',
    ];
    const cell = (v: any) =>
      '"' +
      String(v ?? '')
        .replace(/^[=+@-]/, "'$&")
        .replaceAll('"', '""') +
      '"';
    const blob = new Blob(
      [
        '\ufeff' +
          [keys, ...scoped.map((r) => keys.map((k) => r[k]))]
            .map((r) => r.map(cell).join(','))
            .join('\r\n'),
      ],
      { type: 'text/csv' },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cheltuieli.csv';
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className="panel lm-data-view lm-reporting-view">
      <h1>{t('Raportare cheltuieli', 'Expense reporting')}</h1>
      <div className="form-grid">
        <Field name={t('Grupează după', 'Group by')}>
          <NativeSelect value={group} onChange={(e) => { G(e.target.value); GroupPage(0); clearGroup(); }}>
            {[
              'month',
              'employee',
              'costCenter',
              'category',
              'supplier',
              'gl',
              'project',
              'cardId',
              'state',
            ].map((k) => (
              <option key={k} value={k}>
                {uiLabel('field',k,t)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field name={t('Filtrează rezultatele', 'Filter results')}>
          <Input value={q} onChange={(e) => { Q(e.target.value); GroupPage(0); clearGroup(); }} />
        </Field>
      </div>
      <div className="actions reporting-preferences">
        <button type="button" className="secondary" disabled={!savedReady}
          onClick={() => run(async () => {
            await api('/preferences/reporting-filters', 'PUT', { group, q: q.slice(0, 300) });
            FilterFeedback(t('Filtrele tale de raportare au fost salvate.',
              'Your reporting filters have been saved.'));
          })}>
          {t('Memorează filtrele mele', 'Save my reporting filters')}
        </button>
        <button type="button" className="secondary" onClick={() => {
          G('month'); Q(''); GroupPage(0); clearGroup();
          FilterFeedback(t('Filtrele afișate au fost resetate. Preferința salvată nu s-a schimbat.',
            'Visible filters reset. Your saved preference is unchanged.'));
        }}>
          {t('Resetează afișarea', 'Reset view')}
        </button>
        <button type="button" className="secondary" disabled={!scoped.length}
          onClick={download}>
          {t('Exportă rezultatele CSV', 'Export results CSV')}
        </button>
      </div>
      <p className="small muted" role="status">
        {scoped.length} {t('bonuri afișate', 'receipts shown')}
        {filterFeedback ? ' · ' + filterFeedback : ''}
      </p>
      {savedReady && !scoped.length && <StatePanel icon={<Search size={26}/>} tone="info"
        title={t('Nu există bonuri pentru această selecție.', 'No receipts match this selection.')}
        description={t('Încearcă altă căutare sau resetează afișarea.', 'Try a different search or reset the view.')}/>}
      {entries.length>0 && <>
        <p className="small muted">{t('Selectează un grup pentru a vedea bonurile. Totalurile și exportul CSV rămân pentru toate rezultatele căutării.', 'Select a group to view its receipts. Totals and CSV export still cover all search results.')}</p>
        <DataTable regionLabel={t('Totaluri pe grupuri','Group totals')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Grup', 'Group')}</TableHead>
              <TableHead className="right">Total RON</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groupResults.visible.map(({key, value}) => (
              <TableRow key={key} className={selectedGroup===key?'lm-reporting-selected-group':undefined}>
                <TableCell><button type="button" className="lm-reporting-group-link"
                  aria-pressed={selectedGroup===key} onClick={()=>chooseGroup(key)}>
                  <span>{groupLabel(key)}</span><ArrowDown size={16} aria-hidden="true"/>
                </button></TableCell>
                <TableCell className="right amount">{formatMoney(value,t('ro-RO','en-GB'))}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </DataTable>
        {pageControls(groupResults, entries.length, GroupPage, t('Paginare grupuri','Group pagination'))}
        <section className="lm-reporting-receipts" aria-labelledby="reporting-receipts-heading">
          <div className="section-heading">
            <h4 id="reporting-receipts-heading" tabIndex={-1} ref={receiptHeading}>{t('Detalii bonuri', 'Receipt details')}</h4>
            {selectedGroup!==null&&<button type="button" className="secondary" onClick={()=>{clearGroup();receiptHeading.current?.focus({preventScroll:true});}}>
              <X size={16} aria-hidden="true"/>{t('Toate grupurile','All groups')}
            </button>}
          </div>
          <p className="small muted" role="status">{selectedGroup!==null?groupLabel(selectedGroup)+' · ':''}{receiptRows.length} {t('bonuri în selecție','receipts in selection')}</p>
          {receiptResults.visible.map((r) => (
            <button type="button" className="simple-row row-button lm-reporting-receipt" key={r.lineId} onClick={() => open(r.reportId)}>
              <span><strong>{r.number}</strong><small>{r.employee} · {displayDate(r.date,t)}</small></span>
              <strong className="amount">{formatMoney(r.amount,t('ro-RO','en-GB'))} {r.currency}</strong>
            </button>
          ))}
          {pageControls(receiptResults, receiptRows.length, ReceiptPage, t('Paginare bonuri','Receipt pagination'))}
        </section>
      </>}
    </section>
  );
}
export function RevisionComparison({ detail, t, run }: Any) {
  const [revision, R] = useState(''),
    [snapshot, S] = useState<Any | null>(null);
  const keys = [
    'supplier',
    'cui',
    'invoice',
    'date',
    'country',
    'category',
    'description',
    'payment',
    'cardId',
    'costCenter',
    'project',
    'currency',
    'amount',
    'taxCurrency',
    'taxes',
    'accounting',
  ];
  const changes = (detail.report.lines || []).flatMap((line: Any) => {
    const old = snapshot?.lines?.find((l: Any) => l.id === line.id);
    if (!old)
      return [
        {
          line: line.position,
          field: t('Bon adăugat', 'Receipt added'),
          before: '—',
          after: line.data.description,
        },
      ];
    const data = parseFinancialJson(old.json);
    return keys
      .filter((key) => JSON.stringify(data[key] ?? null) !== JSON.stringify(line.data[key] ?? null))
      .map((key) => ({
        line: line.position,
        field: uiLabel('field',key,t),
        before: JSON.stringify(data[key] ?? null),
        after: JSON.stringify(line.data[key] ?? null),
      }));
  });
  return (
    <section className="panel">
      <h2>{t('Compară cu revizia trimisă', 'Compare against submitted revision')}</h2>
      <Field name={t('Revizie de referință', 'Reference revision')}>
        <select
          value={revision}
          onChange={(e) => {
            R(e.target.value);
            if (e.target.value)
              run(async () =>
                S(await api(`/reports/${detail.report.id}/snapshots/${e.target.value}`)),
              );
            else S(null);
          }}
        >
          <option value="">{t('Selectează', 'Select')}</option>
          {detail.snapshots.map((s: Any) => (
            <option key={s.revision} value={s.revision}>
              {t('Revizia', 'Revision')} {s.revision} · {s.hash.slice(0, 12)}
            </option>
          ))}
        </select>
      </Field>
      {snapshot && (
        <>
          <p>
            {t(
              'Comparație câmp cu câmp între revizia păstrată și datele actuale.',
              'Field-by-field comparison between retained revision and current data.',
            )}
          </p>
          {snapshot.purpose !== detail.report.purpose && (
            <p>
              {snapshot.purpose} → {detail.report.purpose}
            </p>
          )}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Bon', 'Receipt')}</th>
                  <th>{t('Câmp', 'Field')}</th>
                  <th>{t('Trimis', 'Submitted')}</th>
                  <th>{t('Actual', 'Current')}</th>
                </tr>
              </thead>
              <tbody>
                {changes.map((c: Any, i: number) => (
                  <tr key={i}>
                    <td>{c.line}</td>
                    <td>{c.field}</td>
                    <td>{c.before}</td>
                    <td>{c.after}</td>
                  </tr>
                ))}
                {snapshot.lines
                  ?.filter(
                    (l: Any) => !detail.report.lines.some((current: Any) => current.id === l.id),
                  )
                  .map((l: Any) => (
                    <tr key={l.id}>
                      <td>{l.id}</td>
                      <td>{t('Bon arhivat', 'Receipt archived')}</td>
                      <td>{JSON.parse(l.json).description}</td>
                      <td>—</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {!changes.length && (
            <p>{t('Nu există modificări ale câmpurilor active.', 'No active field changes.')}</p>
          )}
        </>
      )}
    </section>
  );
}
export function AuditSearch({ t, run }: Any) {
  const auditActionLabels: Record<string, [string, string]> = {
    Created: ['Decont creat', 'Report created'],
    LineAdded: ['Bon adăugat', 'Receipt added'],
    LineChanged: ['Bon modificat', 'Receipt edited'],
    Submitted: ['Decont trimis spre aprobare', 'Report submitted'],
    Returned: ['Decont returnat pentru corecții', 'Report returned'],
    approve: ['Decont aprobat', 'Report approved'],
    reject: ['Decont respins', 'Report rejected'],
    ERPExported: ['Export ERP generat', 'ERP export generated'],
    DocumentVerified: ['Document verificat', 'Document verified'],
    PostedBatchReopened: ['Postare redeschisă după reversare', 'Posting reopened after reversal'],
  };
  const humanAction = (action: string) => {
    const entry = auditActionLabels[action?.split(':')[0]];
    return entry ? t(entry[0], entry[1]) : eventTitle(action,t);
  };
  const [rows, R] = useState<Any[]>([]),
    [filter, F] = useState<Any>({ q: '', actor: '', action: '', from: '', to: '' });
  const query = () =>
    new URLSearchParams(
      Object.fromEntries(Object.entries(filter).filter(([, value]) => !!value)) as Record<
        string,
        string
      >,
    ).toString();
  const load = () => api('/audit?' + query()).then(R);
  useEffect(() => {
    run(load);
  }, []);
  return (
    <section className="panel lm-data-view">
      <h1>{t('Jurnal de audit', 'Audit log')}</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(load);
        }}
      >
        <div className="form-grid">
          {['q', 'actor', 'action', 'from', 'to'].map((k) => (
            <Field
              key={k}
              name={uiLabel('field',k,t)}
            >
              {k === 'action' ? (
                <select value={filter[k]} onChange={(e) => F({ ...filter, action: e.target.value })}>
                  <option value="">{t('Toate acțiunile', 'All actions')}</option>
                  {Array.from(new Set([...auditActions, ...rows.map(a => a.action).filter(Boolean)]))
                    .sort((a, b) => humanAction(a).localeCompare(humanAction(b)))
                    .map(action => <option key={action} value={action}>{humanAction(action)}</option>)}
                </select>
              ) : (
                <input type={['from', 'to'].includes(k) ? 'date' : 'text'} value={filter[k]}
                  onChange={(e) => F({ ...filter, [k]: e.target.value })} />
              )}
            </Field>
          ))}
        </div>
        <div className="actions">
          <button className="primary">{t('Caută în audit', 'Search audit')}</button>
          <a className="secondary" href={'/api/audit/export?' + query()}>
            {t('Exportă auditul filtrat CSV', 'Export filtered audit CSV')}
          </a>
          <button type="button" className="secondary" onClick={() => {
            F({ q: '', actor: '', action: '', from: '', to: '' });
            run(() => api('/audit').then(R));
          }}>
            {t('Resetează și afișează toate', 'Reset and show all')}
          </button>
        </div>
      </form>
      <p className="small muted" role="status">
        {rows.length} {t('evenimente afișate', 'events shown')}.{' '}
        {t(
          'Maximum 1.000 evenimente afișate; exportul include maximum 50.000.',
          'Up to 1,000 displayed events; export includes up to 50,000.',
        )}
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('Moment', 'Time')}</th>
              <th>{t('Utilizator', 'Actor')}</th>
              <th>{t('Acțiune', 'Action')}</th>
              <th>{t('Entitate', 'Entity')}</th>
              <th>{t('Detalii', 'Details')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td>{displayDateTime(a.at,t)}</td>
                <td>{a.actorName || t('Cont indisponibil', 'Account unavailable')}</td>
                <td>
                  <strong>{humanAction(a.action)}</strong>

                </td>
                <td>{a.action === 'MasterBatchImported' ? t('Nomenclatoare', 'Master data')
                  : a.reportNumber ? t('Decont ', 'Report ') + a.reportNumber
                  : a.entity?.startsWith('Legal:') ? t('Document juridic', 'Legal document')
                  : /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(a.entity || '') ? t('Înregistrare', 'Record') : a.entity}</td>
                <td>
                  <p>{a.reason || t('Fără motiv suplimentar', 'No additional reason')}</p>
                  <details className="audit-change-details">
                    <summary>{t('Detalii de audit', 'Audit details')}</summary>
                    <p className="small muted">{t('Cod audit', 'Audit code')}: {a.action}</p>
                    <p className="small muted">{t('Referință tehnică', 'Technical reference')}: {a.entity} · {a.actor}</p>
                    <div className="audit-change-grid">
                      <div>
                        <strong>{t('Înainte', 'Before')}</strong>
                        <pre className="ocr-text">{a.before || '—'}</pre>
                      </div>
                      <div>
                        <strong>{t('După', 'After')}</strong>
                        <pre className="ocr-text">{a.after || '—'}</pre>
                      </div>
                    </div>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function FinanceDashboard({ t, run, openQueue }: Any) {
  const [rows,R]=useState<Any[]>([]);
  useEffect(()=>{run(async()=>R(await api('/finance/workspace')));},[]);
  const active=rows.filter(r=>r.state!=='CLOSED');
  return <section className="panel lm-data-view lm-finance-overview">
    <div className="section-heading"><h2>{t('Situația Finance','Finance overview')}</h2>
      <button className="secondary" onClick={openQueue}>{t('Deschide Finance','Open Finance')}</button></div>
    <div className="finance-approval-totals">
      <div><small>{t('Deconturi active','Active reports')}</small><strong>{active.length}</strong></div>
      <div><small>{t('Personal de aprobat','Personal awaiting approval')}</small><strong>{formatMoney(sum(active.map(r=>r.pendingPersonal)),t('ro-RO','en-GB'))+' RON'}</strong></div>
      <div><small>{t('Card de aprobat','Card awaiting approval')}</small><strong>{formatMoney(sum(active.map(r=>r.pendingCard)),t('ro-RO','en-GB'))+' RON'}</strong></div>
    </div>
  </section>;
}

export function FinanceRouting({ report, t, run, refresh, reason, onDirty }: Any) {
  const [users,U]=useState<Any[]>([]);
  const [employee,E]=useState(report.employeeId);
  const [manager,M]=useState(report.approvalOverrideManagerId||'');
  const initialLines=()=>Object.fromEntries(report.lines.map((l:Any)=>[l.id,l.approvalManagerId||'']));
  const [lineManagers,LM]=useState<Record<string,string>>(initialLines);
  useEffect(()=>{run(async()=>U(await api('/directory')));},[]);
  useEffect(()=>{E(report.employeeId);M(report.approvalOverrideManagerId||'');LM(initialLines());},[report.id,report.version]);
  const dirty=employee!==report.employeeId||manager!==(report.approvalOverrideManagerId||'')
    ||report.lines.some((l:Any)=>(lineManagers[l.id]||'')!==(l.approvalManagerId||''));
  useEffect(()=>{onDirty?.(dirty);},[dirty]);
  useEffect(()=>()=>onDirty?.(false),[]);
  const managers=users.filter(u=>u.roles.includes('Manager')&&u.id!==employee);
  const names=(value:string)=>users.find(u=>u.id===value)?.name||value;
  const choices=(selected:string)=><>
    {selected&&!managers.some(u=>u.id===selected)&&<option value={selected}>{names(selected)} · {t('indisponibil','unavailable')}</option>}
    {managers.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
  </>;
  return <section data-ui-workflow="finance-routing" className="finance-routing-editor">
    <h3>{t('Angajat și aprobatori','Employee and approvers')}</h3>
    <div className="form-grid">
      <Field name={t('Angajat','Employee')}><select value={employee} onChange={e=>E(e.target.value)}>
        {!users.some(u=>u.id===employee)&&<option value={employee}>{report.employeeName||employee}</option>}
        {users.filter(u=>u.roles.includes('Employee')).map(u=><option key={u.id} value={u.id}>{u.name} · {u.worker}</option>)}
      </select></Field>
      <Field name={t('Aprobator implicit','Default approver')}><select value={manager} onChange={e=>M(e.target.value)}>
        <option value="">{t('Automat conform regulilor existente','Automatic using existing rules')}</option>{choices(manager)}
      </select></Field>
    </div>
    {report.lines.length>0&&<div className="table-wrap finance-ledger-scroll"><table className="finance-approval-plan-table">
      <thead><tr><th>{t('Bon','Receipt')}</th><th>{t('Descriere','Description')}</th><th>{t('Sumă','Amount')}</th><th>{t('Aprobator','Approver')}</th></tr></thead>
      <tbody>{report.lines.map((l:Any)=><tr key={l.id}>
        <td>{l.position}</td><td>{l.data.supplier||l.data.description}</td><td>{formatMoney(l.data.amount,t('ro-RO','en-GB'))} {l.data.currency}</td>
        <td><select aria-label={t('Aprobator bon','Receipt approver')+' '+l.position} value={lineManagers[l.id]||''}
          onChange={e=>LM(old=>({...old,[l.id]:e.target.value}))}>
          <option value="">{t('Aprobator implicit','Default approver')}</option>{choices(lineManagers[l.id]||'')}
        </select></td>
      </tr>)}</tbody></table></div>}

    <button className="primary" disabled={!dirty||reason.trim().length<3}
      onClick={()=>run(async()=>{await api('/finance/reports/'+report.id+'/approval-plan','POST',{
        version:report.version,employeeId:employee,managerId:manager||null,
        lines:report.lines.map((l:Any)=>({lineId:l.id,managerId:lineManagers[l.id]||null})),reason,
      });await refresh();})}>{t('Salvează angajatul și aprobatorii','Save employee and approvers')}</button>
  </section>;
}
