import { displayDateTime, displayDate, eventTitle, uiLabel, importErrorMessage, auditActions } from './i18n.mjs';
import { formatMoney, parseFinancialJson, compare, sum } from './decimal.mjs';
import { stateText } from './ReportDisplay';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { Field, validateFields } from './Fields';
import { DataTable } from './components/ui/DataTable';
import { reportPage } from './reportView.mjs';
import { reportingGroupTotals, reportingGroupRows } from './reportingView.mjs';
import { StatePanel } from './components/ui/StatePanel';
import { Search, ChevronLeft, ChevronRight, ArrowDown, X } from 'lucide-react';
import { TableHeader, TableBody, TableRow, TableHead, TableCell } from './components/ui/table';
import { NativeSelect } from './components/ui/select';
import { Input } from './components/ui/input';
import { WorkspaceSearch, WorkspacePager } from './components/ui/WorkspaceListControls';
import { workspacePageWindow, workspaceTextMatches } from './workspaceCatalog.mjs';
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
        'Folosește coduri de centre de cost existente și coduri Worker ale managerilor activi. Importul este verificat integral înainte de confirmare.',
        'Use existing cost centre codes and active manager Worker codes. The entire import is validated before confirmation.'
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
          <Field validationKey="importReason" name={t('Motiv import', 'Import reason')}>
            <input value={reason} onChange={(e) => Reason(e.target.value)} minLength={3} />
          </Field>
          <button className="primary" type="button"
            disabled={!preview.count || preview.errors.length !== 0}
            onClick={e => {
              if(!validateFields(e.currentTarget.closest('section'),[{key:'importReason',message:reason.trim().length<3?t('Motiv import: introdu minimum 3 caractere.','Import reason: enter at least 3 characters.'):''}]))return;
              run(async () => {
              await api('/admin/cost-center-owners/import/confirm', 'POST', {
                rows: preview.rows, reason,
              });
              Preview(null);
              Reason('');
              await refresh();
            });}}>
            {t('Confirmă importul responsabililor', 'Confirm owner import')}
          </button>
        </>
      )}
    </section>
  );
}
export function Assignments({ t, run, section = 'organization', busy = false }: Any) {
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
    [end, E] = useState(new Date().toISOString().slice(0, 10)),
    [endReason, EndReason] = useState(''),
    [query, Query] = useState(''),[page, Page] = useState(0),[scope, Scope] = useState('all'),
    [loaded, Loaded] = useState(false),[failed, Failed] = useState(false);
  const load = async () => {
    try {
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
    Loaded(true);Failed(false);
    }catch(error){Failed(true);throw error;}
  };
  useEffect(() => {
    run(load);
  }, []);
  const day=new Date().toISOString().slice(0,10);
  const userById=new Map(users.map(user=>[user.id,user]));
  const ownerByCode=new Map(owners.map(owner=>[owner.costCenterCode,owner]));
  const hasOwner=(centre:Any)=>{
    const saved=ownerByCode.get(centre.code);
    const user=saved&&userById.get(saved.managerId);
    return !!user?.active&&user.roles?.includes('Manager');
  };
  const effective=(row:Any)=>row.active!==false&&row.from<=day&&(!row.to||row.to>=day);
  const centres=costCentres.filter(centre=>workspaceTextMatches([centre.code,centre.nameRo,centre.nameEn,userById.get(ownerByCode.get(centre.code)?.managerId)?.name],query)&&
    (scope==='all'||(scope==='attention'?!hasOwner(centre):hasOwner(centre))));
  const assignments=rows.filter(row=>workspaceTextMatches([userById.get(row.userId)?.name,userById.get(row.managerId)?.name,row.organizationCode,row.from,row.to],query)&&
    (scope==='all'||(scope==='active'?effective(row):!effective(row))));
  const result=workspacePageWindow(ownerPage?centres:assignments,page,25);
  const locked=busy||!loaded||failed;
  const counts=ownerPage?[costCentres.length,costCentres.filter(hasOwner).length,costCentres.filter(c=>!hasOwner(c)).length]:[rows.length,rows.filter(effective).length,rows.filter(r=>!effective(r)).length];
  const changeScope=(value:string)=>{Scope(value);Page(0);};
  const listControls=<>
    <div className="actions lm-operation-scopes" role="group" aria-label={t('Filtru listă','List filter')}>
      {[['all',t('Toate','All'),counts[0]], [ownerPage?'assigned':'active',ownerPage?t('Cu manager activ','With active manager'):t('În vigoare','Effective'),counts[1]],
      [ownerPage?'attention':'other',ownerPage?t('Necesită verificare','Needs review'):t('În afara perioadei active','Outside active period'),counts[2]]].map(([value,label,count])=><button type="button" className="secondary" key={String(value)} aria-pressed={scope===value} disabled={busy} onClick={()=>changeScope(String(value))}>{label} ({loaded?count:'—'})</button>)}
    </div>
    <WorkspaceSearch t={t} label={ownerPage?t('Caută centru de cost sau manager','Search cost centre or manager'):t('Caută angajat, manager, organizație sau dată','Search employee, manager, organization or date')} value={query} onChange={v=>{Query(v);Page(0);}} disabled={busy}/>
  </>;
  return (
    <section className="panel lm-data-view lm-assignments-workspace">
      <h1>
        {ownerPage ? t('Responsabili pe centre de cost','Cost-centre approval owners') : t('Alocări organizaționale','Organization assignments')}
      </h1>
      <p className="small muted">{t(
        'Responsabilul de aprobare se alege din proprietarul centrului de cost, nu din managerul organizațional. Pentru mai multe centre se însumează cheltuielile în RON pentru fiecare centru.',
        'Approval follows the cost centre owner, not the organisational manager. Multiple receipt amounts are summed in RON by cost centre.'
      )}</p>
      {failed&&<p role="alert" className="issue warning">{t('Datele nu au putut fi actualizate. Modificările sunt blocate până la o citire reușită.','Data could not be refreshed. Changes are blocked until a successful read.')}</p>}
      {!loaded&&!failed&&<p role="status">{t('Se încarcă datele…','Loading data…')}</p>}
      <button type="button" className="secondary" disabled={busy} onClick={()=>run(load)}>{t('Actualizează datele','Refresh data')}</button>
      {!ownerPage && <>
      <h2>{t('Alocări organizaționale (independente de aprobare)', 'Organisation assignments (not approval routing)')}</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if(locked)return;
          if(!validateFields(e.currentTarget,[
            {key:'userId',message:!form.userId?t('Angajat: selectează angajatul.','Employee: select the employee.'):''},
            {key:'managerId',message:!form.managerId||form.userId===form.managerId?t('Manager: selectează un manager diferit de angajat.','Manager: select a manager different from the employee.'):''},
            {key:'to',message:form.to&&form.to<form.from?t('Valabil până la: data nu poate preceda începutul.','Effective to: cannot precede the start date.'):''},
            {key:'reason',message:form.reason.trim().length<3?t('Motiv: introdu minimum 3 caractere.','Reason: enter at least 3 characters.'):''}
          ]))return;
          run(async () => {
            await api('/admin/assignments', 'POST', { ...form, to: form.to || null });
            await load();
          });
        }}
      >
        <fieldset disabled={locked} className="lm-operation-fieldset">
        <div className="form-grid">
          {['userId', 'managerId'].map((k) => (
            <Field key={k} validationKey={k} name={k === 'userId' ? t('Angajat', 'Employee') : t('Manager organizațional', 'Organisational manager')}>
              <select
                required
                value={form[k]}
                onChange={(e) => F({...form,[k]:e.target.value,...(k==='userId'&&e.target.value===form.managerId?{managerId:''}:{})})}
              >
                <option value="">{t('Selectează', 'Select')}</option>
                {users
                  .filter((u) => u.active && (k === 'userId' || (u.roles.includes('Manager')&&u.id!==form.userId)))
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </Field>
          ))}
          {['organizationCode', 'from', 'to', 'reason'].map((k) => (
            <Field key={k} validationKey={k} name={({organizationCode:t('Cod organizație (opțional)','Organisation code (optional)'),from:t('Valabil din','Effective from'),to:t('Valabil până la (opțional)','Effective to (optional)'),reason:t('Motiv','Reason')} as Any)[k]}>
              <input
                type={['from', 'to'].includes(k) ? 'date' : 'text'}
                required={['from', 'reason'].includes(k)}
                min={k==='to'?form.from:undefined}
                minLength={k==='reason'?3:undefined}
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
        <button className="primary" disabled={locked}>{t('Creează alocarea', 'Create assignment')}</button>
        </fieldset>
      </form>
      </>}
      {ownerPage && <>
      <details className="lm-operation-disclosure"><summary>{t('Import responsabilități din fișier','Import ownership from file')}</summary>
        <CostCenterOwnerImport t={t} run={run} refresh={load}/>
      </details>
      <section className="cost-centre-ownership" aria-label={t('Manageri responsabili de centrele de cost', 'Cost centre owner managers')}>
        <h2>{t('Responsabili pentru aprobarea deconturilor', 'Expense approval owners')}</h2>
        <p className="small muted">{t(
          'Fiecare centru de cost trebuie să aibă un manager activ cu rol Manager. Salvează modificările cu motiv; deconturile aflate în aprobare vor fi rerutate când responsabilul se schimbă.',
          'Every cost centre requires an active Manager owner. Record a reason when assigning one; pending approvals are rerouted when ownership changes.'
        )}</p>
        {listControls}
        <Field validationKey="ownerReason" name={t('Motivul modificării responsabilului', 'Reason for changing owner')}>
          <input type="text" value={ownerReason} required disabled={locked}
            onChange={(e) => OwnerReason(e.target.value)} />
        </Field>
        <div className="cost-centre-owner-list">
          {result.rows.map((centre: Any) => {
            const saved = ownerByCode.get(centre.code);
            const selected = chosenOwners[centre.code] ?? saved?.managerId ?? '';
            return (
              <div className="cost-centre-owner-row" key={centre.id}>
                <div>
                  <strong>{centre.code}</strong>
                  <p className="small muted">{t(centre.nameRo, centre.nameEn)}</p>
                  <span className="lm-operation-status" data-tone={hasOwner(centre)?'success':'warning'}>{hasOwner(centre)?t('Manager activ','Active manager'):t('Responsabil de verificat','Owner needs review')}</span>
                  {chosenOwners[centre.code]!=null&&chosenOwners[centre.code]!==saved?.managerId&&<small>{t('Modificare nesalvată','Unsaved change')}</small>}
                </div>
                <Field validationKey={'owner:'+centre.code} name={t('Manager responsabil', 'Responsible manager')}>
                  <select value={selected} disabled={locked}
                    aria-label={t('Manager pentru ', 'Manager for ') + centre.code}
                    onChange={(e) => ChooseOwners((old) => ({ ...old, [centre.code]: e.target.value }))}>
                    <option value="">{t('Alege managerul', 'Choose owner')}</option>
                    {users.filter((u) => u.active && u.roles.includes('Manager'))
                      .map((u) => (<option key={u.id} value={u.id}>{u.name}</option>))}
                  </select>
                </Field>
                <button type="button" className="secondary"
                  disabled={locked}
                  onClick={e => {
                    if(!validateFields(e.currentTarget.closest('.cost-centre-ownership'),[
                      {key:'owner:'+centre.code,message:!selected||!userById.get(selected)?.active||!userById.get(selected)?.roles?.includes('Manager')?t('Manager responsabil: selectează un manager activ.','Responsible manager: select an active manager.'):selected===saved?.managerId?t('Manager responsabil: alege alt manager pentru a modifica responsabilitatea.','Responsible manager: choose a different manager to change ownership.'):''},
                      {key:'ownerReason',message:ownerReason.trim().length<3?t('Motivul modificării responsabilului: introdu minimum 3 caractere.','Reason for changing owner: enter at least 3 characters.'):''}
                    ]))return;
                    if(!window.confirm(t('Schimbi responsabilul pentru ','Change approval owner for ')+centre.code+' → '+userById.get(selected)?.name+'? '+t('Aprobările în așteptare pot fi rerutate.','Pending approvals may be rerouted.')))return;
                    run(async () => {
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
                  });}}>
                  {t('Salvează responsabilul', 'Save owner')}
                </button>
              </div>
            );
          })}
        </div>
        {loaded&&result.total===0&&costCentres.length>0&&<p className="muted">{t('Niciun centru nu corespunde filtrelor.','No cost centres match the filters.')}</p>}
        {loaded&&<WorkspacePager t={t} window={result} label={t('centre de cost','cost centres')} onPage={Page} disabled={busy}/>}
        {loaded&&!costCentres.length && <p className="issue warning">{t(
          'Nu există centre de cost active. Configurează întâi nomenclatorul.',
          'There are no active cost centres. Configure the master list first.'
        )}</p>}
      </section>
      </>}
      {!ownerPage && <>
      <h2>{t('Istoricul alocărilor','Assignment history')}</h2>
      {listControls}
      <div className="form-grid">
      <Field validationKey="end" name={t('Data închiderii unei alocări', 'Assignment end date')}>
        <input type="date" value={end} disabled={locked} onChange={(e) => E(e.target.value)} />
      </Field>
      <Field validationKey="endReason" name={t('Motivul închiderii alocării','Assignment closure reason')}>
        <input value={endReason} disabled={locked} onChange={e=>EndReason(e.target.value)} minLength={3}/>
      </Field>
      </div>
      {result.rows.map((a) => (
        <div className="simple-row" key={a.id}>
          <span>
            {userById.get(a.userId)?.name||t('Cont indisponibil','Account unavailable')} →{' '}
            {userById.get(a.managerId)?.name||t('Cont indisponibil','Account unavailable')}
            <small>
              {displayDate(a.from,t)} → {a.to?displayDate(a.to,t):'∞'} · {a.organizationCode}
              {' · '}{effective(a)?t('În vigoare','Effective'):t('În afara perioadei active','Outside active period')}
            </small>
          </span>
          <button
            className="secondary"
            disabled={locked}
            onClick={e => {
              if(!validateFields(e.currentTarget.closest('section'),[
                {key:'end',message:!end?t('Data închiderii: completează data.','Assignment end date: enter the date.'):end<a.from||!!(a.to&&end>=a.to)?t('Data închiderii: alege o dată din perioada alocării, înainte de închiderea existentă.','Assignment end date: choose a date within the assignment period, before its existing end.'):''},
                {key:'endReason',message:endReason.trim().length<3?t('Motivul închiderii alocării: introdu minimum 3 caractere.','Assignment closure reason: enter at least 3 characters.'):''}
              ]))return;
              if(!window.confirm(t('Închizi perioada alocării pentru ','Close assignment period for ')+(userById.get(a.userId)?.name||a.userId)+' · '+displayDate(end,t)+'?'))return;
              run(async () => {
                await api('/admin/assignments/' + a.id + '/retire', 'POST', {
                  to: end,
                  reason: endReason.trim(),
                });
                await load();
              });
            }}
          >
            {t('Închide perioada', 'Close period')}
          </button>
        </div>
      ))}
      {loaded&&!result.total&&<p className="muted">{t('Nicio alocare nu corespunde filtrelor.','No assignments match the filters.')}</p>}
      {loaded&&<WorkspacePager t={t} window={result} label={t('alocări','assignments')} onPage={Page} disabled={busy}/>}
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
  const [readState,ReadState]=useState<'loading'|'ready'|'failed'>('loading');
  const [preferencesFailed,PreferencesFailed]=useState(false);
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
  const loadRows=async()=>{
    ReadState('loading');
    try{const results=await api('/reporting');R(results);ReadState('ready');}
    catch(error){ReadState('failed');throw error;}
  };
  useEffect(() => {
    run(async()=>{
      await Promise.allSettled([loadRows(),(async()=>{
        try{
          const preferences=await api('/preferences/reporting-filters');
          if(preferences&&typeof preferences==='object'){
            if(allowedGroups.includes(preferences.group))G(preferences.group);
            if(typeof preferences.q==='string')Q(preferences.q.slice(0,300));
          }
          SavedReady(true);
        }catch{PreferencesFailed(true);}
      })()]);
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
      {readState==='loading'&&<p role="status">{t('Se încarcă raportarea…','Loading reporting…')}</p>}
      {readState==='failed'&&<p className="issue warning" role="alert">{t('Raportarea nu a putut fi actualizată. Exportul este blocat; rezultatele vechi pot fi depășite.','Reporting could not be refreshed. Export is blocked; previous results may be stale.')}</p>}
      {preferencesFailed&&<p className="small muted" role="status">{t('Preferințele salvate nu au putut fi citite. Poți continua cu filtrele curente.','Saved preferences could not be loaded. Continue with the current filters.')}</p>}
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
        <button type="button" className="secondary" disabled={readState==='loading'} onClick={()=>run(loadRows)}>{t('Actualizează raportarea','Refresh reporting')}</button>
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
        <button type="button" className="secondary" disabled={readState!=='ready'||!scoped.length}
          onClick={download}>
          {t('Exportă rezultatele CSV', 'Export results CSV')}
        </button>
      </div>
      <p className="small muted" role="status">
        {readState==='ready'?scoped.length:'—'} {t('bonuri afișate', 'receipts shown')}
        {filterFeedback ? ' · ' + filterFeedback : ''}
      </p>
      {readState==='ready' && !scoped.length && <StatePanel icon={<Search size={26}/>} tone="info"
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
    [filter, F] = useState<Any>({ q: '', actor: '', action: '', from: '', to: '' }),
    [applied, Applied]=useState<Any|null>(null),[page,Page]=useState(0),[loading,Loading]=useState(false),[failed,Failed]=useState(false);
  const requestId=useRef(0);
  const query = (values:Any) =>
    new URLSearchParams(
      Object.fromEntries(Object.entries(values).filter(([, value]) => !!value)) as Record<
        string,
        string
      >,
    ).toString();
  const load = async (values:Any={...filter}) => {
    const id=++requestId.current;
    Loading(true);Failed(false);
    try {
      const result=await api<Any[]>('/audit?'+query(values));
      if(!Array.isArray(result))throw Error('Invalid audit response');
      if(id===requestId.current){R(result);Applied({...values});Page(0);}
    }catch(error){if(id===requestId.current)Failed(true);throw error;}
    finally{if(id===requestId.current)Loading(false);}
  };
  useEffect(() => {
    run(()=>load());
    return ()=>{requestId.current++;};
  }, []);
  const dirty=!applied||query(applied)!==query(filter);
  const invalid=!!(filter.from&&filter.to&&filter.from>filter.to);
  const result=workspacePageWindow(rows,page,25);
  return (
    <section className="panel lm-data-view">
      <h1>{t('Jurnal de audit', 'Audit log')}</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if(!invalid&&!loading)run(()=>load());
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
          <button className="primary" disabled={loading||invalid}>{t('Caută în audit', 'Search audit')}</button>
          <a className="secondary" aria-disabled={dirty||loading||failed} href={!dirty&&!loading&&!failed&&applied?'/api/audit/export?' + query(applied):undefined}>
            {t('Exportă auditul filtrat CSV', 'Export filtered audit CSV')}
          </a>
          <button type="button" className="secondary" disabled={loading} onClick={() => {
            const blank={ q: '', actor: '', action: '', from: '', to: '' };
            F(blank);
            run(()=>load(blank));
          }}>
            {t('Resetează și afișează toate', 'Reset and show all')}
          </button>
        </div>
      </form>
      {invalid&&<p className="issue warning" role="status">{t('Data finală trebuie să fie după data inițială.','The end date must not precede the start date.')}</p>}
      {dirty&&applied&&!loading&&<p className="small muted" role="status">{t('Filtrele au fost modificate. Aplică-le înainte de export; lista păstrează ultima căutare.','Filters changed. Apply them before exporting; the list retains the last search.')}</p>}
      {loading&&<p role="status">{t('Se încarcă auditul…','Loading audit…')}</p>}
      {failed&&<p role="alert" className="issue warning">{t('Căutarea nu a reușit. Rezultatele anterioare pot fi depășite.','Search failed. Previous results may be stale.')}</p>}
      <p className="small muted" role="status">
        {applied?rows.length:'—'} {t('evenimente în rezultatul citit', 'events in the retrieved result')}.{' '}
        {t(
          'Maximum 1.000 evenimente afișate; exportul include maximum 50.000.',
          'Up to 1,000 displayed events; export includes up to 50,000.',
        )}
      </p>
      <div className="table-wrap" role="region" aria-label={t('Rezultate audit','Audit results')} tabIndex={0}>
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
            {result.rows.map((a) => (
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
      {applied&&!result.total&&!loading&&!failed&&<p className="muted">{t('Niciun eveniment în această căutare.','No events in this search.')}</p>}
      {applied&&<WorkspacePager t={t} window={result} label={t('evenimente','events')} onPage={Page} disabled={loading}/>}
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

export function FinanceRouting({ report, t, run, refresh, reason, onReasonChange, onDirty }: Any) {
  const [users,U]=useState<Any[]>([]);
  const [directoryState,DirectoryState]=useState<'loading'|'ready'|'failed'>('loading');
  const [saving,Saving]=useState(false);
  const [employee,E]=useState(report.employeeId);
  const [manager,M]=useState(report.approvalOverrideManagerId||'');
  const initialLines=()=>Object.fromEntries(report.lines.map((l:Any)=>[l.id,l.approvalManagerId||'']));
  const [lineManagers,LM]=useState<Record<string,string>>(initialLines);
  const loadDirectory=()=>run(async()=>{
    DirectoryState('loading');
    try{U(await api('/directory'));DirectoryState('ready');}
    catch(error){DirectoryState('failed');throw error;}
  });
  useEffect(()=>{void loadDirectory();},[]);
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
    {directoryState==='loading'&&<small role="status">{t('Se încarcă aprobatorii…','Loading approvers…')}</small>}
    {directoryState==='failed'&&<div role="alert" className="issue warning">{t('Lista aprobatorilor nu este disponibilă.','Approver directory is unavailable.')} <button type="button" className="secondary" onClick={()=>void loadDirectory()}>{t('Reîncearcă','Retry')}</button></div>}
    <div className="form-grid">
      <Field name={t('Angajat','Employee')}><select disabled={saving||directoryState!=='ready'} value={employee} onChange={e=>E(e.target.value)}>
        {!users.some(u=>u.id===employee)&&<option value={employee}>{report.employeeName||employee}</option>}
        {users.filter(u=>u.roles.includes('Employee')).map(u=><option key={u.id} value={u.id}>{u.name} · {u.worker}</option>)}
      </select></Field>
      <Field name={t('Aprobator implicit','Default approver')}><select disabled={saving||directoryState!=='ready'} value={manager} onChange={e=>M(e.target.value)}>
        <option value="">{t('Automat conform regulilor existente','Automatic using existing rules')}</option>{choices(manager)}
      </select></Field>
    </div>
    {report.lines.length>0&&<div className="table-wrap finance-ledger-scroll"><table className="finance-approval-plan-table">
      <thead><tr><th>{t('Bon','Receipt')}</th><th>{t('Descriere','Description')}</th><th>{t('Sumă','Amount')}</th><th>{t('Aprobator','Approver')}</th></tr></thead>
      <tbody>{report.lines.map((l:Any)=><tr key={l.id}>
        <td>{l.position}</td><td>{l.data.supplier||l.data.description}</td><td>{formatMoney(l.data.amount,t('ro-RO','en-GB'))} {l.data.currency}</td>
        <td><select aria-label={t('Aprobator bon','Receipt approver')+' '+l.position} value={lineManagers[l.id]||''} disabled={saving||directoryState!=='ready'}
          onChange={e=>LM(old=>({...old,[l.id]:e.target.value}))}>
          <option value="">{t('Aprobator implicit','Default approver')}</option>{choices(lineManagers[l.id]||'')}
        </select></td>
      </tr>)}</tbody></table></div>}

    {onReasonChange&&<Field name={t('Motiv / comentariu obligatoriu','Required reason / comment')}><input value={reason} required minLength={3} onChange={e=>onReasonChange(e.target.value)} placeholder={t('Minimum 3 caractere','At least 3 characters')}/></Field>}
    <button type="button" className="primary" disabled={!dirty||reason.trim().length<3||saving||directoryState!=='ready'}
      onClick={()=>run(async()=>{Saving(true);try{await api('/finance/reports/'+report.id+'/approval-plan','POST',{
        version:report.version,employeeId:employee,managerId:manager||null,
        lines:report.lines.map((l:Any)=>({lineId:l.id,managerId:lineManagers[l.id]||null})),reason:reason.trim(),
      });await refresh();}finally{Saving(false);}})}>{t('Salvează angajatul și aprobatorii','Save employee and approvers')}</button>
  </section>;
}
