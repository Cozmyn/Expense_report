import { displayDate, displayDateTime, eventTitle } from './i18n.mjs';
import { useEffect, useRef, useState } from 'react';
import { Plus, ArrowUpRight, Upload, Download, Building2, FolderOpen, ReceiptText, CreditCard, Percent, ArrowLeftRight, Calculator, Store, ListChecks, Settings2, Globe2, FileText, Network, ShieldCheck, Bell, type LucideIcon } from 'lucide-react';
import { api, LocalizedRequestError, localizeRequestError } from './api';
import { passwordProblems } from './formValidation.mjs';
import { useVerifiedRead } from './useVerifiedRead';
import { Field, validateFields } from './Fields';
import { roleLabel } from './UiLabels';
import { money } from './ReportDisplay';
import { minimum, compare, masterJson } from './decimal.mjs';
import { ConfigurationImport } from './PlatformPages';
import { WorkspaceSearch, WorkspacePager } from './components/ui/WorkspaceListControls';
import { workspacePageWindow, workspaceTextMatches } from './workspaceCatalog.mjs';

type Any = Record<string, any>;
type Master = Any;
const today = () => new Date().toISOString().slice(0, 10);

const masterKinds: Record<string, [string, string]> = {
  costCenters: ['Centre de cost', 'Cost centres'],
  projects: ['Proiecte', 'Projects'],
  expenseTypes: ['Tipuri de cheltuieli', 'Expense types'],
  cards: ['Carduri companie', 'Company cards'],
  vat: ['Cote și mapări TVA', 'VAT rates & mappings'],
  fx: ['Cursuri interne', 'Internal FX rates'],
  accounting: ['Mapări contabile', 'Accounting mappings'],
  suppliers: ['Furnizori', 'Suppliers'],
  fieldRules: ['Reguli de câmpuri', 'Field rules'],
  erpSettings: ['Setări export ERP', 'ERP export settings'],
  countries: ['Țări', 'Countries'],
  documentTypes: ['Tipuri document', 'Document types'],
  organizationUnits: ['Unități organizaționale', 'Organization units'],
  policies: ['Politici interne', 'Internal policies'],
  notificationRules: ['Notificări și remindere', 'Notifications and reminders'],
};
const notificationEvents: Record<string,[string,string]> = {
  default:['Canale implicite','Default channels'],
  Submitted:['Decont trimis spre aprobare','Report submitted'],
  ReapprovalRequired:['Reaprobare necesară','Reapproval required'],
  approve:['Decont aprobat de manager','Manager approval'],
  PaymentSubmitted:['Rambursare transmisă spre plată','Reimbursement submitted'],
  ManagerDigest:['Rezumat zilnic manager (08:00)','Daily manager digest (08:00)'],
  DraftReminder:['Ciornă nefinalizată (3 și 7 zile)','Unfinished draft (3 and 7 days)'],
  CriticalFailure:['Operațiune critică eșuată','Critical operation failure'],
  reminders:['Intervale și escalare în aplicație','In-app intervals and escalation']
};
const masterFields: Record<string, string[]> = {
  costCenters: ['erpCode'],
  projects: ['erpCode'],
  expenseTypes: [],
  cards: ['lastFour', 'issuer', 'currency'],
  vat: ['rate', 'salesTaxGroup', 'itemTaxGroup', 'deductible50Code', 'nonDeductible50Code'],
  fx: ['ronRate'],
  accounting: ['mainAccount', 'localAccount', 'subAccount', 'vehicle', 'repair'],
  suppliers: ['vendorAccount'],
  fieldRules: [
    'field',
    'state',
    'priority',
    'country',
    'documentType',
    'category',
    'payment',
    'currency',
  ],
  countries: [],
  documentTypes: [],
  organizationUnits: ['parentCode'],
  policies: [
    'cui',
    'vatZeroTolerance',
    'maxFileMb',
    'maxReportMb',
    'requireCardMatchBeforeApproval',
    'requireReapprovalOnPersonalIncrease',
  ],
  notificationRules: [
    'inApp',
    'email',
    'afterHours',
    'repeatHours',
    'escalateHours',
    'escalationRole',
  ],
  erpSettings: [
    'roundingAccount',
    'roundingLocal',
    'filenamePattern',
    'approvalReference',
    'clearingAccount',
    'clearingLocal',
    'vatAccount',
    'vatLocal',
    'otherCarNonDedAccount',
    'repairNonDedAccount',
    'repairNonDedLocal',
    'exportDate',
    'exportDateFormat',
    'businessUnit',
    'objective',
    'site',
    'productionLine',
    'exportCurrency',
    'documentNumber',
    'dueDate',
  ],
};
const fieldNames: Record<string, [string, string]> = {
  filenamePattern: [
    'Șablon nume fișier ({number}, {cycle}, {date})',
    'Filename pattern ({number}, {cycle}, {date})',
  ],
  parentCode: ['Cod organizație părinte', 'Parent organization code'],
  cui: ['CUI companie (cod company)', 'Company VAT ID (code company)'],
  vatZeroTolerance: ['Toleranță bază 0% (RON)', '0% base tolerance (RON)'],
  maxFileMb: ['Limită fișier (MB)', 'File limit (MB)'],
  maxReportMb: ['Limită decont (MB)', 'Report limit (MB)'],
  requireReapprovalOnPersonalIncrease: [
    'Reaprobare la creșterea rambursării',
    'Reapprove reimbursement increases',
  ],
  requireCardMatchBeforeApproval: ['Reconciliere înainte de manager', 'Reconcile before manager'],
  inApp: ['Notificări în aplicație', 'In-app notifications'],
  email: ['Notificări email', 'Email notifications'],
  afterHours: ['Reminder după ore', 'Reminder after hours'],
  repeatHours: ['Repetare după ore', 'Repeat after hours'],
  escalateHours: ['Escalare după ore', 'Escalate after hours'],
  escalationRole: ['Rol escalare', 'Escalation role'],
  erpCode: ['Cod ERP', 'ERP code'],
  ownerId: ['ID titular card', 'Card owner ID'],
  lastFour: ['Ultimele 4 cifre', 'Last four digits'],
  issuer: ['Emitent card', 'Card issuer'],
  rate: ['Cotă TVA (%)', 'VAT rate (%)'],
  salesTaxGroup: ['Grup TVA', 'Sales tax group'],
  itemTaxGroup: ['Cod TVA', 'Item tax group'],
  deductible50Code: ['Cod deductibil 50%', '50% deductible code'],
  nonDeductible50Code: ['Cod nedeductibil 50%', '50% non-deductible code'],
  ronRate: ['Valoarea în RON pentru 1 unitate', 'RON value per currency unit'],
  mainAccount: ['Cont GL', 'GL account'],
  localAccount: ['Cont local', 'Local account'],
  subAccount: ['Subcont', 'Sub account'],
  vehicle: ['Cheltuială auto', 'Vehicle expense'],
  repair: ['Reparații auto', 'Vehicle repairs'],
  vendorAccount: ['Cont furnizor ERP', 'ERP vendor account'],
  field: ['Câmp vizat', 'Target field'],
  state: ['Obligatoriu / opțional / neaplicabil', 'Required / optional / not applicable'],
  priority: ['Prioritate', 'Priority'],
  country: ['Condiție: țară', 'Condition: country'],
  documentType: ['Condiție: tip document', 'Condition: document type'],
  category: ['Condiție: categorie', 'Condition: category'],
  payment: ['Condiție: plată', 'Condition: payment'],
  currency: ['Condiție: monedă', 'Condition: currency'],
  approvalReference: ['Referința aprobării regulilor', 'Rule approval reference'],
  clearingAccount: ['Cont decontare GL', 'Clearing GL account'],
  roundingAccount: ['Cont rotunjire', 'Rounding account'],
  roundingLocal: ['Cont local rotunjire', 'Rounding local account'],
  clearingLocal: ['Cont local decontare', 'Clearing local account'],
  vatAccount: ['Cont GL TVA', 'VAT GL account'],
  vatLocal: ['Cont local TVA', 'VAT local account'],
  otherCarNonDedAccount: ['GL auto nedeductibil', 'Non-deductible vehicle GL'],
  repairNonDedAccount: ['GL reparații nedeductibile', 'Non-deductible repair GL'],
  repairNonDedLocal: ['Cont local reparații nedeductibile', 'Non-deductible repair local account'],
  exportDate: ['Data ERP (opțional)', 'ERP date (optional)'],
  exportDateFormat: ['Format dată export (yyyy-MM-dd, dd.MM.yyyy, dd/MM/yyyy, MM/dd/yyyy)', 'Export date format (yyyy-MM-dd, dd.MM.yyyy, dd/MM/yyyy, MM/dd/yyyy)'],
  businessUnit: ['Unitate organizațională (opțional)', 'Business unit (optional)'],
  objective: ['Obiectiv (opțional)', 'Objective (optional)'],
  site: ['Locație (opțional)', 'Site (optional)'],
  productionLine: ['Linie producție (opțional)', 'Production line (optional)'],
  exportCurrency: ['Monedă ERP (opțional)', 'ERP currency (optional)'],
  documentNumber: ['Număr document ERP (opțional)', 'ERP document number (optional)'],
  dueDate: ['Data scadenței (opțional)', 'Due date (optional)'],
};
export function MasterPage({ t, run, refresh, section = 'master', onImport, onManual }: Any) {
  const allowed = section === 'erp' ? ['erpSettings'] : section === 'policies' ? ['fieldRules','policies'] :
    section === 'notifications' ? ['notificationRules'] : section === 'import' ? Object.keys(masterKinds) :
    Object.keys(masterKinds).filter(k => !['erpSettings','fieldRules','policies','notificationRules'].includes(k));
  const visibleKinds = Object.fromEntries(allowed.map(k => [k, masterKinds[k]]));
  const importing = section === 'import';
  const [rows, R] = useState<Any[]>([]),
    [kind, K] = useState(allowed[0]),
    [form, F] = useState<Any>({
      code: '',
      nameRo: '',
      nameEn: '',
      from: today(),
      to: '',
      active: true,
      reason: '',
    }),
    [values, V] = useState<Any>({}),
    [retireDate, RD] = useState(today()),
    [people, People] = useState<Any[]>([]),
    [query, Query] = useState(''),
    [showHistory, ShowHistory] = useState(false),
    [editorOpen, EditorOpen] = useState(false),
    [priorVersion,PriorVersion]=useState<Any|null>(null),[recordPage,RecordPage]=useState(0);
  const icons:Record<string,LucideIcon>={costCenters:Building2,projects:FolderOpen,expenseTypes:ReceiptText,cards:CreditCard,vat:Percent,fx:ArrowLeftRight,accounting:Calculator,suppliers:Store,fieldRules:ListChecks,erpSettings:Settings2,countries:Globe2,documentTypes:FileText,organizationUnits:Network,policies:ShieldCheck,notificationRules:Bell};
  const active=(m:Any)=>m.active&&m.from<=today()&&(!m.to||m.to>=today());
  const resetEditor=(next:string)=>{K(next);V({});F({code:'',nameRo:'',nameEn:'',from:today(),to:'',active:true,reason:''});Query('');RecordPage(0);PriorVersion(null);EditorOpen(false);};
  const prepareVersion=(m:Any)=>{
    let data:Any={};try{data=JSON.parse(m.json||'{}');}catch{}
    V({...data,...(data.conditions||{})});
    const next=m.to?new Date(Date.parse(m.to+'T00:00:00Z')+86400000).toISOString().slice(0,10):'';
    PriorVersion(m);
    F({code:m.code,nameRo:m.nameRo,nameEn:m.nameEn,from:next,to:'',active:true,reason:''});
    EditorOpen(true);
  };
  const gate=useVerifiedRead();
  const [notice,Notice]=useState('');
  const load=()=>gate.read(()=>Promise.all([api('/configuration/masters'),api('/directory')]),([masters,directory])=>{R(masters);People(directory);});
  useEffect(()=>{run(load);},[]);
  const set = (k: string, v: any) => F({ ...form, [k]: v });
  const records=workspacePageWindow(rows.filter(m=>m.kind===kind&&(showHistory||active(m))&&workspaceTextMatches([m.code,m.nameRo,m.nameEn],query))
    .sort((a,b)=>a.code.localeCompare(b.code)||b.from.localeCompare(a.from)),recordPage,25);
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">{t('CONFIGURARE', 'CONFIGURATION')}</span>
          {section === 'notifications' ? <h1>{t('Reguli de notificare','Notification rules')}</h1> :
            <h1>{section === 'import' ? t('Importuri și istoric','Imports & history') :
              section === 'erp' ? t('Configurare ERP','ERP settings') :
              section === 'policies' ? t('Politici și reguli','Policies & rules') :
              t('Master Data','Master data')}</h1>}
          <p>
            {t(
              'Versiuni cu perioade de valabilitate. Închide versiunea anterioară înainte de a crea una nouă.',
              'Effective-dated versions. Close the preceding version before creating a new one.',
            )}
          </p>
        </div>
      </div>
      {(onImport || onManual) && <div className="actions master-mode-tabs">
        {onImport && <button type="button" className="primary" onClick={onImport}><Upload size={18}/>{t('Import nomenclatoare','Import master data')}</button>}
        {onManual && <button type="button" className="secondary" onClick={onManual}>{t('Administrare manuală','Manual administration')}</button>}
      </div>}
      {gate.state==='loading'&&<p role="status">{t('Se încarcă nomenclatoarele…','Loading master records…')}</p>}
      {gate.state==='failed'&&<p role="alert" className="issue warning">{t('Nomenclatoarele sau directorul nu au putut fi verificate. Modificările manuale sunt blocate.','Master records or directory could not be verified. Manual changes are blocked.')}</p>}
      {notice&&<p role="status">{notice}</p>}
      {!importing&&<div className="actions"><button type="button" className="secondary" disabled={gate.saving||gate.state==='loading'} onClick={()=>run(load)}>{t('Actualizează nomenclatoarele','Refresh master records')}</button></div>}
      {importing?<ConfigurationImport
        key={kind}
        kind={kind}
        kinds={visibleKinds}
        onKindChange={(next: string) => resetEditor(next)}
        t={t}
        run={run}
        refresh={async () => {
          await load();
          await refresh();
        }}
      />:<>
      {!editorOpen&&<div className="master-kind-grid" aria-label={t('Tipuri de nomenclatoare','Master data types')}>
        {Object.entries(visibleKinds).map(([k,n])=>{const Icon=icons[k];return <button type="button" key={k} className={'master-kind-card '+(kind===k?'is-current':'')} aria-pressed={kind===k} onClick={()=>resetEditor(k)}>
          <span className="master-kind-icon" aria-hidden="true"><Icon size={18}/></span><span>{t(...n)}</span><strong>{gate.state==='ready'?rows.filter(m=>m.kind===k&&active(m)).length:'—'}</strong>
        </button>;})}
      </div>}
      <section className="panel master-data-panel master-compact lm-data-view">
        <div className="master-data-editor">
        <h2>{t(...visibleKinds[kind])}</h2>
        {['policies', 'notificationRules'].includes(kind) && (
          <p className="receipt-hint">
            {kind === 'policies'
              ? t(
                  'Coduri: company (CUI), uploads (limite), vat (toleranță 0%), workflow (reconciliere). Completează câmpurile aferente codului ales.',
                  'Codes: company (VAT ID), uploads (limits), vat (0% tolerance), workflow (reconciliation). Complete the fields for your selected code.',
                )
              : t(
                  'Alege evenimentul din listă. Regula implicită se aplică atunci când nu există o excepție activă. Modificările sunt versionate.',
                  'Choose an event from the list. The default rule applies when there is no active override. Changes are versioned.',
                )}
          </p>
        )}
        <button type="button" className="secondary" disabled={gate.saving||(!editorOpen&&gate.blocked)} aria-expanded={editorOpen} onClick={()=>EditorOpen(!editorOpen)}>{!editorOpen&&<Plus size={16}/>} {editorOpen?t('Înapoi la înregistrări','Back to records'):t('Adaugă versiune','Add version')}</button>
        <div hidden={!editorOpen}>
        {priorVersion&&!priorVersion.to&&<p className="issue warning" role="status">{t('Versiunea precedentă nu are dată de sfârșit. Închide perioada existentă înainte de a salva una nouă.','The preceding version has no end date. Close its effective period before saving a new one.')}</p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if(!validateFields(e.currentTarget,[{key:'to',message:form.to&&form.to<form.from?t('Valabil până la: data nu poate preceda data de început.','Effective to: date cannot precede the start date.'):''},{key:'reason',message:form.reason.trim().length<3?t('Motivul modificării: minimum 3 caractere.','Reason for change: at least 3 characters.'):''}]))return;
            run(()=>gate.write(async () => {
              const data = { ...values };
              if (kind === 'notificationRules' && form.code !== 'reminders') {
                data.inApp = data.inApp ?? true;
                data.email = data.email ?? true;
              }
              if (kind === 'fieldRules') {
                data.conditions = Object.fromEntries(
                  ['country', 'documentType', 'category', 'payment', 'currency']
                    .filter((k) => data[k])
                    .map((k) => [k, data[k]]),
                );
                for (const key of ['country', 'documentType', 'category', 'payment', 'currency'])
                  delete data[key];
              }
              await api('/configuration/masters', 'POST', {
                ...form,
                kind,
                to: form.to || null,
                json: masterJson(data),
              });
              PriorVersion(null);EditorOpen(false);F(old=>({...old,reason:''}));Notice(t('Versiune creată.','Version created.'));
              await load();
              await refresh();
            }));
          }}
        >
          <div className="form-grid">
            {[
              ['code', t('Cod', 'Code')],
              ['nameRo', t('Denumire în română','Romanian name')],
              ['nameEn', t('Denumire în engleză','English name')],
              ['from', t('Valabil din', 'Effective from')],
              ['to', t('Valabil până la (opțional)', 'Effective to (optional)')],
            ].map(([key, name]) => (
              <Field key={key} validationKey={key} name={name}>
                {kind === 'notificationRules' && key === 'code' ? <select required value={form.code} onChange={e=>{
                  const code=e.target.value;
                  const event=notificationEvents[code];
                  F({...form,code,nameRo:event?.[0]??form.nameRo,nameEn:event?.[1]??form.nameEn});
                  V({});
                }}>
                  <option value="">{t('Alege evenimentul','Choose event')}</option>
                  {Object.entries(notificationEvents).map(([code,names])=><option key={code} value={code}>{t(...names)}</option>)}
                  {form.code&&!notificationEvents[form.code]&&<option value={form.code}>{form.code}</option>}
                </select> : <input
                  type={['from', 'to'].includes(key) ? 'date' : 'text'}
                  value={form[key]}
                  required={key !== 'to'}
                  min={key==='to'?form.from:undefined}
                  onChange={(e) => set(key, e.target.value)}
                />}
              </Field>
            ))}
            {(kind === 'notificationRules'
              ? masterFields[kind].filter(k=>form.code==='reminders' ? !['inApp','email'].includes(k) : ['inApp','email'].includes(k))
              : masterFields[kind]).map((key) => (
              <Field key={key} name={t(...fieldNames[key])}>
                {key === 'ownerId' ? (
                  <select
                    required
                    value={values[key] || ''}
                    onChange={(e) => V({ ...values, [key]: e.target.value })}
                  >
                    <option value="">{t('Selectează titularul', 'Select card owner')}</option>
                    {people.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} · {u.worker}
                      </option>
                    ))}
                  </select>
                ) : [
                    'vehicle',
                    'repair',
                    'inApp',
                    'email',
                    'requireCardMatchBeforeApproval',
                    'requireReapprovalOnPersonalIncrease',
                  ].includes(key) ? (
                  <select
                    value={String(values[key] ?? (key === 'requireReapprovalOnPersonalIncrease' || key === 'inApp' || key === 'email'))}
                    onChange={(e) => V({ ...values, [key]: e.target.value === 'true' })}
                  >
                    <option value="false">{t('Nu', 'No')}</option>
                    <option value="true">{t('Da', 'Yes')}</option>
                  </select>
                ) : key === 'state' ? (
                  <select
                    value={values[key] || ''}
                    required
                    onChange={(e) => V({ ...values, [key]: e.target.value })}
                  >
                    <option value="">{t('Selectează', 'Select')}</option>
                    {['REQUIRED', 'OPTIONAL', 'NOT_APPLICABLE'].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={values[key] ?? ''}
                    type={
                      [
                        'rate',
                        'ronRate',
                        'priority',
                        'vatZeroTolerance',
                        'maxFileMb',
                        'maxReportMb',
                        'afterHours',
                        'repeatHours',
                        'escalateHours',
                      ].includes(key)
                        ? 'number'
                        : 'text'
                    }
                    step="any"
                    onChange={(e) =>
                      V({
                        ...values,
                        [key]:
                          key === 'ronRate'
                            ? e.target.value
                            : [
                                  'rate',
                                  'priority',
                                  'vatZeroTolerance',
                                  'maxFileMb',
                                  'maxReportMb',
                                  'afterHours',
                                  'repeatHours',
                                  'escalateHours',
                                ].includes(key)
                              ? Number(e.target.value)
                              : e.target.value,
                      })
                    }
                  />
                )}
              </Field>
            ))}
          </div>
          <Field validationKey="reason" name={t('Motivul modificării', 'Reason for change')}>
            <input
              required
              minLength={3}
              value={form.reason}
              onChange={(e) => set('reason', e.target.value)}
            />
          </Field>
          <button className="primary" disabled={gate.blocked}>
            <Plus size={16} />
            {t('Creează versiune', 'Create version')}
          </button>
        </form>
        </div>
        </div>
        {!editorOpen&&<div className="queue">
          <h2>{t("Înregistrări existente", "Existing records")}</h2>
          <Field name={t('Caută după cod sau denumire','Search by code or name')}><input type="search" value={query} onChange={e=>{Query(e.target.value);RecordPage(0);}}/></Field>
          <label className="master-history-toggle"><input type="checkbox" checked={showHistory} onChange={e=>{ShowHistory(e.target.checked);RecordPage(0);}}/>{t('Include versiunile istorice și viitoare','Include historical and future versions')}</label>
          <Field name={t('Închidere perioadă la', 'Close period on')}>
            <input type="date" value={retireDate} onChange={(e) => RD(e.target.value)} />
          </Field>
          {records.rows.map((m) => (
              <div className="simple-row master-record-row" key={m.id}>
                <span>
                  <strong>
                    {m.code} · {t(m.nameRo, m.nameEn || m.nameRo)}
                  </strong>
                  <small>
                    <span className={'master-state '+(active(m)?'master-state-active':'master-state-archived')}>{active(m)?t('Activ','Active'):t('În afara valabilității','Outside effective period')}</span> · {displayDate(m.from,t)} → {m.to ? displayDate(m.to,t) : t('Fără termen', 'No end date')}
                  </small>
                </span>
                <div className="actions">
                <button type="button" className="secondary" disabled={gate.blocked} onClick={()=>prepareVersion(m)}>{t('Pregătește versiune nouă','Prepare new version')}</button>
                <button
                  className="secondary"
                  disabled={gate.blocked||!m.active || (!!m.to&&retireDate>=m.to)}
                  onClick={() =>
                    run(()=>gate.write(async () => {
                      const reason=window.prompt(t('Motivul închiderii perioadei','Reason for closing this period'))?.trim();
                      if(!reason||reason.length<3)return;
                      await api('/configuration/masters/' + m.id + '/retire', 'POST', {
                        to: retireDate,
                        reason,
                      });
                      Notice(t('Perioadă închisă.','Period closed.'));
                      await load();
                      await refresh();
                    }))
                  }
                >
                  {t('Închide perioada', 'Close period')}
                </button>
                </div>
              </div>
            ))}
          {gate.state==='ready'&&!records.total&&<p className="muted">{t('Nicio înregistrare în această selecție.','No records in this selection.')}</p>}
          <WorkspacePager t={t} window={records} label={t('versiuni','versions')} onPage={RecordPage}/>
        </div>}
      </section></>}
    </>
  );
}
export function UsersPage({ t, run }: Any) {
  const [users, U] = useState<Any[]>([]),
    [costCentres, CC] = useState<Any[]>([]),
    [form, F] = useState<Any>({
      username: '',
      name: '',
      email: '',
      worker: '',
      costCenter: '',
      managerId: '',
      approvalMode: 'CostCenter',
      fixedApproverId: '',
      active: true,
      roles: ['Employee'],
      password: '',
      reason: '',
    }),
    [id, I] = useState(''),
    [userSearch, UserSearch] = useState(''),
    [userRole, UserRole] = useState(''),
    [userActivity, UserActivity] = useState('all'),
    [resetPassword, ResetPassword] = useState(''),
    [resetReason, ResetReason] = useState(''),
    [editorOpen,EditorOpen]=useState(false),
    [saving,Saving]=useState(false),
    [saved,Saved]=useState(false),
    [userPage,UserPage]=useState(0);
  const blankUser=()=>({username:'',name:'',email:'',worker:'',costCenter:'',managerId:'',approvalMode:'CostCenter',fixedApproverId:'',active:true,roles:['Employee'],password:'',reason:''});
  const clearPrivate=()=>{ResetPassword('');ResetReason('');UnlockReason('');};
  const startNew=()=>{I('');F(blankUser());clearPrivate();Saved(false);EditorOpen(true);};
  const selectUser=(user:Any)=>{I(user.id);F({...user,username:user.userName,password:'',reason:''});clearPrivate();Saved(false);EditorOpen(true);};
  const closeEditor=()=>{I('');F(blankUser());clearPrivate();Saved(false);EditorOpen(false);};
  const [readState,ReadState]=useState<'loading'|'ready'|'failed'>('loading');
  const lock=useRef(false);
  const userForm=useRef<HTMLFormElement>(null);
  const unlockForm=useRef<HTMLFormElement>(null);
  const resetForm=useRef<HTMLFormElement>(null);
  const headingRef=useRef<HTMLHeadingElement>(null);
  const [unlockReason,UnlockReason]=useState('');
  useEffect(()=>{if(editorOpen){headingRef.current?.focus({preventScroll:true});headingRef.current?.scrollIntoView({block:'start',behavior:'instant'});}},[editorOpen,id]);
  const load = async () => {
    ReadState('loading');
    try{
    const [users, masters] = await Promise.all([
      api('/admin/users'), api('/configuration/masters'),
    ]);
    U(users);
    const day = new Date().toISOString().slice(0, 10);
    CC(masters.filter((m: Any) =>
      m.kind === 'costCenters' && m.active && m.from <= day && (!m.to || m.to >= day)));
    ReadState('ready');return users;
    }catch(error){ReadState('failed');throw error;}
  };
  useEffect(() => {
    run(load);
  }, []);
  const set=(k:string,v:any)=>F(old=>({...old,[k]:v,...(k==='username'&&!id?{worker:v}:{})}));
  const errorsFor=(error:unknown,root:HTMLElement|null)=>{
    if(!(error instanceof LocalizedRequestError))return;
    const keys:Record<string,string>={user_identifier:'username',user_name:'name',user_email:'email',password:'password',role:'roles',reason:'reason',cost_center:'costCenter',manager:'managerId',fixed_approver:'fixedApproverId',approval_mode:'approvalMode',self:'active'};
    const key=keys[error.code||''];
    if(key)validateFields(root,[{key,message:localizeRequestError(error,t)}]);
  };
  const submitAccount=(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    if(lock.current||saving||readState!=='ready')return;
    const root=event.currentTarget;
    const code=String(form.username||'').trim();
    if(!validateFields(root,[
      {key:'username',message:!id&&(!code||!/^[a-zA-Z0-9._@+-]+$/.test(code))?t('Cod Worker / utilizator: introdu un cod valid, fără spații.','Worker code / username: enter a valid code without spaces.'):''},
      {key:'name',message:!String(form.name||'').trim()?t('Nume complet: introdu numele.','Full name: enter the name.'):''},
      {key:'email',message:!String(form.email||'').trim()?t('E-mail: introdu adresa.','Email: enter the address.'):''},
      {key:'fixedApproverId',message:form.approvalMode==='Fixed'&&!form.fixedApproverId?t('Aprobator fix: selectează un manager activ.','Fixed approver: select an active manager.'):''},
      {key:'password',message:!id?passwordProblems(form.password||'',t):''},
      {key:'reason',message:id&&String(form.reason||'').trim().length<3?t('Motiv: introdu minimum 3 caractere.','Reason: enter at least 3 characters.'):''},
      {key:'roles',message:!form.roles.length?t('Roluri: selectează cel puțin un rol.','Roles: select at least one role.'):''},
    ]))return;
    lock.current=true;Saving(true);Saved(false);
    run(async()=>{
      try{
        const result=await api('/admin/users'+(id?'/'+id:''),id?'PUT':'POST',{
          ...form,username:code,worker:id?form.worker:code,name:form.name.trim(),email:form.email.trim(),managerId:form.managerId||null
        });
        I(result.id);F(old=>({...old,username:code,worker:id?old.worker:code,password:'',reason:''}));clearPrivate();Saved(true);
        const fresh=await load();
        const user=fresh.find((row:Any)=>row.id===result.id);
        if(user)F({...user,username:user.userName,password:'',reason:''});
      }catch(error){errorsFor(error,root);throw error;}
      finally{lock.current=false;Saving(false);}
    });
  };
  const visibleUsers = users.filter((user) => {
    return workspaceTextMatches([user.userName,user.name,user.email,user.worker,user.costCenter],userSearch) &&
      (!userRole || user.roles?.includes(userRole)) &&
      (userActivity === 'all' || (userActivity === 'active' ? user.active : !user.active));
  });
  const pageSize=30;
  const currentPage=Math.min(userPage,Math.max(0,Math.ceil(visibleUsers.length/pageSize)-1));
  const shown=visibleUsers.slice(currentPage*pageSize,(currentPage+1)*pageSize);
  const selectedUser=users.find(user=>user.id===id);
  const locked=!!selectedUser?.lockoutEnd&&Date.parse(selectedUser.lockoutEnd)>Date.now();
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">{t('ADMINISTRARE', 'ADMINISTRATION')}</span>
          <h1>{t('Utilizatori și acces', 'Users & access')}</h1>
          <p>
            {t(
              'Centrele de cost se atribuie fiecărui angajat. Managerul care aprobă decontul se stabilește automat din proprietarul centrului de cost dominant.',
              'Assign each employee a cost centre. The approval manager is chosen automatically from the owner of the highest-total cost centre.',
            )}
          </p>
        </div>
      </div>
      {readState==='loading'&&<p role="status">{t('Se încarcă utilizatorii…','Loading users…')}</p>}
      {readState==='failed'&&<p className="issue warning" role="alert">{t('Utilizatorii nu au putut fi verificați. Modificările sunt blocate.','Users could not be verified. Changes are blocked.')}</p>}
      {(!editorOpen||readState==='failed')&&<div className="actions"><button type="button" className="secondary" disabled={saving||readState==='loading'} onClick={()=>run(load)}>{t('Actualizează utilizatorii','Refresh users')}</button></div>}
      {/* Employee imports are now a separate Admin destination. */}
      <section className={'panel admin-users-layout lm-data-view '+(editorOpen?'has-editor':'')}>
        {!editorOpen&&<div className="admin-users-list">
        <section className="admin-user-search" aria-label={t('Căutare utilizatori', 'User search')}>
          <div className="section-heading"><h2>{t('Găsește un utilizator', 'Find a user')}</h2><button type="button" className="primary" disabled={saving||readState!=='ready'} onClick={startNew}><Plus size={16} aria-hidden="true"/>{t('Cont nou','New account')}</button></div>
          <div className="form-grid">
            <Field name={t('Caută nume, email, cod sau centru', 'Search name, email, code or centre')}>
              <input type="search" value={userSearch}
                onChange={(event) => {UserSearch(event.target.value);UserPage(0);}} />
            </Field>
            <Field name={t('Rol', 'Role')}>
              <select value={userRole} onChange={(event) => {UserRole(event.target.value);UserPage(0);}}>
                <option value="">{t('Toate rolurile', 'All roles')}</option>
                {['Employee', 'Manager', 'Finance', 'Admin', 'Auditor', 'FinanceReopen', 'OcrTrainer'].map((role) => (
                  <option value={role} key={role}>{roleLabel(role,t)}</option>
                ))}
              </select>
            </Field>
            <Field name={t('Activitate cont', 'Account activity')}>
              <select value={userActivity} onChange={(event) => {UserActivity(event.target.value);UserPage(0);}}>
                <option value="all">{t('Toate conturile', 'All accounts')}</option>
                <option value="active">{t('Active', 'Active')}</option>
                <option value="inactive">{t('Dezactivate', 'Disabled')}</option>
              </select>
            </Field>
          </div>
          <div className="actions">
            <p role="status" className="small muted">
              {readState==='ready'?visibleUsers.length:'—'} {t('din', 'of')} {readState==='ready'?users.length:'—'} {t('utilizatori', 'users')}
            </p>
            <button type="button" className="secondary" onClick={() => {
              UserSearch(''); UserRole(''); UserActivity('all'); UserPage(0);
            }}>
              {t('Resetează filtrele', 'Reset filters')}
            </button>
          </div>
        </section>
        <div className="queue">
          {shown.map((u) => (
            <button
              className={'simple-row row-button user-account-row '+(editorOpen&&u.id===id?'is-selected':'')}
              key={u.id} type="button" disabled={saving||readState!=='ready'} aria-pressed={editorOpen&&u.id===id}
              onClick={()=>selectUser(u)}
            >
              <span>
                <strong>
                  {u.name} <span className="user-activity" data-active={u.active}>{u.active?t('Activ','Active'):t('Dezactivat','Disabled')}</span>
                </strong>
                <small>
                  {u.userName} · {u.email} · {t('Centru de cost', 'Cost centre')}: {u.costCenter || '—'} · {u.approvalMode === 'Fixed'
                    ? t('Aprobator fix', 'Fixed approver') + ': ' + (users.find((m) => m.id === u.fixedApproverId)?.name || '—')
                    : t('Aprobare după centru', 'Cost-centre approval')}
                </small>
              </span>
              <span>{u.roles.map((r: string) => roleLabel(r, t)).join(' · ')}</span>
              <ArrowUpRight size={16} />
            </button>
          ))}
          {readState==='ready'&&!shown.length&&<p className="muted">{t('Nu există utilizatori pentru filtrele selectate.','No users match the selected filters.')}</p>}
        </div>
        {visibleUsers.length>pageSize&&<div className="actions finance-pagination"><button type="button" className="secondary" disabled={currentPage===0} onClick={()=>UserPage(currentPage-1)}>{t('Anterior','Previous')}</button><span>{currentPage*pageSize+1}–{Math.min(visibleUsers.length,(currentPage+1)*pageSize)} / {visibleUsers.length}</span><button type="button" className="secondary" disabled={(currentPage+1)*pageSize>=visibleUsers.length} onClick={()=>UserPage(currentPage+1)}>{t('Următor','Next')}</button></div>}
      </div>}
        {editorOpen&&<div className="admin-users-editor">
        <div className="section-heading"><h2 ref={headingRef} tabIndex={-1}>{id ? t('Editează contul', 'Edit account') : t('Creează un cont', 'Create an account')}</h2>
          <button type="button" className="secondary" disabled={saving} onClick={closeEditor}>{t('Înapoi la utilizatori','Back to users')}</button></div>
        {saved&&<p role="status" className="success">{t('Contul a fost salvat.','Account saved.')}</p>}
        <form ref={userForm} onSubmit={submitAccount}>
          <fieldset disabled={saving||readState!=='ready'} className="account-fields">
          <div className="form-grid">
            {[
              ['username', t('Cod Worker / utilizator', 'Worker code / username')],
              ['name', t('Nume complet', 'Full name')],
              ['email', 'E-mail'],
            ].map(([k, n]) => (
              <Field name={n} key={k} validationKey={k}
                note={k==='username'?(id?t('Identificatorul existent nu se modifică aici.','The existing identifier is not changed here.'):t('Același cod pentru autentificare și Worker.','One code for sign-in and Worker.')):undefined}>
                <input
                  required
                  value={form[k] || ''}
                  type={k === 'email' ? 'email' : 'text'}
                  readOnly={k === 'username' && !!id}
                  autoComplete={k==='email'?'email':k==='username'?'username':'name'}
                  onChange={(e) => set(k, e.target.value)}
                />
              </Field>
            ))}
            <Field validationKey="costCenter" name={t('Centru de cost implicit al angajatului', 'Employee default cost centre')}
              note={t('Se precompletează în antet și în fiecare bon nou; fiecare câmp poate fi modificat independent.',
                      'Prefilled in the report header and each new receipt; both can be changed independently.')}>
              <select value={form.costCenter || ''} onChange={(e) => set('costCenter', e.target.value)}>
                <option value="">{t('Fără centru atribuit', 'No cost centre assigned')}</option>
                {costCentres.map((m: Any) => (
                  <option key={m.id} value={m.code}>{m.code} · {t(m.nameRo, m.nameEn)}</option>
                ))}
              </select>
            </Field>
            <Field validationKey="managerId" name={t('Manager organizațional', 'Organisational manager')}
              note={t('Aprobarea este rutată exclusiv după centrele de cost ale bonurilor.',
                      'Approval is routed exclusively from receipt cost centre ownership.')}>
              <select
                value={form.managerId || ''}
                onChange={(e) => set('managerId', e.target.value)}
              >
                <option value="">{t('Fără manager', 'No manager')}</option>
                {users
                  .filter((u) => u.active && u.roles.includes('Manager') && u.id !== id)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field validationKey="approvalMode" name={t('Regula de aprobare', 'Approval rule')}
              note={t('Implicit, aprobatorul este managerul centrului cu suma cea mai mare. Doar excepțiile nominalizate folosesc un manager fix.',
                      'Normally approval follows the highest-total cost centre. A named fixed manager is an explicit exception.')}>
              <select value={form.approvalMode || 'CostCenter'}
                onChange={(e) => F({ ...form, approvalMode: e.target.value, fixedApproverId: '' })}>
                <option value="CostCenter">{t('În funcție de centrul de cost', 'By cost centre')}</option>
                <option value="Fixed">{t('Manager fix (excepție)', 'Named manager (exception)')}</option>
              </select>
            </Field>
            {form.approvalMode === 'Fixed' && (
              <Field validationKey="fixedApproverId" name={t('Aprobator fix', 'Fixed approver')}
                note={t('Managerul trebuie să fie activ și diferit de angajat.',
                        'The manager must be active and must not be the employee.')}>
                <select required value={form.fixedApproverId || ''}
                  onChange={(e) => set('fixedApproverId', e.target.value)}>
                  <option value="">{t('Alege managerul responsabil', 'Choose responsible manager')}</option>
                  {users.filter((u) => u.active && u.roles.includes('Manager') && u.id !== id)
                    .map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </Field>
            )}
            {!id && (
              <Field validationKey="password" name={t('Parolă temporară', 'Temporary password')} note={t('Minimum 8 caractere: literă mare, literă mică, cifră și simbol.','At least 8 characters: uppercase, lowercase, digit and symbol.')}>
                <input type="password" minLength={8} autoComplete="new-password"
                  required value={form.password}
                  onChange={(e) => set('password', e.target.value)} />
              </Field>
            )}
            <Field validationKey="reason" name={t('Motiv', 'Reason')}>
              <input
                value={form.reason || ''}
                minLength={id?3:undefined}
                required={!!id}
                onChange={(e) => set('reason', e.target.value)}
              />
            </Field>
            <Field validationKey="active" name={t('Acces', 'Access')}>
              <select
                value={String(form.active)}
                onChange={(e) => set('active', e.target.value === 'true')}
              >
                <option value="true">{t('Activ', 'Active')}</option>
                <option value="false">{t('Dezactivat', 'Disabled')}</option>
              </select>
            </Field>
          </div>
          {id&&form.worker!==form.username&&<p className="issue warning">{t('Cont existent: codul Worker istoric este ','Existing account: the historical Worker code is ')}<strong>{form.worker||'—'}</strong>. {t('Nu îl modificăm automat, pentru a păstra legăturile contabile.','It is not changed automatically, to preserve accounting links.')}</p>}
          <Field validationKey="roles" name={t('Roluri','Roles')}><div className="role-picker" role="group" aria-label={t('Roluri','Roles')}>
            {['Employee', 'Manager', 'Finance', 'Admin', 'Auditor', 'FinanceReopen', 'OcrTrainer'].map((role) => (
              <label key={role}>
                <input
                  type="checkbox"
                  checked={form.roles.includes(role)}
                  onChange={(e) =>
                    set(
                      'roles',
                      e.target.checked
                        ? [...form.roles, role]
                        : form.roles.filter((r: string) => r !== role),
                    )
                  }
                />
                {role === 'OcrTrainer' ? t('OCR Trainer – acces avansat OCR', 'OCR Trainer – advanced OCR access') : roleLabel(role,t)}
              </label>
            ))}
          </div></Field>
          <p className="small muted">{t('OCR Trainer este opțional și implicit dezactivat. Permite lucrul cu textul OCR și învățarea numai pe deconturile proprii editabile. Nu acordă drepturi Finance sau acces la alte deconturi.', 'OCR Trainer is optional and disabled by default. It enables OCR text tools and learning only on the user’s own editable reports. It does not grant Finance or access to other reports.')}</p>
          <div className="actions">
            <button className="primary" disabled={readState!=='ready'||saving}>{saving?t('Se salvează…','Saving…'):t('Salvează contul','Save account')}</button>
          </div>
          </fieldset>
        </form>
        {id && (
          <details className="admin-password-reset" onToggle={e=>{if(!e.currentTarget.open)clearPrivate();}}>
            <summary>{t('Securitate și recuperarea accesului','Security and account recovery')}</summary>
            {locked&&<form ref={unlockForm} className="workflow-next-card" onSubmit={event=>{
              event.preventDefault();if(lock.current||saving||readState!=='ready')return;
              if(!validateFields(event.currentTarget,[{key:'reason',message:unlockReason.trim().length<3?t('Motivul deblocării: minimum 3 caractere.','Unlock reason: at least 3 characters.'):''}]))return;
              lock.current=true;Saving(true);run(async()=>{try{await api('/admin/users/'+id+'/unlock','POST',{reason:unlockReason.trim()});UnlockReason('');await load();}finally{lock.current=false;Saving(false);}});
            }}>
              <p>{t('Contul este blocat.','Account is locked.')}</p>
              <Field validationKey="reason" name={t('Motivul deblocării','Unlock reason')}><input required minLength={3} value={unlockReason} onChange={event=>UnlockReason(event.target.value)}/></Field>
              <button type="submit" className="secondary" disabled={readState!=='ready'||saving}>{t('Deblochează contul','Unlock account')}</button>
            </form>}
            <h3>{t('Resetare parolă – acțiune separată', 'Password reset – separate action')}</h3>
            <p className="small muted">
              {t('Resetarea afectează doar utilizatorul selectat și nu modifică celelalte date ale contului.',
                'Reset affects only the selected user and does not modify other account fields.')}
            </p>
            <form ref={resetForm} onSubmit={(event) => {
              event.preventDefault();
              if (lock.current||saving||readState!=='ready') return;
              const root=event.currentTarget;
              if(!validateFields(root,[{key:'password',message:passwordProblems(resetPassword,t)},{key:'reason',message:resetReason.trim().length<3?t('Motivul resetării: minimum 3 caractere.','Reset reason: at least 3 characters.'):''}]))return;
              if (!window.confirm(t('Resetezi parola pentru ', 'Reset password for ') +
                (users.find((user) => user.id === id)?.name || form.username) + '?')) return;
              lock.current=true;Saving(true);
              run(async () => {
                try{
                  await api('/admin/users/' + id + '/reset', 'POST', {
                    password: resetPassword,reason: resetReason.trim(),
                  });
                  clearPrivate();await load();
                }catch(error){errorsFor(error,root);throw error;}finally{lock.current=false;Saving(false);}
              });
            }}>
              <div className="form-grid">
                <Field validationKey="password" name={t('Parolă temporară nouă', 'New temporary password')} note={t('Minimum 8 caractere: literă mare, literă mică, cifră și simbol.','At least 8 characters: uppercase, lowercase, digit and symbol.')}>
                  <input type="password" autoComplete="new-password" required minLength={8}
                    value={resetPassword} onChange={(event) => ResetPassword(event.target.value)} />
                </Field>
                <Field validationKey="reason" name={t('Motivul resetării', 'Reset reason')}>
                  <input required minLength={3} value={resetReason}
                    onChange={(event) => ResetReason(event.target.value)} />
                </Field>
              </div>
              <button type="submit" className="secondary"
                disabled={readState!=='ready'||saving}>
                {t('Confirmă resetarea parolei', 'Confirm password reset')}
              </button>
            </form>
          </details>
        )}
        </div>}
      </section>
    </>
  );
}
export function CardsPage({ t, masters, label, run, open }: Any) {
  const [data, D] = useState<Any>({ transactions: [], matches: [] }),
    [suggestions, S] = useState<Any[]>([]),
    [card, C] = useState(''),
    [csv, Csv] = useState(''),
    [preview, P] = useState<Any | null>(null),
    [tx, Tx] = useState(''),
    [line, L] = useState(''),
    [amount, A] = useState('');
  const load = async () => {
    D(await api('/finance/transactions'));
    S(await api('/finance/suggestions'));
  };
  useEffect(() => {
    run(load);
  }, []);
  const bank = { cardId: card, csv, columns: {} };
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">{t('RECONCILIERE', 'RECONCILIATION')}</span>
          <h1>{t('Carduri și tranzacții', 'Cards & transactions')}</h1>
          <p>
            {t(
              'Importă extrasul, verifică sugestiile și confirmă alocările.',
              'Import a statement, review suggestions and confirm allocations.',
            )}
          </p>
        </div>
      </div>
      <section className="panel">
        <h2>{t('Import extras CSV', 'Import CSV statement')}</h2>
        <a href="/api/finance/transactions/template" className="text-button">
          {t('Descarcă exemplu extras CSV', 'Download example bank statement CSV')}
        </a>
        <Field name={t('Card', 'Card')}>
          <select value={card} onChange={(e) => C(e.target.value)}>
            <option value="">{t('Selectează', 'Select')}</option>
            {masters
              .filter((m: Any) => m.kind === 'cards' && m.active)
              .map((m: Any) => (
                <option key={m.id} value={m.id}>
                  {label(m)}
                </option>
              ))}
          </select>
        </Field>
        <label className="upload-button">
          <Upload size={16} />
          {t('Selectează extrasul CSV', 'Select CSV statement')}
          <input
            type="file"
            accept=".csv"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) Csv(await file.text());
            }}
          />
        </label>
        <p className="muted small">
          {t(
            'Coloane: reference, date, merchant, amount, currency, settledRon. Dată YYYY-MM-DD; separator virgulă; punct zecimal.',
            'Columns: reference, date, merchant, amount, currency, settledRon. Date YYYY-MM-DD; comma separator; decimal point.',
          )}
        </p>
        <textarea
          className="csv-preview"
          value={csv}
          onChange={(e) => Csv(e.target.value)}
          placeholder="reference,date,merchant,amount,currency,settledRon"
        />
        <div className="actions">
          <button
            className="secondary"
            disabled={!card || !csv}
            onClick={() =>
              run(async () => P(await api('/finance/transactions/preview', 'POST', bank)))
            }
          >
            {t('Verifică importul', 'Preview import')}
          </button>
          <button
            className="primary"
            disabled={!preview || preview.duplicates.length > 0}
            onClick={() =>
              run(async () => {
                await api('/finance/transactions/import', 'POST', bank);
                await load();
                P(null);
                Csv('');
              })
            }
          >
            {t('Confirmă importul', 'Confirm import')}
          </button>
        </div>
        {preview && (
          <p>
            {preview.count} {t('tranzacții', 'transactions')} · {preview.duplicates.length}{' '}
            {t('duplicate', 'duplicates')}
          </p>
        )}
      </section>
      <section className="panel queue">
        <h2>{t('Sugestii de asociere', 'Match suggestions')}</h2>
        {suggestions
          .filter((s) => compare(s.remaining, '0') !== 0)
          .map((s) => (
            <div className="transaction" key={s.transaction.id}>
              <div className="simple-row">
                <span>
                  <strong>{s.transaction.merchant}</strong>
                  <small>
                    {s.transaction.reference} · {s.transaction.date}
                  </small>
                </span>
                <strong>
                  {money(s.remaining)} {s.transaction.currency}
                </strong>
              </div>
              {s.candidates.map((candidate: Any) => (
                <div className="suggestion" key={candidate.id}>
                  <span>
                    {t('Potrivire', 'Match')} {candidate.score}/100 · {money(candidate.amount)}
                  </span>
                  <button
                    className="text-button"
                    onClick={() => {
                      Tx(s.transaction.id);
                      L(candidate.id);
                      A(minimum(s.remaining, candidate.amount));
                    }}
                  >
                    {t('Selectează', 'Select')}
                  </button>
                  <button className="text-button" onClick={() => open(candidate.reportId)}>
                    {t('Deschide decontul', 'Open report')}
                  </button>
                </div>
              ))}
            </div>
          ))}
        <div className="form-grid">
          <Field name={t('Tranzacție', 'Transaction')}>
            <select value={tx} onChange={(e) => Tx(e.target.value)}>
              <option value="">{t('Selectează', 'Select')}</option>
              {data.transactions.map((x: Any) => (
                <option key={x.id} value={x.id}>
                  {x.reference} · {x.merchant}
                </option>
              ))}
            </select>
          </Field>
          <Field name={t('ID cheltuială', 'Expense ID')}>
            <input value={line} onChange={(e) => L(e.target.value)} />
          </Field>
          <Field
            name={t('Sumă alocată în moneda tranzacției', 'Allocated transaction currency amount')}
          >
            <input type="number" step="0.01" value={amount} onChange={(e) => A(e.target.value)} />
          </Field>
        </div>
        <button
          className="primary"
          disabled={!tx || !line || !amount}
          onClick={() =>
            run(async () => {
              const s = suggestions.find((s) => s.transaction.id === tx);
              const candidate = s?.candidates.find((l: Any) => l.id === line);
              if (!candidate)
                throw new Error(
                  t('Selectează o cheltuială sugerată.', 'Select a suggested expense.'),
                );
              const detail = await api('/reports/' + candidate.reportId);
              await api('/finance/matches', 'POST', {
                reportId: candidate.reportId,
                version: detail.report.version,
                lineId: line,
                transactionId: tx,
                amount: String(amount),
              });
              await load();
            })
          }
        >
          {t('Confirmă alocarea', 'Confirm allocation')}
        </button>
      </section>
    </>
  );
}
export function DelegationPage({ t, run, busy=false }: Any) {
  const [rows, R] = useState<Any[]>([]),
    [users, U] = useState<Any[]>([]),
    [form, F] = useState({ managerId: '', delegateId: '', from: today(), to: today() }),
    [query,Query]=useState(''),[page,Page]=useState(0),[scope,Scope]=useState('all');
  const gate=useVerifiedRead();
  const load=()=>gate.read(()=>Promise.all([api('/admin/delegations'),api('/admin/users')]),([rows,users])=>{R(rows);U(users);});
  useEffect(()=>{run(load);},[]);
  const userById=new Map(users.map(user=>[user.id,user]));
  const status=(row:Any)=>row.from>today()?'future':row.to<today()?'past':'active';
  const result=workspacePageWindow(rows.filter(row=>(scope==='all'||scope===status(row))&&workspaceTextMatches([userById.get(row.managerId)?.name,userById.get(row.delegateId)?.name,row.from,row.to],query)),page,25);
  const valid=!!form.managerId&&!!form.delegateId&&form.managerId!==form.delegateId&&!!form.from&&!!form.to&&form.from<=form.to;
  return (
    <section className="panel lm-data-view">
      <h1>{t('Delegări de aprobare', 'Approval delegations')}</h1>
      <div className="actions"><button type="button" className="secondary" disabled={busy||gate.saving||gate.state==='loading'} onClick={()=>run(load)}>{t('Actualizează delegările','Refresh delegations')}</button></div>
      {gate.state==='loading'&&<p role="status">{t('Se încarcă delegările…','Loading delegations…')}</p>}
      {gate.state==='failed'&&<p role="alert" className="issue warning">{t('Delegările nu au putut fi verificate. Modificările sunt blocate.','Delegations could not be verified. Changes are blocked.')}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if(busy||gate.blocked)return;
          if(!validateFields(e.currentTarget,[{key:'managerId',message:!form.managerId?t('Manager: selectează managerul.','Manager: select a manager.'):''},{key:'delegateId',message:!form.delegateId||form.managerId===form.delegateId?t('Delegat: selectează un alt manager activ.','Delegate: select a different active manager.'):''},{key:'from',message:!form.from?t('Din: introdu data de început.','From: enter a start date.'):''},{key:'to',message:!form.to||form.to<form.from?t('Până la: introdu o dată egală sau ulterioară datei de început.','To: enter a date on or after the start date.'):''}])||!valid)return;
          run(()=>gate.write(async () => {
            await api('/admin/delegations', 'POST', form);
            F(old=>({...old,delegateId:''}));
            await load();
          }));
        }}
      >
        <div className="form-grid">
          {(['managerId', 'delegateId'] as const).map((k) => (
            <Field key={k} validationKey={k} name={k === 'managerId' ? 'Manager' : t('Delegat', 'Delegate')}>
              <select
                required
                value={form[k]}
                onChange={(e) => F({...form,[k]:e.target.value,...(k==='managerId'&&e.target.value===form.delegateId?{delegateId:''}:{})})}
              >
                <option value="">{t('Selectează', 'Select')}</option>
                {users
                  .filter((u) => u.active && u.roles.includes('Manager')&&(k==='managerId'||u.id!==form.managerId))
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </Field>
          ))}
          {(['from', 'to'] as const).map((k) => (
            <Field key={k} validationKey={k} name={k === 'from' ? t('Din', 'From') : t('Până la', 'To')}>
              <input
                type="date"
                required
                min={k==='to'?form.from:undefined}
                value={form[k]}
                onChange={(e) => F({ ...form, [k]: e.target.value })}
              />
            </Field>
          ))}
        </div>
        <button className="primary" disabled={busy||gate.blocked}>{t('Creează delegare', 'Create delegation')}</button>
      </form>
      <h2>{t('Delegări înregistrate','Recorded delegations')}</h2>
      <div className="actions lm-operation-scopes" role="group" aria-label={t('Perioada delegării','Delegation period')}>
        {([['all','Toate','All'],['active','În vigoare','Effective'],['future','Viitoare','Future'],['past','Expirate','Past']] as const).map(([id,ro,en])=><button key={id} type="button" className="secondary" aria-pressed={scope===id} onClick={()=>{Scope(id);Page(0);}}>{t(ro,en)}</button>)}
      </div>
      <WorkspaceSearch t={t} label={t('Caută manager, delegat sau dată','Search manager, delegate or date')} value={query} onChange={v=>{Query(v);Page(0);}}/>
      {result.rows.map((d) => (
        <div className="simple-row" key={d.id}>
          <span>
            {users.find((u) => u.id === d.managerId)?.name} →{' '}
            {users.find((u) => u.id === d.delegateId)?.name}
            <small>
              {displayDate(d.from,t)} — {displayDate(d.to,t)} · {status(d)==='active'?t('În vigoare','Effective'):status(d)==='future'?t('Viitoare','Future'):t('Expirată','Past')}
            </small>
          </span>
          <button
            className="secondary danger"
            disabled={busy||gate.blocked}
            onClick={() => {
              if(!window.confirm(t('Revoci delegarea pentru ','Revoke delegation for ')+(userById.get(d.managerId)?.name||d.managerId)+' → '+(userById.get(d.delegateId)?.name||d.delegateId)+'?'))return;
              run(()=>gate.write(async () => {
                await api('/admin/delegations/' + d.id, 'DELETE');
                await load();
              }));
            }}
          >
            {t('Revocă', 'Revoke')}
          </button>
        </div>
      ))}
      {gate.state==='ready'&&!result.total&&<p className="muted">{t('Nicio delegare în această selecție.','No delegations in this selection.')}</p>}
      <WorkspacePager t={t} window={result} label={t('delegări','delegations')} onPage={Page} disabled={busy}/>
    </section>
  );
}
export function DataPage({ path, title, t, run }: Any) {
  const [rows, R] = useState<Any[]>([]);
  useEffect(() => {
    run(async () => R(await api(path)));
  }, [path]);
  return (
    <section className="panel lm-data-view">
      <div className="section-heading">
        <h1>{title}</h1>
        <a href="/api/analytics/csv" className="secondary">
          <Download size={16} />
          {t('Raport CSV', 'CSV report')}
        </a>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('Moment', 'Time')}</th>
              <th>{t('Utilizator', 'Actor')}</th>
              <th>{t('Acțiune', 'Action')}</th>
              <th>{t('Entitate', 'Entity')}</th>
              <th>{t('Motiv', 'Reason')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{displayDateTime(r.at,t)}</td>
                <td>{r.actor}</td>
                <td>{eventTitle(r.action,t)}<small className="muted">{r.action}</small></td>
                <td>{r.entity}</td>
                <td>{r.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
