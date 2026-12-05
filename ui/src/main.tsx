import { useResponsiveTables } from './useResponsiveTables';
import { useTableDensity } from './useTableDensity';
import { supportsTableDensity } from './tableDensity.mjs';
import { NativeSelect } from './components/ui/select';
import { Textarea } from './components/ui/textarea';
import { VehicleSettings, PostingPreview, PostingDashboard } from './PostingPanels';
import { TaxPolicyPanel, FinanceAcceptancePanel } from './FinanceControls';
import { CurrencySettings } from './FinancialWorkspace';
import { ResetPanel } from './FinanceControls';
import { sum, formatMoney, minimum, compare, masterJson, formatOriginal } from './decimal.mjs';
import FinancialWorkspace from './FinancialWorkspace';
import ProfilePage from './ProfilePage';
import EmployeeImport from './EmployeeImport';
import Reconciliation from './Reconciliation';
import BankCharges from './BankCharges';
import PasswordRecovery from './PasswordRecovery';
import {
  Comments,
  ConfigurationImport,
  Assignments,
  FinanceWorklist,
  Reporting,
  RevisionComparison,
  AuditSearch,
  FinanceRouting,
} from './PlatformPages';
import CapturePanel, { prepareReceipt } from './CapturePanel';
import ReceiptAuditReview from './ReceiptAuditReview';
import FinanceOriginalPreview from './FinanceOriginalPreview';
import ExpenseModal from './ReceiptModal';
import { Field, validateFields } from './Fields';
import { passwordProblems } from './formValidation.mjs';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Card } from './components/ui/card';
import { Alert } from './components/ui/alert';
import { Skeleton } from './components/ui/skeleton';
import { Separator } from './components/ui/separator';
import { AppLayout } from './components/layout/AppLayout';
import { Sidebar } from './components/layout/Sidebar';
import { Topbar } from './components/layout/Topbar';
import { NotificationCenter, type InboxNotice } from './components/layout/NotificationCenter';
import { ManagerDecisionPanel } from './components/dashboard/ManagerDecisionPanel';
import { Breadcrumbs } from './components/layout/Breadcrumbs';
import { AdministrationDirectory, FinanceSettingsDirectory, WorkspaceContextNav } from './components/layout/WorkspaceDirectory';
import { workspaceParent, workspaceEntry, workspaceEntries } from './workspaceCatalog.mjs';
import { WorkspaceArtwork } from './components/ui/WorkspaceArtwork';
import { PageHeader } from './components/layout/PageHeader';
import { AuthLayout } from './components/layout/AuthLayout';
import { LegalCenterPage, LegalFooter, isLegalPath } from './LegalCenter';
import './styles/legal.css';
import { Icon as LayoutIcon } from './components/ui/Icon';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import {
  LayoutDashboard,
  Receipt,
  CheckCheck,
  WalletCards,
  Settings,
  Database,
  FileUp,
  Mail,
  FileCog,
  SlidersHorizontal,
  Activity,
  Network,
  Users,
  ShieldCheck,
  Bell,
  ArrowUpRight,
  Plus,
  LogOut,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  PencilLine,
  Eye,
  ScanLine,
  Archive,
  Lock,
  FileText,
  Upload,
  Download,
  Globe,
  Building2,
  Clock,
  Menu,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { api, SESSION_EXPIRED_EVENT, localizeRequestError } from './api';
import { readRoute, routePath, canVisit, type AppRoute } from './routes.mjs';
import './styles/tokens.css';
import './styles/tailwind.css';
import { ThemeProvider, ThemeModeButton } from './components/theme/ThemeProvider';
import './style.css';
import './workspace.css';
import './styles/layout.css';
import './styles/dashboard.css';
import './styles/workflows.css';
import './styles/polish.css';
import './styles/report-list.css';
import './styles/foundation-v2.css';
import './styles/role-workspaces-v2.css';
import './styles/smart-data-v2.css';
import './styles/receipt-workbench-v2.css';
import './styles/operations-workspaces-v2.css';
import './styles/final-experience-v2.css';
import './styles/focused-forms.css';
import './styles/compact-tables-and-inputs.css';
import './styles/layout-density-v3.css';
import { roleLabel } from './UiLabels';
import { eventTitle, displayDateTime, displayDate, uiLabel } from './i18n.mjs';
import { useLanguage } from './useLanguage';
import { money, stateText } from './ReportDisplay';
import { approvalCounts, expenseCurrencyTotals, personalOverviewReports, canSeeFinanceOverview } from './expenseOverview.mjs';
import { Stat, ReportList } from './ReportList';
import { DashboardCharts } from './components/dashboard/DashboardCharts';
import type { ChartSelection } from './components/dashboard/reportChartData.mjs';
import { WorkspaceShortcuts } from './components/dashboard/WorkspaceShortcuts';
import { navigationMatches, workspaceShortcutIds } from './components/layout/workspaceNavigation.mjs';
import { FinanceLiveOverview } from './components/dashboard/FinanceLiveOverview';
import { JobsPage, ReportJobs } from './BackgroundJobs';
import { useStatusRead } from './useStatusRead';
import { FinanceQueue, BatchPanel } from './FinanceQueues';
import { financeNextStep, financeStateLabel, paymentStateLabel, paymentNextStep } from './financeWorklist.mjs';
import { ManagerNextActions } from './ManagerFinanceActions';
import { MasterPage, UsersPage, CardsPage, DelegationPage, DataPage } from './AdminPages';
import SupplierTemplates from './SupplierTemplates';
import EmailSettings from './EmailSettings';
type Any = Record<string, any>;
type Master = Any;
const today = () => new Date().toISOString().slice(0, 10);
function App() {
  const [lang, L] = useLanguage();
  const t = (ro: string, en: string) => (lang === 'ro' ? ro : en);
  const [me, M] = useState<Any | null>(null),
    [loading, Loading] = useState(true),
    [route, Route] = useState<AppRoute>(() => readRoute(window.location.pathname)),
    [reports, R] = useState<Any[]>([]),
    [masters, Masters] = useState<Master[]>([]),
    [detail, D] = useState<Any | null>(null),
    [error, E] = useState<Error|string>(''),
    [notice, N] = useState(''),
    [busy, B] = useState(false),
    [mobile, Mobile] = useState(false),
    [notices, Notices] = useState<InboxNotice[]>([]),
    [showNotices, SN] = useState(false),
    [sessionExpired, SessionExpired] = useState(false);
  useResponsiveTables(me?.id,loading,me?.changePassword);
  const tableDensity = useTableDensity(me?.id);
  const [inboxStale, InboxStale] = useState(false);
  const [workspaceReady, WorkspaceReady] = useState(false);
  const [workspaceReadFailed, WorkspaceReadFailed] = useState(false);
  const [detailReadAttempt, DetailReadAttempt] = useState(0);
  const [detailStale, DetailStale] = useState(false);
  const workspaceReadSequence = useRef(0);
  const pendingWork = useRef(0);
  const creatingReport = useRef(false);
  const [compactSidebar, CompactSidebar] = useState(false);
  const [navigationQuery, NavigationQuery] = useState('');
  const [overviewChartFilter, OverviewChartFilter] = useState<ChartSelection | null>(null);
  const navigationSearchRef = useRef<HTMLInputElement>(null);
  // Desktop density is an in-memory preference, not a viewport state.
  // Only the desktop media query applies compact layout. Resizing, printing
  // or taking full-page screenshots must never overwrite that preference.
  // The mobile drawer always retains its normal labels and focus behavior.
  useEffect(() => { NavigationQuery(''); }, [lang, me?.id]);
  useEffect(() => { CompactSidebar(false); OverviewChartFilter(null); }, [me?.id]);
  const noticeSequence = useRef(0);
  const reportSequence = useRef(0);
  const inboxTrigger = useRef<HTMLButtonElement>(null);
  const inboxReadInProgress = useRef(false);
  const workspaceBusy = useRef(busy);
  workspaceBusy.current = busy;
  // The URL is only a destination. All report access still goes through
  // the existing authenticated, scoped API, including after reload/login.
  const routeRef = useRef(route);
  // Ignore responses from an earlier authenticated identity. In particular,
  // a background report refresh must never restore data after sign-out.
  const authEpoch = useRef(0);
  const [detailError, DetailError] = useState<Error|string>('');
  // Keep the selected Finance queue when returning from a report, without
  // persisting employee search data in browser storage.
  const [financeQueueView, FinanceQueueView] = useState('active');
  const resumeAfterLogin = useRef<{ userId: string } | null>(null);
  const routePage = me && !canVisit(route, me.roles) ? 'forbidden' : route.page;
  // A failed initial read is not an empty set of reports or master data.
  // Keep the intended URL and authorization; permit account settings and retry.
  const page = workspaceReadFailed&&!workspaceReady&&!['profile','forbidden','not-found'].includes(routePage)
    ? 'workspace-unavailable' : routePage;
  // Report tabs share the same workspace and remember their scroll position.
  const reportTabScroll = useRef(new Map<string, number>());
  const pendingTabScroll = useRef<number | null>(null);
  const acceptRoute = (next: AppRoute) => {
    const previous = routeRef.current;
    const sameReport = previous.page === 'detail' && next.page === 'detail'
      && previous.reportId === next.reportId && previous.workspace === next.workspace
      && !!previous.edit === !!next.edit;
    if (sameReport) {
      const previousPath = routePath(previous), nextPath = routePath(next);
      if (previousPath !== nextPath) {
        reportTabScroll.current.set(previousPath, window.scrollY);
        const tabs = document.getElementById('report-workspace-tabs');
        const anchor = tabs ? Math.max(0, window.scrollY + tabs.getBoundingClientRect().top - 100) : window.scrollY;
        pendingTabScroll.current = reportTabScroll.current.get(nextPath) ?? Math.min(window.scrollY, anchor);
      }
      routeRef.current = next;
      Route(next);
      return;
    }
    reportTabScroll.current.clear();
    pendingTabScroll.current = null;
    if (routeRef.current.reportId !== next.reportId || next.page !== 'detail') {
      D(null);
      DetailError('');
      DetailStale(false);
    }
    routeRef.current = next;
    Route(next);
    E('');
    N('');
    NavigationQuery('');
    OverviewChartFilter(null);
    Mobile(false);
    SN(false);
  };
  const navigate = (next: AppRoute, replace = false) => {
    const path = routePath(next);
    const previous = routeRef.current;
    const returnPage = next.page === 'detail'
      ? next.workspace === 'finance' ? 'finance' : previous.page === 'detail' ? window.history.state?.returnPage || 'reports'
        : previous.page === 'not-found' ? 'reports' : previous.page
      : undefined;
    if (path !== window.location.pathname)
      window.history[replace ? 'replaceState' : 'pushState']({returnPage}, '', path);
    acceptRoute(next);
  };
  const P = (id: string, replace = false) => navigate({page:id}, replace);
  useEffect(() => {
    const pop = () => acceptRoute(readRoute(window.location.pathname));
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  // Reset only on destination changes, not on data refreshes or in-page edits.
  const navigationPath = routePath(route);
  useLayoutEffect(() => {
    const previousRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => { window.history.scrollRestoration = previousRestoration; };
  }, []);
  useLayoutEffect(() => {
    const top = pendingTabScroll.current ?? 0;
    pendingTabScroll.current = null;
    window.scrollTo({ top, left: 0, behavior: 'instant' });
  }, [navigationPath]);
  useEffect(() => {
    if (!me || me.changePassword || page !== 'detail' || !route.reportId || sessionExpired) return;
    const controller=new AbortController();
    let active = true;
    const id = route.reportId;
    const epoch = authEpoch.current;
    DetailError('');
    api('/reports/' + id,'GET',undefined,{signal:controller.signal}).then(result => {
      if (active && epoch === authEpoch.current && routeRef.current.reportId === id) {D(result);DetailStale(false);}
    }).catch(error => {
      if (active && epoch === authEpoch.current && routeRef.current.reportId === id) {
        D(null);
        DetailError(error instanceof Error?error:localizeRequestError(error,t));
      }
    });
    return () => {active = false;controller.abort();};
  }, [me?.id, me?.changePassword, page, route.reportId,detailReadAttempt,sessionExpired]);
  useEffect(() => {
    if (!me || me.changePassword || page === 'forbidden' || page === 'not-found') return;
    const canonical = routePath(route);
    if (window.location.pathname !== canonical)
      window.history.replaceState(window.history.state, '', canonical);
  }, [me?.id, me?.changePassword, route, page]);
  // Meaningful browser tab titles, without including personal report purpose.
  useEffect(()=>{
    const named=workspaceEntry(routePage);
    const titles:Record<string,[string,string]>={dashboard:['Privire de ansamblu','Overview'],reports:['Deconturi','Expense reports'],approvals:['Aprobări','Approvals'],reporting:['Raportare','Reporting'],profile:['Profilul meu','My profile'],detail:['Detalii decont','Report details'],forbidden:['Acces indisponibil','Access unavailable'],'not-found':['Pagina nu există','Page not found']};
    const title=!me?t('Autentificare','Sign in'):me.changePassword?t('Schimbare parolă','Password change'):named?t(...named.label):titles[routePage]?t(...titles[routePage]):t('Spațiu de lucru','Workspace');
    document.title=title+' · decont';
  },[routePage,lang,me?.id,me?.changePassword]);
  const mobileMenuOpen = useRef<HTMLButtonElement>(null);
  const mobileMenuClose = useRef<HTMLButtonElement>(null);
  const mobileMenuRestoreFocus = useRef<HTMLElement | null>(null);
  const openMobileMenu = () => {
    // Commit visibility before requesting focus in the actual click/tap event.
    // Set initial focus once; the layout effect installs keyboard handling
    // before this synchronous commit returns.
    mobileMenuRestoreFocus.current = mobileMenuOpen.current;
    flushSync(() => Mobile(true));
    mobileMenuClose.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!mobile) {
      const previousFocus = mobileMenuRestoreFocus.current;
      if (!previousFocus) return;
      mobileMenuRestoreFocus.current = null;
      // Restore focus after the closing render and the browser's click/tap processing.
      const frame = window.requestAnimationFrame(() => {
        if (previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(frame);
    }
    // A touch activation need not focus its trigger. Retain the actual opener,
    // rather than relying on document.activeElement during the opening click.
    mobileMenuRestoreFocus.current = mobileMenuOpen.current ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    // Initial focus belongs to openMobileMenu. Do not schedule another
    // focus on the next frame: it would override early Tab/Shift+Tab input.
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        Mobile(false);
        return;
      }
      if (event.key !== 'Tab' || !window.matchMedia('(max-width: 760px)').matches) return;
      const sidebar = mobileMenuClose.current?.closest('aside');
      if (!sidebar) return;
      const controls = Array.from(sidebar.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
      )).filter(el => el.tabIndex >= 0 && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible');
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (!sidebar.contains(active) || (event.shiftKey ? active === first : active === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus({ preventScroll: true });
      }
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [mobile]);
  useEffect(() => {
    const onExpired = () => { SessionExpired(true); SN(false); noticeSequence.current++; reportSequence.current++; };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);
  const role = (r: string) => me?.roles.includes(r);
  const label = (m: Any) => (lang === 'ro' ? m.nameRo : m.nameEn || m.nameRo);
  async function run(work: () => Promise<any>, rethrow = false) {
    const epoch=authEpoch.current;
    if(pendingWork.current++===0){B(true);E('');}
    try {
      return await work();
    } catch (e) {
      if(epoch===authEpoch.current)E(e instanceof Error?e:localizeRequestError(e,t));
      if (rethrow) throw e;
    } finally {
      if(--pendingWork.current===0)B(false);
    }
  }
  async function load() {
    const epoch = authEpoch.current;
    const readSeq=++workspaceReadSequence.current;
    const reportSeq = ++reportSequence.current;
    const noticeSeq = ++noticeSequence.current;
    try{
      const [rs, ms, ns] = await Promise.all([api('/reports'), api('/masters'), api('/notices')]);
      if (epoch !== authEpoch.current||readSeq!==workspaceReadSequence.current) return;
      if(!Array.isArray(rs)||!Array.isArray(ms)||!Array.isArray(ns))throw Error(t('Datele spațiului de lucru nu sunt valide.','Workspace data is invalid.'));
      if (reportSeq === reportSequence.current) R(rs);
      Masters(ms);
      if (noticeSeq === noticeSequence.current) { Notices(ns); InboxStale(false); }
      WorkspaceReady(true);WorkspaceReadFailed(false);
    }catch(error){
      if(epoch===authEpoch.current&&readSeq===workspaceReadSequence.current)WorkspaceReadFailed(true);
      throw error;
    }
  }
  async function refreshInbox(signal?: AbortSignal) {
    const epoch = authEpoch.current;
    const sequence = ++noticeSequence.current;
    try {
      const rows = await api<InboxNotice[]>('/notices', 'GET', undefined, {signal});
      if (epoch === authEpoch.current && sequence === noticeSequence.current && !signal?.aborted) {
        Notices(rows);
        InboxStale(false);
      }
    } catch (e) {
      if (epoch === authEpoch.current && sequence === noticeSequence.current && !signal?.aborted) InboxStale(true);
      throw e;
    }
  }
  async function refreshReportList(signal?: AbortSignal) {
    const epoch = authEpoch.current;
    const sequence = ++reportSequence.current;
    const rows = await api<Any[]>('/reports', 'GET', undefined, {signal});
    if (epoch === authEpoch.current && sequence === reportSequence.current && !signal?.aborted) R(rows);
  }
  async function readNotice(id?: string) {
    if (inboxReadInProgress.current) return;
    inboxReadInProgress.current = true;
    const epoch = authEpoch.current;
    ++noticeSequence.current;
    try {
      await api(id ? '/notices/' + id + '/read' : '/notices/read-all', 'POST');
      if (epoch === authEpoch.current) await refreshInbox();
    } finally { inboxReadInProgress.current = false; }
  }
  useEffect(() => {
    if (!me || me.changePassword || sessionExpired || loading) return;
    const controller = new AbortController();
    let pending = false;
    const tick = async () => {
      if (document.hidden || pending || controller.signal.aborted) return;
      pending = true;
      try {
        const requests: Promise<unknown>[] = [];
        if (!inboxReadInProgress.current) requests.push(refreshInbox(controller.signal));
        if (!workspaceBusy.current && ['dashboard', 'approvals', 'reports'].includes(routeRef.current.page))
          requests.push(refreshReportList(controller.signal));
        await Promise.allSettled(requests);
      } finally { pending = false; }
    };
    const timer = window.setInterval(() => void tick(), 30000);
    const visibility = () => { if (!document.hidden) void tick(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', visibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('focus', visibility);
      controller.abort();
    };
  }, [me?.id, me?.changePassword, sessionExpired, loading]);
  useEffect(() => {
    api('/me')
      .then(async (u) => {
        M(u);
        if (!u.changePassword) await load();
      })
      .catch(() => {})
      .finally(() => Loading(false));
  }, []);
  async function open(id: string) {
    navigate({page:'detail', reportId:id.toLowerCase(), tab:'expenses'});
  }
  const openFinance = (id: string, edit = false, tab: AppRoute['tab'] = 'expenses') =>
    navigate({page:'detail', workspace:'finance', edit, reportId:id.toLowerCase(), tab});
  async function refresh(id?: string) {
    const epoch=authEpoch.current;
    // A report refresh must not be prevented by an unrelated inbox or master read.
    const workspace=load();
    const reportRead=async()=>{
      if(!id||routeRef.current.reportId!==id)return;
      try{
        const updated=await api('/reports/'+id);
        if(epoch===authEpoch.current&&routeRef.current.reportId===id){
          D(current=>current?.report.id===id&&Number(current.report.version)>Number(updated.report.version)?current:updated);
          DetailStale(false);
        }
      }catch(error){
        if(epoch===authEpoch.current&&routeRef.current.reportId===id)DetailStale(true);
        throw error;
      }
    };
    const outcomes=await Promise.allSettled([workspace,reportRead()]);
    const failed=outcomes.find(outcome=>outcome.status==='rejected');
    if(failed?.status==='rejected')throw failed.reason;
  }
  async function refreshReportStatus(id: string, signal: AbortSignal) {
    const epoch = authEpoch.current;
    const updated = await api('/reports/' + id, 'GET', undefined, {signal});
    if (signal.aborted || epoch !== authEpoch.current || routeRef.current.reportId !== id) return;
    D(current => current?.report.id === id && Number(current.report.version) > Number(updated.report.version)
      ? current : updated);
  }
  async function change(path: string, body: any, method = 'POST', rethrow = false) {
    return run(async () => {
      const id=detail?.report.id,epoch=authEpoch.current;
      const result=await api(path,method,body);
      // A confirmed write is a success even if a subsequent GET fails.
      // Keep stale report controls locked until the same report is read again.
      let refreshed=true;
      try{await refresh(id);}catch{refreshed=false;}
      if(epoch===authEpoch.current&&routeRef.current.reportId===id)N(refreshed
        ?t('Modificările au fost salvate.','Changes saved.')
        :t('Modificările au fost salvate, dar unele date nu au putut fi recitite. Actualizează înainte de alte modificări.','Changes were saved, but some data could not be refreshed. Refresh before making further changes.'));
      return result;
    }, rethrow);
  }
  const createReport=()=>{
    if(creatingReport.current||busy||sessionExpired||workspaceReadFailed)return;
    creatingReport.current=true;
    run(async()=>{
      try{
        const created=await api('/reports','POST',{purpose:''});
        await open(created.id);
        try{await load();}catch{/* The report exists; the workspace retry banner explains the read failure. */}
      }finally{creatingReport.current=false;}
    });
  };
  const [workerCode, U] = useState(''),
    [password, Password] = useState(''),
    [newPassword, NP] = useState('');
  if (loading)
    return (
      <div className="splash">
        <div className="brand-symbol">d.</div>
        <p>{t('Se încarcă spațiul de lucru…', 'Loading workspace…')}</p>
        <Skeleton className="tw:h-2 tw:w-32" />
      </div>
    );
  if (!me)
    return (
      <AuthLayout t={t}>
        <Card asChild className="tw:block tw:gap-0">
        <div className="internal-login-panel panel">
          <div className="section-heading">
            <h1>{t('Deconturi de cheltuieli', 'Expense reports')}</h1>
            <button type="button" className="language" aria-label={t('Schimbă limba în engleză','Switch language to Romanian')} title={t('Schimbă limba în engleză','Switch language to Romanian')} onClick={() => L(lang === 'ro' ? 'en' : 'ro')}>
              <Globe size={17} />
              {lang === 'ro' ? 'English' : 'Română'}
            </button>
          </div>
          <h2>{t('Autentificare', 'Sign in')}</h2>
          <p className="muted">
            {t(
              'Aplicație internă. Folosește contul primit de la administrator.',
              'Internal application. Use the account supplied by your administrator.',
            )}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await api('/auth/login', 'POST', { worker: workerCode.trim(), password });
                const u = await api('/me');
                const previous = resumeAfterLogin.current;
                resumeAfterLogin.current = null;
                authEpoch.current++;
                // Keep a requested deep link across login, unless the user
                // explicitly reauthenticates with a different identity.
                if (previous && previous.userId !== u.id) P('dashboard', true);
                D(null);
                DetailError('');
                WorkspaceReady(false);WorkspaceReadFailed(false);
                if (!u.changePassword) {
                  Password('');
                  try{await load();}catch{/* Auth succeeded. Offer a separate workspace-data retry. */}
                }
                M(u);
                SessionExpired(false);
              });
            }}
          >
            <Field name={t('Cod Worker', 'Worker code')}>
              <Input
                autoComplete="username"
                required
                value={workerCode}
                onChange={(e) => U(e.target.value)}
              />
            </Field>
            <Field name={t('Parolă', 'Password')}>
              <Input
                autoComplete="current-password"
                required
                type="password"
                value={password}
                onChange={(e) => Password(e.target.value)}
              />
            </Field>
            {error && (
              <Alert variant="destructive" className="error" role="alert">
                {localizeRequestError(error,t)}
              </Alert>
            )}
            <Button disabled={busy} className="primary wide">
              {t('Autentificare', 'Sign in')}
            </Button>
          </form>
          <PasswordRecovery t={t} />
          <Separator className="tw:my-3" />
          <ThemeModeButton t={t} />
          <p className="small muted">
            {t(
              'Pentru acces sau resetarea parolei, contactează administratorul.',
              'Contact your administrator for access or password resets.',
            )}
          </p>
          <LegalFooter t={t} />
        </div>
        </Card>
      </AuthLayout>
    );
  if (me.changePassword)
    return (
      <div className="splash">
        <button type="button" className="language" aria-label={t('Schimbă limba în engleză','Switch language to Romanian')} title={t('Schimbă limba în engleză','Switch language to Romanian')} onClick={() => L(lang === 'ro' ? 'en' : 'ro')}>
          <Globe size={16} />
          {lang === 'ro' ? 'English' : 'Română'}
        </button>
        <form
          className="panel password"
          onSubmit={(e) => {
            e.preventDefault();
            if(!validateFields(e.currentTarget,[{key:'password',message:passwordProblems(newPassword,t)}]))return;
            run(async () => {
              await api('/auth/change-password', 'POST', { current: password, new: newPassword });
              M(await api('/me'));
              Password('');NP('');
              await load();
            });
          }}
        >
          <ShieldCheck size={36} />
          <h2>{t('Alege o parolă nouă', 'Choose a new password')}</h2>
          <p>
            {t(
              'Minimum 8 caractere, cu majuscule, minuscule, cifre și simboluri.',
              'At least 8 characters, with uppercase, lowercase, numbers and symbols.',
            )}
          </p>
          <Field name={t('Parola temporară', 'Temporary password')}>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => Password(e.target.value)}
              required
            />
          </Field>
          <Field validationKey="password" name={t('Parola nouă', 'New password')}>
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={newPassword}
              onChange={(e) => NP(e.target.value)}
              required
            />
          </Field>
          {error && <div className="error">{localizeRequestError(error,t)}</div>}
          <button className="primary" disabled={busy}>
            {t('Salvează și continuă', 'Save and continue')}
          </button>
        </form>
        <LegalFooter t={t} />
      </div>
    );
  const globalOverview = canSeeFinanceOverview(me.roles);
  const ordinaryOverview = role('Employee') && !role('Manager') && !globalOverview;
  const overviewReports = personalOverviewReports(reports, me.id, me.roles);
  const nav = [
    ['dashboard', LayoutDashboard, t('Privire de ansamblu', 'Overview')],
    ['reports', Receipt, t('Deconturi', 'Expense reports')],
    ['reporting', FileText, t('Raportare', 'Reporting')],
    ['profile', Users, t('Profilul meu', 'My profile')],
    ...(role('Manager') ? [['approvals', CheckCheck, t('Aprobări', 'Approvals')]] : []),
    ...(globalOverview ? [['finance-overview', LayoutDashboard, t('Finance · Status live', 'Finance · Live status')]] : []),
    ...(role('Finance')
      ? [
          ['finance', Building2, 'Finance'],
          ['finance-suppliers', Database, t('Furnizori și conturi ERP', 'Suppliers & ERP accounts')],
          ['posting', FileText, t('Situație contabilă', 'Accounting overview')],
          ['cards', WalletCards, t('Carduri și tranzacții', 'Cards & transactions')],
        ]
      : []),
    ...(role('Admin')
      ? [
          ['administration', Settings, t('Centru de administrare', 'Administration centre')],
          ['settings', Database, t('Master Data', 'Master data')],
          ['imports', FileUp, t('Importuri și istoric', 'Imports & history')],
          ['users', Users, t('Utilizatori și acces', 'Users & access')],
          ['assignments', Network, t('Structură organizațională', 'Organization structure')],
          ['delegations', Clock, t('Delegări', 'Delegations')],
          ['email-settings', Mail, t('E-mail și notificări', 'Email & notifications')],
          ['finance-settings', Settings, t('Configurare financiară', 'Finance settings')],
          ['erp-settings', FileCog, t('Configurare ERP', 'ERP settings')],
          ['policy-settings', SlidersHorizontal, t('Politici și reguli', 'Policies & rules')],
          ['jobs', Activity, t('Stare sistem și OCR', 'System & OCR status')],
        ]
      : []),
    ...(role('Finance') || role('Admin') || role('Auditor')
      ? [['audit', ShieldCheck, t('Jurnal de audit', 'Audit log')]]
      : []),
  ];
  // Keep the complete role-filtered navigation while making task groups scannable.
  const navGroups = [
    {
      title: t('Zilnic', 'Everyday tasks'),
      ids: ['dashboard', 'reports', 'approvals', 'finance', 'finance-suppliers', 'cards'],
    },
    {
      title: t('Analiză și control', 'Insights & controls'),
      ids: ['finance-overview', 'reporting', 'posting', 'audit'],
    },
    {
      title: t('Administrare', 'Administration'),
      ids: ['administration', 'settings', 'imports', 'users', 'assignments', 'delegations'],
    },
    {
      title: t('Reguli și sistem', 'Rules & system'),
      ids: ['email-settings', 'finance-settings', 'erp-settings', 'policy-settings', 'jobs'],
    },
    {
      title: t('Contul meu', 'My account'),
      ids: ['profile'],
    },
  ];
  // Search and shortcuts consume the existing role-filtered navigation;
  // they cannot create a route or add authority. Short menus need no filter.
  const navSearchEnabled = nav.length >= 7;
  const isNavigationMatch = ([id, , label]: any) => !navSearchEnabled || navigationMatches(String(id), String(label), navigationQuery);
  // Child destinations are searchable without permanently lengthening the rail.
  const childMatches = navigationQuery.trim() ? workspaceEntries.filter(entry=>
    entry.parent!==entry.id && canVisit({page:entry.id},me.roles) &&
    navigationMatches(entry.id,entry.label.join(' '),navigationQuery)
  ) : [];
  const matchingNavigationCount = nav.filter(isNavigationMatch).length+childMatches.length;
  const quickLinks = workspaceShortcutIds(nav.map(([id]) => String(id))).flatMap(id => {
    const item = nav.find(([key]) => key === id);
    if (!item) return [];
    const [, Icon, label] = item as any;
    return [{ id, label: String(label), icon: <LayoutIcon name={id} fallback={Icon} size={22} /> }];
  });
  const noticeDestination = () => {
    // A job link must never strand Finance / Employee users in an Admin-only page.
    if (role('Admin')) return 'jobs';
    if (role('Finance')) return 'finance';
    if (role('Manager')) return 'approvals';
    return 'dashboard';
  };
  const state = (s: string) => stateText[s]?.[lang === 'ro' ? 0 : 1] || s;
  const list = (rows: Any[], managerQueue = false, simplified = false, friendly = simplified, personal = false,
    chartFilter: ChartSelection | null = null, onClearChartFilter?: () => void) => (
    <ReportList rows={rows} t={t} state={state} open={open} lang={lang}
      viewerId={role('Manager') ? me.id : undefined} reviewAction={managerQueue} simplified={simplified} friendly={friendly} personal={personal}
      chartFilter={chartFilter} onClearChartFilter={onClearChartFilter} />
  );
  const approvals = approvalCounts(overviewReports, me.id);
  const unreadCount = notices.filter(n => !n.read).length;
  const closeInbox = (restoreFocus = true) => {
    SN(false);
    if (restoreFocus) inboxTrigger.current?.focus({preventScroll: true});
  };
  const densityWorkspace = supportsTableDensity(page, me.roles);
  return (
    <AppLayout
      compactSidebar={compactSidebar}
      tableDensity={densityWorkspace ? tableDensity.density : undefined}
      skipLabel={t('Sari la conținutul principal', 'Skip to main content')}
      footer={<LegalFooter t={t} />}
      sidebar={
      <Sidebar open={mobile} onClose={() => Mobile(false)}>
        <div className="brand">
          <span className="brand-symbol">d.</span>
          <span className="lm-brand-copy"><strong>decont</strong><small>{t('Spațiu de lucru', 'Workspace')}</small></span>
          <button
            className="mobile-only icon"
            type="button"
            ref={mobileMenuClose}
            aria-label={t('Închide meniul', 'Close menu')}
            onClick={() => Mobile(false)}
          >
            <X />
          </button>
        </div>
        <button type="button" className="icon lm-sidebar-density"
          aria-label={t('Meniu compact', 'Compact navigation')}
          aria-pressed={compactSidebar} aria-controls="primary-navigation"
          title={compactSidebar ? t('Extinde meniul', 'Expand navigation') : t('Restrânge meniul', 'Collapse navigation')}
          onClick={() => { CompactSidebar(value => !value); NavigationQuery(''); }}>
          {compactSidebar ? <ChevronRight size={20} aria-hidden="true" /> : <ChevronLeft size={20} aria-hidden="true" />}
        </button>
        <nav id="primary-navigation" aria-label={t('Navigare principală', 'Main navigation')}>
          {navSearchEnabled && <div className="lm-nav-search">
            <div className="lm-nav-search-row">
              <Input ref={navigationSearchRef} type="search" value={navigationQuery}
                aria-label={t('Caută în meniu', 'Search navigation')}
                placeholder={t('Caută în meniu…', 'Search navigation…')}
                onChange={event => NavigationQuery(event.target.value)} />
              {navigationQuery && <button type="button" className="icon lm-nav-search-clear"
                aria-label={t('Șterge filtrul meniului', 'Clear navigation filter')}
                title={t('Șterge filtrul meniului', 'Clear navigation filter')}
                onClick={() => { NavigationQuery(''); navigationSearchRef.current?.focus(); }}><X size={18} aria-hidden="true" /></button>}
            </div>
            {navigationQuery.trim() && <p className="lm-nav-search-result" aria-live="polite">
              {matchingNavigationCount ? t('Pagini găsite', 'Pages found') + ': ' + matchingNavigationCount : t('Nicio pagină găsită.', 'No pages found.')}
            </p>}
          </div>}
          {navGroups.map((group) => {
            const items = nav.filter(([id]: any) => group.ids.includes(id)).filter(isNavigationMatch);
            if (!items.length) return null;
            return (
              <div className="nav-group" key={group.title}>
                <span className="nav-caption">{group.title}</span>
                {items.map(([id, Icon, text]: any) => (
                  <button
                    key={id}
                    data-nav-id={id}
                    title={text}
                    className={workspaceParent(page) === id || (page === 'detail' && id === (route.workspace === 'finance' ? 'finance' : 'reports')) ? 'active' : ''}
                    aria-current={workspaceParent(page) === id || (page === 'detail' && id === (route.workspace === 'finance' ? 'finance' : 'reports')) ? 'page' : undefined}
                    onClick={() => {
                      P(id);
                      Mobile(false);
                      SN(false);
                    }}
                  >
                    <span className="lm-nav-icon" aria-hidden="true"><LayoutIcon name={id} fallback={Icon} /></span>
                    <span className="lm-nav-label">{text}</span>
                    {id === 'approvals' && approvals.actionable > 0 &&
                      <span className="nav-approval-count" aria-hidden="true">{approvals.actionable > 99 ? '99+' : approvals.actionable}</span>}
                  </button>
                ))}
              </div>
            );
          })}
          {!!childMatches.length&&<div className="nav-group">
            <span className="nav-caption">{t('Pagini dedicate','Focused pages')}</span>
            {childMatches.map(entry=><button type="button" key={entry.id} data-nav-id={entry.id} title={t(...entry.label)}
              className={page===entry.id?'active':''} aria-current={page===entry.id?'page':undefined}
              onClick={()=>{P(entry.id);Mobile(false);SN(false);}}>
              <span className="lm-nav-icon" aria-hidden="true"><LayoutIcon name={entry.id} fallback={ArrowUpRight}/></span>
              <span className="lm-nav-label">{t(...entry.label)}</span>
            </button>)}
          </div>}
        </nav>

        <div className="user">
          <span className="avatar">{me.name?.slice(0, 2).toUpperCase()}</span>
          <div>
            <strong>{me.name}</strong>
            <small>{me.roles.map((r: string) => roleLabel(r, t)).join(' · ')}</small>
          </div>
          <button
            className="icon"
            aria-label={t('Deconectare', 'Sign out')}
            onClick={() =>
              run(async () => {
                await api('/auth/logout', 'POST');
                authEpoch.current++;
                M(null);
                D(null);
                R([]); Masters([]); Notices([]);
                WorkspaceReady(false);WorkspaceReadFailed(false);DetailStale(false);
                resumeAfterLogin.current = null;
                Password('');
                P('dashboard', true);
              })
            }
          >
            <LogOut size={18} />
          </button>
        </div>
      </Sidebar>
      }
      topbar={
        <Topbar>
          <Breadcrumbs>
            <button
              className="icon mobile-only"
              type="button"
              ref={mobileMenuOpen}
              aria-label={t('Deschide meniul', 'Open menu')}
              aria-expanded={mobile}
              aria-controls="primary-navigation"
              onClick={openMobileMenu}
            >
              <Menu />
            </button>
            <span>{t('Spațiu de lucru', 'Workspace')}</span>
            <span>/</span>
            <strong>
              {page === 'detail'
                ? (route.workspace === 'finance' ? 'Finance / ' : '') + (detail?.report.number || '')
                : ((nav.find((n) => n[0] === page)?.[2] as string) || (workspaceEntry(page) ? t(...workspaceEntry(page)!.label) : page==='workspace-unavailable'?t('Date indisponibile','Data unavailable'):page==='forbidden'?t('Acces indisponibil','Access unavailable'):page==='not-found'?t('Pagina nu există','Page not found'):''))}
            </strong>
          </Breadcrumbs>
          <div className="header-actions">
            <ThemeModeButton t={t} compact />
            <button type="button" className="language" aria-label={t('Schimbă limba în engleză','Switch language to Romanian')} title={t('Schimbă limba în engleză','Switch language to Romanian')} onClick={() => L(lang === 'ro' ? 'en' : 'ro')}>
              <Globe size={16} />
              {lang === 'ro' ? 'RO' : 'EN'}
            </button>
            <button
              type="button"
              className="icon bell"
              ref={inboxTrigger}
              aria-label={t('Notificări', 'Notifications')}
              aria-describedby="notification-unread-label"
              aria-expanded={showNotices}
              aria-controls={showNotices ? 'notification-list' : undefined}
              disabled={sessionExpired}
              onClick={() => {
                if (showNotices) closeInbox();
                else { SN(true); if (!inboxReadInProgress.current) void refreshInbox().catch(() => {}); }
              }}
            >
              <Bell size={20} aria-hidden="true" />
              {unreadCount > 0 && <span className="notification-count" data-testid="notification-count" aria-hidden="true">{unreadCount > 99 ? '99+' : unreadCount}</span>}
            </button>
            <span id="notification-unread-label" className="tw:sr-only" role="status">{unreadCount} {t('notificări necitite', 'unread notifications')}{inboxStale ? ' · ' + t('Actualizare indisponibilă', 'Refresh unavailable') : ''}</span>
            <button
              className="avatar small-avatar"
              aria-label={t('Profilul meu', 'My profile')}
              onClick={() => P('profile')}
            >
              {me.name?.slice(0, 2).toUpperCase()}
            </button>
          </div>
        </Topbar>
      }
      notifications={showNotices && !sessionExpired && (
        <NotificationCenter notices={notices} t={t} lang={lang} stale={inboxStale}
          trigger={inboxTrigger} close={closeInbox} eventTitle={(event:string) => eventTitle(event,t)}
          stateLabel={state} read={readNotice}
          refresh={() => refreshInbox()}
          open={async n => {
            if (n.reportId && n.reportId !== '00000000-0000-0000-0000-000000000000') {
              // An approval may arrive while the employee is already looking
              // at the same report. Refresh that report rather than reuse stale details.
              if (routeRef.current.reportId === n.reportId) await refresh(n.reportId);
              await open(n.reportId);
            } else P(noticeDestination());
          }} />
      )}
    >
          {densityWorkspace && <div className="lm-density-controls">
            <button type="button" className="secondary lm-table-density-toggle" aria-pressed={tableDensity.density === 'compact'}
              onClick={tableDensity.toggle}>{uiLabel('tableDensity','compact',t)}</button>
          </div>}
          {sessionExpired && (
            <section className="session-expired-banner" role="alert">
              <AlertCircle size={22} aria-hidden="true" />
              <div>
                <strong>{t('Sesiunea a expirat', 'Your session has expired')}</strong>
                <p>
                  {t(
                    'Nu mai poți salva până nu te autentifici din nou. Ciornele salvate pot fi recuperate; verifică orice modificare nesincronizată.',
                    'You cannot save until you sign in again. Saved drafts can be recovered; review any unsynced changes.',
                  )}
                </p>
              </div>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  if (!window.confirm(t(
                    'Dacă ai modificări nesalvate, acestea se pot pierde. Te autentifici din nou?',
                    'Any unsaved changes may be lost. Sign in again?',
                  ))) return;
                  resumeAfterLogin.current = {userId: me.id};
                  authEpoch.current++;
                  SessionExpired(false);
                  D(null);
                  R([]); Masters([]); Notices([]);
                  WorkspaceReady(false);WorkspaceReadFailed(false);DetailStale(false);
                  M(null);
                  Password('');
                }}
              >
                {t('Autentifică-te din nou', 'Sign in again')}
              </button>
            </section>
          )}
          {error && (
            <Alert variant="destructive" className="error" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{localizeRequestError(error,t)}</span>
              <Button variant="ghost" size="icon" onClick={() => E('')} className="icon" aria-label={t('Închide mesajul de eroare', 'Dismiss error message')}>
                <X size={17} aria-hidden="true" />
              </Button>
            </Alert>
          )}
          {notice && (
            <Alert variant="success" className="success" role="status">
              <CheckCircle2 size={18} aria-hidden="true" />
              {notice}
              <Button variant="ghost" size="icon" className="icon" onClick={() => N('')} aria-label={t('Închide confirmarea', 'Dismiss confirmation')}>
                <X size={16} aria-hidden="true" />
              </Button>
            </Alert>
          )}
          {workspaceReadFailed&&!sessionExpired&&<section className="panel lm-recovery-panel" role="alert">
            <WorkspaceArtwork kind="operations"/>
            <div><h2>{workspaceReady?t('Unele date pot fi depășite','Some data may be stale'):t('Datele nu sunt disponibile încă','Workspace data is not available yet')}</h2>
            <p>{workspaceReady?t('Ultima citire completă a eșuat. Nu interpreta o listă veche ca fiind actualizată.','The latest full read failed. Do not treat an older list as current.'):t('Autentificarea a reușit, dar încărcarea datelor nu. Nu afișăm totaluri sau liste goale în locul datelor lipsă.','You are signed in, but loading data failed. Missing data is not shown as zero totals or empty lists.')}</p>
            <button type="button" className="secondary" disabled={busy} onClick={()=>run(load)}>{t('Reîncearcă încărcarea datelor','Retry loading workspace data')}</button></div>
          </section>}
          {detailStale&&page==='detail'&&!sessionExpired&&<section className="panel lm-recovery-panel" role="alert">
            <AlertCircle size={26} aria-hidden="true"/><div><h2>{t('Decontul trebuie recitit','Report needs refreshing')}</h2>
            <p>{t('Păstrăm ultima versiune afișată. Recitește decontul înainte de a continua cu alte modificări.','The last displayed version is retained. Refresh the report before continuing with changes.')}</p>
            <button type="button" className="secondary" disabled={busy} onClick={()=>run(()=>refresh(route.reportId))}>{t('Actualizează decontul','Refresh report')}</button></div>
          </section>}
          {page !== 'forbidden' && page !== 'not-found' && <WorkspaceContextNav t={t} roles={me.roles} page={page} onNavigate={P}/>}
          {page === 'administration' && <AdministrationDirectory t={t} roles={me.roles} onNavigate={P}/>}
          {page === 'posting' && role('Finance') && (
            <PostingDashboard t={t} run={run} open={(id:string)=>openFinance(id,false,'erp')} openWorklist={()=>{FinanceQueueView('erp');P('finance');}} />
          )}
          {page === 'finance-settings' && role('Admin') && <FinanceSettingsDirectory t={t} roles={me.roles} onNavigate={P}/>}
          {page === 'finance-currency' && role('Admin') && <>
            <PageHeader><div><h1>{t('Configurare monede și cursuri','Currency & rate configuration')}</h1></div></PageHeader>
            <section className="panel lm-operation-panel"><CurrencySettings t={t} run={run} refresh={load}/></section>
          </>}
          {page === 'finance-vehicles' && role('Admin') && <>
            <PageHeader><div><h1>{t('Configurare deductibilitate auto','Vehicle deductibility configuration')}</h1></div></PageHeader>
            <section className="panel lm-operation-panel"><VehicleSettings t={t} run={run} refresh={load}/></section>
          </>}
          {page === 'finance-tax' && role('Admin') && <>
            <PageHeader><div><h1>{t('Configurare politici TVA','VAT policy configuration')}</h1></div></PageHeader>
            <section className="panel lm-operation-panel"><TaxPolicyPanel t={t} run={run} me={me} masters={masters}/></section>
          </>}
          {page === 'dashboard' && (
            <>
              <PageHeader>
                <div>
                  <span className="eyebrow">{t('DECONTURI', 'EXPENSE REPORTS')}</span>
                  <h1>{t('Privire de ansamblu', 'Overview')}</h1>
                </div>
                {role('Employee') && (
                  <button
                    className="primary"
                    disabled={busy||workspaceReadFailed||sessionExpired}
                    onClick={createReport}
                  >
                    <Plus size={18} />
                    {t('Decont nou', 'New report')}
                  </button>
                )}
              </PageHeader>
              <div className={'stats dashboard-stats' + (ordinaryOverview ? ' employee-overview-stats' : '')}>
                {ordinaryOverview ? <Stat
                  title={t('De completat', 'To complete')}
                  tone="orange"
                  value={String(overviewReports.filter(r => ['DRAFT','REJECTED','EMPLOYEE_CORRECTION'].includes(r.state)).length)}
                  icon={<Receipt />}
                  note={t('Ciorne și deconturi de corectat', 'Drafts and reports needing correction')}
                /> : <Stat
                  title={t('Total deconturi', 'Total reports')}
                  tone="green"
                  value={String(overviewReports.length)}
                  icon={<Receipt />}
                  note={t('În spațiul tău de lucru', 'In your workspace')}
                />}
                {role('Employee') && <Stat
                  title={t('În curs de aprobare', 'Awaiting approval')}
                  tone="orange"
                  value={String(approvals.own)}
                  icon={<Clock />}
                  note={t('Deconturile mele la manager', 'My reports awaiting manager')}
                />}
                {role('Manager') && <Stat
                  title={t('De aprobat de mine', 'My pending approvals')}
                  tone="violet"
                  value={String(approvals.actionable)}
                  icon={<CheckCheck />}
                  note={t('Deconturi alocate sau delegate', 'Assigned or delegated reports')}
                />}
                {!ordinaryOverview && <Stat
                  title={t('Valoare totală', 'Total amount')}
                  tone="blue"
                  value={money(sum(overviewReports.map((r) => r.total))) + ' RON'}
                  icon={<WalletCards />}
                  note={t('Valori estimate sau reconciliate', 'Estimated or reconciled values')}
                />}
                {role('Employee') && (
                  <Stat
                    title={t('Rambursare personală în curs', 'Personal reimbursement in progress')}
                    tone="green"
                    value={
                      money(
                        sum(
                          overviewReports
                            .filter(
                              (r) =>
                                r.employeeId === me.id &&
                                !['DRAFT', 'POSTED', 'CLOSED'].includes(r.state),
                            )
                            .map((r) => r.personal),
                        ),
                      ) + ' RON'
                    }
                    icon={<WalletCards />}
                    note={t('Deconturile tale trimise', 'Your submitted reports')}
                  />
                )}{' '}
                {role('Manager') && (
                  <Stat
                    title={t('Cea mai veche aprobare', 'Oldest pending approval')}
                    tone="brown"
                    value={
                      String(
                        Math.max(0, ...overviewReports.filter((r) => r.canApprove).map((r) => r.ageDays)),
                      ) + t(' zile', ' days')
                    }
                    icon={<Clock />}
                    note={t('Aprobări alocate sau delegate', 'Assigned or delegated approvals')}
                  />
                )}
              </div>
              {role('Manager') && (
                <ManagerNextActions reports={overviewReports} open={open} t={t} onAll={() => P('approvals')} />
              )}
              <WorkspaceShortcuts entries={quickLinks} t={t} onNavigate={P} />
              {!ordinaryOverview && <DashboardCharts reports={overviewReports} t={t} lang={lang} onDrillDown={OverviewChartFilter} />}
              <div className="dashboard-grid dashboard-overview-grid">
                <section className={'panel lm-data-view dashboard-reports friendly-report-list' + (ordinaryOverview ? ' reports-page-list employee-overview-list' : '')} aria-labelledby="dashboard-reports-heading">
                  <div className="section-heading">
                    <div className="dashboard-list-heading"><span className="dashboard-list-icon"><Receipt size={22} aria-hidden="true" /></span>
                      <div><h2 id="dashboard-reports-heading">{t('Toate deconturile', 'All reports')}</h2>
                      </div>
                    </div>
                    {ordinaryOverview && <button className="secondary" type="button" onClick={()=>P('reports')}>{t('Mergi la Deconturi','Go to reports')} <ChevronRight size={16} aria-hidden="true"/></button>}
                  </div>
                  {list(overviewReports, false, ordinaryOverview, true, ordinaryOverview, overviewChartFilter, () => OverviewChartFilter(null))}
                </section>
              </div>
            </>
          )}
          {page === 'finance-overview' && globalOverview && !sessionExpired && (
            <FinanceLiveOverview key={me.id} t={t} lang={lang}
              open={role('Finance') ? (id: string) => openFinance(id) : open}
              openWorkspace={role('Finance') ? () => P('finance') : undefined} />
          )}
          {['reports', 'approvals', 'finance'].includes(page) && (
            <>
              <PageHeader>
                <div>
                  {page !== 'reports' && <span className="eyebrow">{t('LISTĂ DECONTURI', 'REPORT LIST')}</span>}
                  <h1>
                    {page === 'approvals'
                      ? t('Aprobări', 'Approvals')
                      : page === 'finance'
                        ? t('Spațiu de lucru Finance', 'Finance workspace')
                        : t('Deconturi', 'Expense reports')}
                  </h1>
                  
                </div>
                {role('Employee') && page === 'reports' && (
                  <button
                    className="primary"
                    disabled={busy||workspaceReadFailed||sessionExpired}
                    onClick={createReport}
                  >
                    <Plus size={18} />
                    {t('Decont nou', 'New report')}
                  </button>
                )}
              </PageHeader>
              {page === 'approvals' && <>
                <div className="stats dashboard-stats manager-approval-stats">
                  <Stat title={t('De aprobat de mine','My pending approvals')} value={String(approvals.actionable)} note={t('Alocate sau delegate, fără propriile deconturi','Assigned or delegated, excluding your own reports')} icon={<CheckCheck/>} tone="violet"/>
                  <Stat title={t('Cea mai veche aprobare','Oldest pending approval')} value={String(Math.max(0,...reports.filter(r=>r.canApprove).map(r=>r.ageDays || 0))) + t(' zile',' days')} note={t('Vechimea decontului, de la creare','Report age since creation')} icon={<Clock/>} tone="orange"/>
                  {role('Employee') && <Stat title={t('Deconturile mele în curs de aprobare','My reports awaiting approval')} value={String(approvals.own)} note={t('Decizia aparține altui manager','Decision belongs to another manager')} icon={<Receipt/>} tone="blue"/>}
                </div>
                <section className="panel" aria-labelledby="manager-queue-heading">
                  <div className="section-heading">
                    <div><h2 id="manager-queue-heading">{t('Deconturi de aprobat','Reports to approve')}</h2><p className="muted">{t('Deschide decontul, verifică documentele originale și confirmă decizia. Lista include aprobările delegate active.','Open the report, review the originals and confirm your decision. Active delegated approvals are included.')}</p></div>
                    <button className="secondary" type="button" disabled={busy} onClick={()=>void run(()=>refreshReportList())}>{t('Actualizează lista','Refresh list')}</button>
                  </div>
                  {list(reports.filter(r=>r.canApprove).sort((a,b)=>(b.ageDays||0)-(a.ageDays||0)), true)}
                </section>
                {role('Employee') && <section className="panel manager-own-reports" aria-labelledby="manager-own-reports-heading">
                  <h2 id="manager-own-reports-heading">{t('Deconturile mele','My expense reports')}</h2>
                  <p className="muted">{t('Urmărește propriile deconturi, inclusiv cele trimise, aprobate și returnate. Nu le poți aproba singur.','Track your own reports, including submitted, approved and returned reports. You cannot approve them yourself.')}</p>
                  {list(reports.filter(r=>r.employeeId===me.id))}
                </section>}
              </>}
              {page === 'reports' && <section className="panel reports-page-list" aria-label={t('Lista deconturilor','Report list')}>
                {list(reports, false, true, true, ordinaryOverview)}
              </section>}
              {page === 'finance' && (
                <>
                  <FinanceWorklist key={me.id} t={t} open={(id:string,tab:AppRoute['tab'])=>openFinance(id,false,tab)}
                    edit={(id:string)=>openFinance(id,true)} masters={masters} label={label}
                    view={financeQueueView} onView={FinanceQueueView}
                    openOverview={()=>P('finance-overview')} openHistory={()=>P('posting')} />
                  {/* Supplier operations have a separate permission-gated destination. */}
                </>
              )}
            </>
          )}
          {(page === 'forbidden' || page === 'not-found') && (
            <section className="panel lm-recovery-panel" role="status">
              <WorkspaceArtwork kind={page==='forbidden'?'security':'overview'}/>
              <div><h1>{page === 'forbidden' ? t('Acces indisponibil', 'Access unavailable') : t('Pagina nu există', 'Page not found')}</h1>
              <p>{page === 'forbidden' ? t('Contul tău nu are acces la această pagină.', 'Your account cannot access this page.') : t('Verifică adresa sau revino la pagina principală.', 'Check the address or return to the dashboard.')}</p>
              <button type="button" className="primary" onClick={() => P('dashboard')}>{t('Pagina principală', 'Dashboard')}</button></div>
            </section>
          )}
          {page === 'detail' && (!detail || detail.report.id !== route.reportId) && (
            <section className="panel" role={detailError ? 'alert' : 'status'}>
              <h1>{detailError ? t('Decont indisponibil', 'Report unavailable') : t('Se încarcă decontul…', 'Loading report…')}</h1>
              {detailError && <><p>{localizeRequestError(detailError,t)}</p><div className="actions">
                <button type="button" className="primary" disabled={sessionExpired} onClick={()=>{DetailError('');DetailReadAttempt(n=>n+1);}}>{t('Reîncearcă deschiderea','Retry opening report')}</button>
                <button type="button" className="secondary" onClick={() => P(route.workspace === 'finance' ? 'finance' : 'reports')}>{route.workspace === 'finance' ? t('Înapoi la Finance','Back to Finance') : t('Înapoi la deconturi', 'Back to reports')}</button></div></>}
            </section>
          )}
          {page === 'detail' && detail && detail.report.id === route.reportId && (
            <ReportDetail
              key={detail.report.id + ':' + (route.workspace || 'reports') + ':' + !!route.edit}
              financeWorkspace={route.workspace === 'finance'}
              financeEditing={route.workspace === 'finance' && !!route.edit}
              onFinanceMode={(edit:boolean)=>navigate({...route, edit})}
              openReimbursements={()=>{FinanceQueueView('payment');P('finance');}}
              detail={detail}
              me={me}
              masters={masters}
              label={label}
              t={t}
              state={state}
              busy={busy||detailStale||sessionExpired}
              run={run}
              change={change}
              refresh={() => refresh(detail.report.id)}
              refreshStatus={(signal:AbortSignal) => refreshReportStatus(detail.report.id, signal)}
              statusEnabled={!sessionExpired}
              tab={route.tab || 'expenses'}
              onTab={(tab: string) => navigate({...route, page:'detail', reportId:detail.report.id, tab})}
              back={() => {
                if (route.workspace === 'finance') { P('finance'); return; }
                const target = {page:window.history.state?.returnPage || 'reports'};
                P(canVisit(target, me.roles) && !['detail','not-found'].includes(target.page) ? target.page : 'reports');
              }}
            />
          )}
          {page === 'profile' && <ProfilePage me={me as any} lang={lang} setLanguage={L} />}{' '}
          {page === 'reporting' && <Reporting t={t} run={run} open={open} />}{' '}
          {page === 'assignments' && <Assignments key="organization" section="organization" t={t} run={run} busy={busy} />}{' '}
          {page === 'cost-centre-owners' && <Assignments key="owners" section="owners" t={t} run={run} busy={busy} />}
          {page === 'settings' && <MasterPage key="master" section="master" t={t} run={run} refresh={load} onImport={()=>P('imports')} />}
          {page === 'imports' && <MasterPage key="imports" section="import" t={t} run={run} refresh={load} onManual={()=>P('settings')} />}
          {page === 'email-settings' && <EmailSettings t={t} run={run} statusEnabled={!sessionExpired} />}
          {page === 'notification-rules' && <MasterPage key="notifications" section="notifications" t={t} run={run} refresh={load} />}
          {page === 'erp-settings' && <MasterPage key="erp" section="erp" t={t} run={run} refresh={load} />}
          {page === 'erp-acceptance' && <>
            <PageHeader><div><h1>{t('Control și acceptanță ERP','ERP controls & acceptance')}</h1></div></PageHeader>
            <section className="panel lm-operation-panel"><FinanceAcceptancePanel t={t} run={run} masters={masters} me={me}/></section>
          </>}
          {page === 'policy-settings' && <MasterPage key="policies" section="policies" t={t} run={run} refresh={load} />}
          {page === 'users' && <UsersPage t={t} run={run} />}
          {page === 'employee-import' && <>
            <PageHeader><div><h1>{t('Import angajați și manageri','Import employees and managers')}</h1></div></PageHeader>
            <EmployeeImport t={t} run={run} refresh={load}/>
          </>}
          {page === 'finance-suppliers' && <FinanceQueue t={t} run={run} />}
          {page === 'cards' && (
            <Reconciliation t={t} masters={masters} label={label} run={run} open={open} />
          )}
          {page === 'card-exceptions' && role('Finance') && <>
            <PageHeader><div><h1>{t('Excepții ale tranzacțiilor bancare','Bank transaction exceptions')}</h1></div></PageHeader>
            <BankCharges t={t} run={run} masters={masters} refresh={load}/>
          </>}
          {page === 'delegations' && <DelegationPage t={t} run={run} busy={busy} />}
          {page === 'audit' && <AuditSearch t={t} run={run} />}{' '}
          {page === 'jobs' && <JobsPage t={t} run={run} busy={busy} statusEnabled={!sessionExpired} />}
          {page === 'ocr-templates' && <>
            <PageHeader><div><h1>{t('Șabloane OCR furnizori','Supplier OCR layouts')}</h1></div></PageHeader>
            <SupplierTemplates t={t} run={run}/>
          </>}

    </AppLayout>
  );
}
function receiptWithSource(editing: Any, r: Any, detail: Any) {
  const group = detail.sourceGroups?.find((g: Any) =>
    editing.sourceGroupId ? g.id === editing.sourceGroupId : !!editing.id && g.expenseId === editing.id);
  const attachment = r.attachments?.find(
    (a: Any) =>
      !a.archived &&
      (group
        ? a.id === group.bundleId
        : editing.id && JSON.parse(a.coveredLines || '[]').includes(editing.id)),
  );
  const regions = group ? JSON.parse(group.regions) : [];
  const sourceOriginal =
    editing.sourceOriginal ||
    (attachment
      ? {
          ...attachment,
          reportId: r.id,
          url:
            '/api/report-attachments/' +
            attachment.id +
            (attachment.mime === 'application/pdf' ? '#page=' + (regions[0]?.page || 1) : ''),
          previewUrl:
            attachment.mime === 'image/heic'
              ? '/api/reports/' + r.id + '/documents/' + attachment.id + '/preview'
              : null,
        }
      : null);
  return {
    ...editing,
    reportId: r.id,
    sourceOriginal,
    sourceAttachmentId: editing.sourceAttachmentId || group?.bundleId,
    sourceGroupId: editing.sourceGroupId || group?.id,
    countedIntake: editing.countedIntake || attachment?.receiptMode === 'Counted',
    manualCountSlot: editing.manualCountSlot || group?.manualCountSlot,
    ocrCandidate:
      (group
        ? {
            ...editing.ocrCandidate,
            id: group.id,
            fields: JSON.parse(group.fields),
            taxes: JSON.parse(group.taxes),
            regions,
            pages: Array.from(new Set(regions.map((v: Any) => v.page))),
          }
        : editing.ocrCandidate),
  };
}
function ReportDetail({
  detail,
  me,
  masters,
  label,
  t,
  state,
  busy,
  change,
  refresh,
  refreshStatus,
  statusEnabled = true,
  run,
  back,
  tab: requestedTab,
  onTab: T,
  financeWorkspace = false,
  financeEditing = false,
  onFinanceMode,
  openReimbursements,
}: Any) {
  const r = detail.report;
  // Creation has a single expense workspace, even for an administrator.
  const creating = r.state === 'DRAFT' || (!financeWorkspace && r.employeeId === me.id && ['REJECTED','EMPLOYEE_CORRECTION'].includes(r.state));
  const tab = creating ? 'expenses' : requestedTab;
  useEffect(() => { if (creating && requestedTab !== 'expenses') T('expenses'); }, [creating, requestedTab]);
  const [purpose, Purpose] = useState(r.purpose),
    [editing, Editing] = useState<Any | null>(null),
    [reason, Reason] = useState(''),
    [headerEditing, HeaderEditing] = useState(false);
  const [externalReference,ExternalReference]=useState('');
  const [externalChecked,ExternalChecked]=useState(false);
  const [splitRequest, SplitRequest] = useState<{fileId:string;groupId:string}|null>(null);
  const [financePreview, FinancePreview] = useState<Any|null>(null);
  const [expenseDetailId, ExpenseDetailId] = useState<string|null>(null);
  const [routingDirty, RoutingDirty] = useState(false);
  const [financeIntake, FinanceIntake] = useState(false);
  const [draftResetOpen, DraftResetOpen] = useState(false);
  useEffect(()=>{if(editing)FinancePreview(null);},[editing?.id, !!editing]);
  useEffect(()=>{if(financePreview)document.getElementById('finance-inline-preview')?.scrollIntoView({block:'nearest',inline:'nearest'});},[financePreview?.id]);
  useEffect(() => {SplitRequest(null); FinancePreview(null); DraftResetOpen(false); Reason(''); ExternalReference(''); ExternalChecked(false); ExpenseDetailId(null);}, [r.id]);
  const [headerPayment, HP] = useState(r.payment || r.lines[0]?.data.payment || ''),
    [headerCard, HC] = useState(r.cardId || r.lines[0]?.data.cardId || ''),
    [headerCostCenter, HCC] = useState(r.payment || r.lines.length ? r.costCenter || '' : '');
  const captureRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const focusHeader = () => {
    headerRef.current?.scrollIntoView({block:'start'});
    headerRef.current?.querySelector<HTMLInputElement>('[data-report-purpose]')?.focus({preventScroll:true});
  };
  const openHeader = () => {
    if (!needsHeader && !canEditConfirmedHeader) return;
    HeaderEditing(true);
    if (headerEditing) focusHeader();
  };
  useEffect(() => { if (headerEditing) focusHeader(); }, [headerEditing]);
  const continueAfterHeader = useRef(false);
  useEffect(() => {
    Purpose(r.purpose);
    HP(r.payment || r.lines[0]?.data.payment || '');
    HC(r.cardId || r.lines[0]?.data.cardId || '');
    HCC(r.payment || r.lines.length ? r.costCenter || '' : '');
  }, [r.id, r.purpose, r.payment, r.cardId, r.costCenter]);
  const own = !financeWorkspace &&
    me.roles.includes('Employee') && r.employeeId === me.id &&
    ['DRAFT', 'REJECTED', 'EMPLOYEE_CORRECTION'].includes(r.state);
  const finance = me.roles.includes('Finance');
  const selfFinance = r.employeeId === me.id && finance;
  const auditFinance = (financeWorkspace && finance) || (r.employeeId !== me.id && (finance || me.roles.includes('Auditor')));
  const showFinancials = auditFinance;
  // Role membership alone must not show Finance-only warnings in personal reports.
  const visibleIssues = (detail.issues || []).filter((p:Any) =>
    financeWorkspace || (me.roles.includes('Auditor') && r.employeeId !== me.id)
    || !(p.code === 'duplicate_exact' || p.code === 'duplicate_probable' || String(p.code || '').startsWith('supplier_registry_')));
  // Finance checks registration at the receipt date independently of the name lookup.
  // Keep the registry outside the render/save critical path and respect its rate limit.
  const registryPairs = Array.from(new Map<string,Any>(r.lines.filter((l:Any)=>l.data.country==='RO' && l.data.hasCompanyCui && /^(RO\\s*)?\\d+$/i.test(String(l.data.cui||'')) && /^\\d{4}-\\d{2}-\\d{2}$/.test(String(l.data.date||'')))
    .map((l:Any)=>[String(l.data.cui).replace(/^RO\\s*/i,'')+'|'+l.data.date,{cui:l.data.cui,date:l.data.date}] as [string,Any])).values());
  const registryKey = registryPairs.map(p=>p.cui+'|'+p.date).sort().join(';');
  const checkedRegistry=useRef(new Set<string>());
  useEffect(()=>{
    if(!financeWorkspace || !finance || editing || !registryKey) return;
    let active=true;
    void (async()=>{
      let changed=false;
      for(const pair of registryPairs){
        const key=pair.cui+'|'+pair.date;
        if(!active) break;
        if(checkedRegistry.current.has(key)) continue;
        checkedRegistry.current.add(key);
        try{await api('/suppliers/validate','POST',pair);changed=true;}catch{/* Finance retains the unresolved registry warning. */}
        await new Promise(resolve=>setTimeout(resolve,1100));
      }
      if(active && changed) await refresh();
    })().catch(()=>{});
    return ()=>{active=false;};
  },[financeWorkspace,finance,r.id,registryKey,!!editing]);
  const financeContextEdit = !financeWorkspace || financeEditing;
  const correctionAllowed = detail.financeCanEdit === true;
  // Own receipts may be corrected only in the audited correction revision;
  // completing Finance review of one's own report is never allowed.
  const financeReview = auditFinance && finance && financeContextEdit && correctionAllowed &&
    (!selfFinance || r.state === 'FINANCE_CORRECTION') &&
    ['FINANCE_REVIEW', 'FINANCE_CORRECTION', 'READY_FOR_ERP', 'PENDING_VENDOR', 'PENDING_CARD_MATCH'].includes(r.state);
  const financeCorrection = financeReview && r.state === 'FINANCE_CORRECTION';
  const canStartFinanceCorrection = auditFinance && finance && financeContextEdit && correctionAllowed && r.state !== 'FINANCE_CORRECTION';
  const financeDecisions = finance && !selfFinance && !own;
  const canForceApprove=financeDecisions && correctionAllowed && ['MANAGER_REVIEW','REAPPROVAL_REQUIRED','FINANCE_CORRECTION'].includes(r.state);
  const approvalAssignments: Any[] = detail.approvalAssignments || [];
  const myApprovalAssignments = approvalAssignments.filter((assignment:Any)=>assignment.canApprove);
  const editable = own || financeReview;
  // Finance's full OCR tools apply to authorized Finance edits, not personal drafts.
  const ocrTools = financeReview || (own && me.roles.includes('OcrTrainer'));
  const ocrIntake = editable;
  const decision = !financeWorkspace && myApprovalAssignments.length > 0;
  // Unlock expenses only after all required header fields have been saved.
  const headerReady = !!String(r.purpose || '').trim() && ['Personal','CompanyCard'].includes(r.payment) && !!r.costCenter?.trim()
    && (r.payment === 'Personal' ? !r.cardId : !!r.cardId);
  const needsHeader = editable && !headerReady;
  // Confirmed general details stay read-only during employee creation.
  const canEditConfirmedHeader = !creating && financeReview;
  // Do not conceal historical receipts or restrict read-only reviewers.
  // Keep an open receipt mounted even if an old report has incomplete general details.
  const headerSetup = own && needsHeader && r.lines.length === 0 && !editing;
  // The pending OCR/scan panel already reports actual worker states. A
  // single, detail-only GET keeps it and the submission checks current.
  // Pause reads during mutations, initial header entry, and receipt editing.
  const processingDocuments = [...(r.attachments || []), ...r.lines.flatMap((line:Any)=>line.evidence || [])]
    .some((file:Any)=>!file.archived && (file.scan==='Pending' ||
      (file.ocr && ['Pending','Processing'].includes(JSON.parse(file.ocr).state))));
  const liveStatus = useStatusRead('report:'+r.id, (signal)=>refreshStatus(signal),
    processingDocuments ? 1500 : 15000,
    statusEnabled && !busy && !editing && !needsHeader && !headerEditing && !routingDirty,
    false);
  const headerChanged = purpose !== r.purpose || headerPayment !== r.payment ||
    (headerPayment === 'CompanyCard' ? headerCard || null : null) !== (r.cardId || null) ||
    headerCostCenter !== (r.costCenter || '');
  const headerSaveDisabled = busy || !headerChanged || (financeReview && reason.trim().length<3)
    || !String(purpose || '').trim() || !['Personal','CompanyCard'].includes(headerPayment) || !headerCostCenter.trim()
    || (headerPayment === 'CompanyCard' && !headerCard);
  const version = { version: r.version, reason: own ? '' : reason };
  const action = (a: string, managerId?: string) => change('/reports/' + r.id + '/actions/' + a,
    {...version,approvalManagerId:managerId || null});
  const personalReimbursement=compare(String(r.personal??'0'),'0')>0;
  const paymentPending=!!detail.payment&&detail.payment.state!=='Paid';
  const externalSettlement=personalReimbursement&&!detail.payment;
  const closeReport=()=>change('/reports/'+r.id+'/actions/close',{
    ...version,externalPaymentReference:externalSettlement?externalReference.trim():null,
    checkedExternalPayment:externalSettlement&&externalChecked,
  });
  const saveHeader = async () => {
    if (headerSaveDisabled) return;
    if (financeCorrection && r.lines.length && (headerPayment!==r.payment || (headerCard||null)!==(r.cardId||null))
      && !window.confirm(t('Schimbi plata/cardul pentru toate bonurile active? Reconfirmă FX după modificare.',
        'Change payment/card for all active receipts? Reconfirm FX after the change.'))) return;
    if (needsHeader) {
      continueAfterHeader.current = true;
      if (tab !== 'expenses') T('expenses');
    }
    const cardId = headerPayment === 'CompanyCard' ? headerCard : null;
    const result = await change('/reports/' + r.id, {
      ...version, purpose: purpose.trim(),
      // A purpose-only correction does not reconfigure already selected payment/card.
      ...(headerPayment !== r.payment || cardId !== (r.cardId || null) || !r.payment
        ? {payment:headerPayment,cardId,costCenter:headerCostCenter} : {}),
      ...(headerCostCenter !== (r.costCenter || '') ? {costCenter:headerCostCenter} : {}),
    }, 'PATCH');
    if (!result) continueAfterHeader.current = false;
    else HeaderEditing(false);
  };
  useEffect(() => {
    // Unlock only when the refreshed server report has all required fields.
    if (!headerReady || tab !== 'expenses' || !continueAfterHeader.current || !captureRef.current) return;
    continueAfterHeader.current = false;
    captureRef.current.focus({ preventScroll: true });
    captureRef.current.scrollIntoView({ block: 'start' });
  }, [headerReady, tab, editable]);
  const blockingCount = visibleIssues.filter((issue: Any) => issue.blocking).length;
  const nextStep = own
    ? !headerReady
      ? t('Confirmă datele generale pentru a adăuga bonuri.', 'Confirm report details to add receipts.')
      : !r.lines.length
        ? t(
            'Adaugă primul bon: selectează o fotografie sau un PDF.',
            'Add your first receipt: choose a photo or PDF.',
          )
        : blockingCount
          ? t(
              `Corectează ${blockingCount} ${blockingCount === 1 ? 'problemă' : 'probleme'} înainte de trimitere.`,
              `Fix ${blockingCount} ${blockingCount === 1 ? 'issue' : 'issues'} before submitting.`,
            )
          : t(
              'Verifică bonurile și trimite decontul la aprobare.',
              'Review your receipts and submit for approval.',
            )
    : decision
      ? t('Verifică bonurile și apoi aprobă sau respinge.', 'Review the receipts, then approve or reject.')
      : finance && ['FINANCE_REVIEW', 'READY_FOR_ERP'].includes(r.state)
        ? t(
            'Verifică documentele, sumele și excepțiile înainte de finalizare.',
            'Review documents, amounts and exceptions before finishing.',
          )
        : null;
  // Document details belong to the expense, while common payment/approval
  // information is shown once in the report header, not repeated in each row.
  const expensePaymentLabel = (data: Any) => {
    if (data.payment === 'Personal') return t('Plată personală', 'Personal payment');
    if (data.payment === 'CompanyCard') {
      const card = masters.find((m: Any) => m.kind === 'cards' && m.id === data.cardId);
      return t('Card companie', 'Company card') + (card ? ' · ' + label(card) : '');
    }
    return data.payment || '—';
  };
  const paymentKinds = new Set(r.lines.map((l:Any) => l.data.payment + '|' + (l.data.cardId || '')));
  const mixedExpensePayments = paymentKinds.size > 1;
  const expenseColumns = 6;
  const commonPayment = !mixedExpensePayments && r.lines.length > 0
    ? expensePaymentLabel(r.lines[0].data) : null;
  const expenseDocumentLabel = (d: Any) => {
    if (d.documentType === 'Receipt') return t('Bon fiscal', 'Receipt');
    if (['Invoice','InvoiceWithCui','InvoiceWithoutCui'].includes(d.documentType)) return t('Factură','Invoice');
    const master = masters.find((m:Any)=>m.kind === 'documentTypes' && m.code === d.documentType &&
      m.from <= d.date && (!m.to || m.to >= d.date));
    return master ? label(master) : d.documentType || '—';
  };
  const vatTreatmentLabel = (value:string) => ({
    EXEMPT:t('Scutit','Exempt'),
    OUTSIDE_SCOPE:t('În afara sferei','Outside scope'),
    NOT_PRESENT:t('TVA neprezentat','VAT not present'),
    UNKNOWN:t('De verificat','Needs review'),
  } as Record<string,string>)[value] || value;
  const receiptEditor = editing ? (
        <section className="receipt-workbench-shell" id="receipt-workbench"
          aria-label={t('Completarea bonului în decont', 'Receipt entry in report')}>
          {financeReview && <Field name={t('Motiv corecție Finance', 'Finance correction reason')}>
            <input data-finance-reason value={reason} onChange={(e) => Reason(e.target.value)}
              placeholder={t('Motivul modificărilor în review', 'Reason for changes during review')} required />
          </Field>}
          <div className="receipt-workbench-editor">
          {tab === 'expenses' && editing && (
            <ExpenseModal
              inline
              key={editing.id || editing.draftKey}
              expense={receiptWithSource(editing, r, detail)}
              reportPayment={r.payment || r.lines.find((l: Any) => l.id !== editing.id)?.data.payment}
              reportCardId={
                r.cardId || r.lines.find((l: Any) => l.id !== editing.id)?.data.cardId || null
              }
              reportCostCenter={r.costCenter || ''}
              reportHeaderReady={headerReady}
              onEditReportDetails={needsHeader || canEditConfirmedHeader ? openHeader : undefined}
              employeeCostCenter={detail.employeeCostCenter || ''}
              finance={financeReview}
              ocrTools={ocrTools}
              financeReason={financeReview ? reason : ''}
              draftStorageKey={
                editing.sourceGroupId ? 'ocr-draft:' + editing.sourceGroupId : 'receipt-draft:' + r.id
              }
              // Local recovery is scoped to the authenticated actor, not only
              // the document: another user sharing a device sees no backup.
              localDraftScope={me.id + ':' + (editing.sourceGroupId
                ? 'ocr-draft:' + editing.sourceGroupId : 'receipt-draft:' + r.id)}
              masters={masters}
              label={label}
              t={t}
              busy={busy}
              onClose={() => Editing(null)}
              onSeparateReceipts={ocrTools && !editing.id && editing.sourceGroupId && editing.sourceAttachmentId && r.attachments?.some((a:Any) => a.id === editing.sourceAttachmentId && a.receiptMode !== 'Single' && a.receiptMode !== 'Manual' && a.receiptMode !== 'Counted') ? () => {
                SplitRequest({fileId:editing.sourceAttachmentId, groupId:editing.sourceGroupId});
                Editing(null);
              } : undefined}
              onDiscard={editing.countedIntake ? undefined : editing.manualEntry && !editing.id ? async () => {} : !editing.id && editing.sourceGroupId && editing.sourceAttachmentId ? async () => {
                await api('/reports/' + r.id + '/documents/' + editing.sourceAttachmentId + '/groups', 'POST', {
                  version: r.version, action: 'discard', groups: [editing.sourceGroupId],
                  reason: own ? 'Receipt explicitly discarded by employee' : reason,
                });
                await refresh();
              } : undefined}
              onSourceSelected={refresh}
              saveDraft={
                editing.sourceGroupId && !editing.id
                  ? async (data: Any) => {
                      await api(
                        `/reports/${r.id}/documents/${editing.sourceAttachmentId}/groups/${editing.sourceGroupId}/fields`,
                        'PATCH',
                        { ...version, data },
                      );
                      // Preserve server draft revision until ReceiptModal can
                      // explicitly clear its own version. Blind PUT {} here
                      // would overwrite edits from a second browser tab.
                      await refresh();
                      Editing(null);
                    }
                  : undefined
              }
              save={async (data: Any, files: File[], openNext = false, financeFx: { rate: string | null; ronAmount: string | null } | null = null) => {
                const currentIndex = r.lines.findIndex((l: Any) => l.id === editing.id);
                const nextReceipt = currentIndex >= 0 ? r.lines[currentIndex + 1] : null;
                const existingIds = new Set(r.lines.map((l: Any) => l.id));
                const result = await change(
                  '/reports/' + r.id + '/lines' + (editing.id ? '/' + editing.id : ''),
                  {
                    ...version,
                    data,
                    sourceAttachmentId: editing.sourceAttachmentId || null,
                    sourceGroupId: editing.sourceGroupId || null,
                    requireOriginal: !editing.id,
                    financeFx: financeReview ? financeFx : null,
                  },
                  editing.id ? 'PATCH' : 'POST',
                  true,
                );
                if (!result) throw new Error(t(
                  'Bonul nu a fost salvat. Păstrează formularul și reîncearcă.',
                  'Receipt was not saved. Keep the form open and retry.'
                ));
                // ReceiptModal owns the current private draft revision and
                // will clear only that version after a successful commit.
                // Blind PUT {} here could overwrite another tab's newer draft.
                const savedLine = editing.id
                  ? result.lines.find((l: Any) => l.id === editing.id)
                  : result.lines.find((l: Any) => !existingIds.has(l.id));
                if (!files.length) {
                  if (openNext && editing.sourceGroupId && !editing.id) {
                    // Follow the remaining OCR groups in this same original,
                    // not a blank manual form. The save above is already final.
                    const file = result.attachments?.find((a: Any) => a.id === editing.sourceAttachmentId && !a.archived);
                    Editing(null);
                    if (file && result.lines.length < 50) await run(async () => {
                      const review = (await api('/reports/' + r.id + '/documents/' + file.id + '/review')).review;
                      const next = review?.candidates?.find((g: Any) => g.state === 'ReviewRequired');
                      if (next && !next.warnings?.some((w: string) => w.startsWith('MULTIPLE_SECTIONS_SINGLE:') || w.startsWith('BOUNDARY_REVIEW:')))
                        Editing(await prepareReceipt(result, file, {...next, sourceGroupId:next.id}, masters, t, refresh, true));
                      // A new expense always begins with a file selection.
                    });
                  } else {
                    Editing(openNext ? (nextReceipt || null) : null);
                  }
                  return;
                }
                Editing(savedLine);
                await run(async () => {
                  let currentVersion = result.version;
                  try {
                    for (const file of files) {
                      const form = new FormData();
                      form.append('file', file);
                      form.append('version', String(currentVersion));
                      form.append('reason', own ? '' : reason);
                      const uploaded = await api(
                        `/reports/${r.id}/lines/${savedLine.id}/evidence`,
                        'POST',
                        form,
                      );
                      currentVersion = uploaded.version;
                    }
                    Editing(openNext ? (nextReceipt || null) : null);
                  } finally {
                    await refresh();
                  }
                });
              }}
            />
          )}
          </div>
        </section>
      ) : null;
  return (
    <div data-ui-workflow="report" className={'report-detail' + (editing ? ' has-receipt-editor' : '') + (financeWorkspace ? ' finance-report-detail' : '') + (financeWorkspace && editing ? ' finance-receipt-editing' : '')}>
      <button className="text-button back" disabled={!!editing} onClick={back}>
        <ChevronLeft size={17} />
        {financeWorkspace ? t('Înapoi la Finance','Back to Finance') : t('Înapoi la deconturi', 'Back to reports')}
      </button>
      <PageHeader>
        <div>
          <span className="eyebrow">
            {r.number}
          </span>
          <h1>{r.purpose || t('Decont nou', 'New expense report')}</h1>
          <span className={'badge ' + r.state.toLowerCase()}>{state(r.state)}</span>
        </div>
        {!headerSetup && <div className="actions report-page-actions">
          {financeWorkspace && !editing && <button className={financeEditing?'secondary':'primary'} disabled={busy || (!financeEditing && !correctionAllowed)}
            title={!correctionAllowed && !financeEditing ? t('Decont blocat de starea ERP','Report locked by ERP status') : undefined}
            onClick={()=>{if(routingDirty && !window.confirm(t('Renunți la planul nesalvat?','Discard the unsaved approval plan?'))) return; onFinanceMode(!financeEditing);}}>
            {financeEditing ? t('Vizualizare','View') : t('Editează decontul','Edit report')}</button>}
          <a
            className="secondary"
            href={'/api/reports/' + r.id + '/pdf'}
            target="_blank"
            rel="noreferrer"
          >
            <FileText size={16} />
            {t('Descarcă PDF', 'Download PDF')}
          </a>
          <a className="secondary" href={'/api/reports/' + r.id + '/pack'}>
            <Download size={16} />
            {t('Dosar decont', 'Report pack')}
          </a>
          {finance && (
            <a className="secondary" href={'/api/reports/' + r.id + '/accounting-details'}>
              <Download size={16} />
              {t('Bonuri și TVA (XLSX)', 'Receipts and VAT (XLSX)')}
            </a>
          )}
        </div>}
      </PageHeader>
      {financeWorkspace && !editing && <section className="report-next-step finance-current-step" aria-label={t('Stare și următorul pas','Status and next step')}>
        <div>
          <strong>{financeStateLabel(r.state,t)}</strong>
          <p>{detail.payment?paymentNextStep(detail.payment.state,t):r.state==='POSTED'&&personalReimbursement?t('Rambursarea personală trebuie confirmată înainte de închidere.','Confirm the personal reimbursement before closing.'):financeNextStep(r.state,t)}</p>
          {detail.payment&&<span className="finance-payment-status" data-state={detail.payment.state}>{paymentStateLabel(detail.payment.state,t)}</span>}
          {visibleIssues.length > 0 && ['FINANCE_REVIEW','FINANCE_CORRECTION','READY_FOR_ERP','PENDING_VENDOR','PENDING_CARD_MATCH'].includes(r.state) &&
            <small>{visibleIssues.filter((p:Any)=>p.blocking).length} {t('verificări blocante','blocking checks')} · {visibleIssues.filter((p:Any)=>!p.blocking).length} {t('atenționări','warnings')}</small>}
          {selfFinance && <small>{t('Decont propriu: verificarea finală necesită alt utilizator Finance.','Your own report requires an independent Finance reviewer.')}</small>}
        </div>
        {finance && correctionAllowed && !creating && tab!=='approvals' && <button className="secondary" type="button" onClick={()=>T('approvals')}>{t('Gestionează aprobatorii','Manage approvers')}</button>}
        {['READY_FOR_ERP','ERP_EXPORTED','POSTED'].includes(r.state) && tab!=='erp' && <button className="secondary" type="button"
          onClick={()=>{if(routingDirty && !window.confirm(t('Renunți la planul nesalvat?','Discard the unsaved approval plan?')))return;T('erp');}}>{t('Deschide etapa ERP','Open ERP stage')}</button>}
      </section>}
      {!financeWorkspace&&!editing&&detail.payment&&<section className="report-next-step" aria-label={t('Stare rambursare','Reimbursement status')}><strong>{paymentStateLabel(detail.payment.state,t)}</strong><p>{displayDateTime(detail.payment.updatedAt,t)}</p></section>}
      {nextStep && !headerSetup && !financeWorkspace && (
        <section className="report-next-step" aria-label={t('Următorul pas', 'Next step')}>
          <strong>{t('Următorul pas', 'Next step')}</strong>
          <p>{nextStep}</p>
        </section>
      )}
      {decision && !editing && <section className="panel manager-review-shortcuts" aria-label={t('Verificare manager','Manager review')}>
        <div><strong>{t('Decont care necesită decizia ta','Report awaiting your decision')}</strong>
          <p className="small muted">{t('Verifică sumele și originalele. Poți decide numai pentru aprobările atribuite.','Review amounts and originals. You may decide only assigned approvals.')}</p></div>
        <div className="actions">
          <button type="button" className="secondary" onClick={() => {
            if (tab !== 'expenses') T('expenses');
            requestAnimationFrame(()=>requestAnimationFrame(()=>{
              const section = document.getElementById('manager-receipt-review');
              section?.focus({preventScroll:true}); section?.scrollIntoView({block:'start'});
            }));
          }}>{t('Verifică bonurile','Review receipts')}</button>
          <button type="button" className="primary" onClick={()=>{
            const section=document.getElementById('manager-decision');
            section?.focus({preventScroll:true});section?.scrollIntoView({block:'start'});
          }}>{t('Mergi la decizie','Go to decision')}</button>
        </div>
      </section>}
      <div className="report-summary">
        <div>
          <small>{t('Total decont', 'Report total')}</small>
          <strong>
            {money(r.total)} <span>RON</span>
          </strong>
        </div>
        <div>
          <small>{t('Rambursare personală', 'Personal reimbursement')}</small>
          <strong>
            {money(r.personal)} <span>RON</span>
          </strong>
        </div>
        <div>
          <small>{t('Cheltuieli / Documente', 'Expenses / Documents')}</small>
          <strong>
            {r.lines.length}{' '}
            <span>
              /{' '}
              {r.lines.reduce((s: number, l: Any) => s + l.evidence.length, 0) +
                (r.attachments?.length || 0)}
            </span>
          </strong>
        </div>
      </div>
      {auditFinance && !financeWorkspace && <div className="expense-tags">
        {Array.from(new Set<string>(r.lines.map((l: Any) => l.data.currency))).map((currency) => (
          <span key={currency}>
            {t('Total documente', 'Document total')} {currency}:{' '}
            {money(
              sum(
                r.lines
                  .filter((l: Any) => l.data.currency === currency)
                  .map((l: Any) => l.data.amount),
              ),
            )}
          </span>
        ))}
        <span>
          {t('Estimare totală', 'Total estimate')}:{' '}
          {money(sum(r.lines.map((l: Any) => l.estimatedRon)))} RON
        </span>
        <span>
          {t('Decontat la bancă (bonuri reconciliate)', 'Bank-settled (reconciled receipts)')}:{' '}
          {money(sum(r.lines.filter((l: Any) => l.reconciled).map((l: Any) => l.settledRon)))} RON
        </span>
      </div>}
      <section className="panel compact report-metadata" data-ui-section="report-facts">
        <h2 className="report-facts-heading">{t('Datele decontului', 'Report details')}</h2>
        {/* Identity data is a static summary, not disabled-looking form controls. */}
        <dl className="report-facts-grid report-facts-static" aria-label={t('Date de identificare, doar citire','Read-only identity details')}>
          <div className="report-fact" data-report-fact="employee">
            <dt><Users className="report-fact-icon" size={22} aria-hidden="true"/>{t('Angajat', 'Employee')}</dt>
            <dd>{r.employeeName || t('Nedisponibil în istoricul acestui decont', 'Not recorded for this report')}</dd>
          </div>
          <div className="report-fact" data-report-fact="approver">
            <dt><ShieldCheck className="report-fact-icon" size={22} aria-hidden="true"/>{t('Aprobator', 'Approver')}</dt>
            <dd>{(own || r.state === 'DRAFT' || r.state === 'REJECTED')
                ? (detail.approvalRouting?.ready
                    ? detail.approvalRouting.managerName
                      + (detail.approvalRouting.routingMode === 'Fixed'
                        ? ' · ' + t('manager fix', 'fixed approver')
                        : ' · ' + detail.approvalRouting.dominantCostCenter)
                    : t('Responsabil neconfigurat — vezi mesajul de mai jos',
                        'Owner not configured — see details below'))
                : detail.managerName || t('Manager neconfigurat', 'No manager assigned')}</dd>
          </div>
          <div className="report-fact" data-report-fact="worker">
            <dt><FileText className="report-fact-icon" size={22} aria-hidden="true"/>{t('Cod Worker', 'Worker code')}</dt>
            <dd>{r.employeeWorker || t('Neconfigurat', 'Not configured')}</dd>
          </div>
          <div className="report-fact" data-report-fact="department">
            <dt><Building2 className="report-fact-icon" size={22} aria-hidden="true"/>{t('Departament', 'Department')}</dt>
            <dd>{r.departmentCode || t('Neconfigurat — contactează administratorul', 'Not configured — contact your administrator')}</dd>
          </div>
        </dl>
        {!detail.approvalRouting?.ready && (own || r.state === 'DRAFT') && (
          <p className="issue warning" role="status">
            {t(detail.approvalRouting?.messageRo || 'Configurează responsabilul centrului de cost.',
               detail.approvalRouting?.messageEn || 'Configure the cost centre owner.')}
          </p>
        )}
        {detail.approvalRouting?.costCenters?.length > 1 && (
          <div className="cost-centre-breakdown" aria-label={t('Totaluri pe centre de cost', 'Totals by cost centre')}>
            <strong>{t('Repartizarea cheltuielilor', 'Allocation by cost centre')}</strong>
            {detail.approvalRouting.costCenters.map((center: Any) => (
              <span key={center.code}>
                {center.code || '—'}: {money(center.totalRon)} RON
                {center.managerName ? ' · ' + center.managerName : ''}
              </span>
            ))}
          </div>
        )}
      </section>
      {editable && (!financeWorkspace || tab === 'expenses') && (needsHeader || (canEditConfirmedHeader && headerEditing)) && (
        <section ref={headerRef} data-ui-section="report-header" className={'panel compact report-header-step' + (needsHeader ? ' awaiting-confirmation' : '') + (headerEditing ? ' is-editing-header' : '')} aria-label={t('Date generale', 'General details')}>
          <h2>{needsHeader ? t('1. Date generale', '1. General details') : t('Date generale', 'General details')}</h2>
          <div className="form-grid">
            <Field name={t('Centru de cost al decontului', 'Report cost centre')}
              note={t('Schimbarea nu modifică alocarea bonurilor.', 'Changing this does not change receipt allocations.')}>
              <NativeSelect required disabled={busy} value={headerCostCenter} onChange={(e) => HCC(e.target.value)}>
                <option value="">{t('Selectează centrul de cost', 'Select cost centre')}</option>
                {masters.filter((m: Any) => m.kind === 'costCenters' && m.active
                    && m.from <= today() && (!m.to || m.to >= today())).map((m: Any) => (
                  <option key={m.id} value={m.code}>{label(m)}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field name={t('Metoda de plată a decontului', 'Report payment method')}>
              <NativeSelect required
                disabled={busy || (r.lines.length > 0 && (!!editing || (!!r.payment && !financeCorrection)))}
                value={headerPayment}
                onChange={(e) => {
                  HP(e.target.value);
                  HC('');
                }}
              >
                <option value="">{t('Selectează metoda de plată', 'Select payment method')}</option>
                <option value="Personal">{t('Plată personală', 'Personal payment')}</option>
                <option value="CompanyCard">{t('Card companie', 'Company card')}</option>
              </NativeSelect>
            </Field>
            {headerPayment === 'CompanyCard' && (
              <Field name={t('Cardul decontului', 'Report company card')}>
                <NativeSelect required
                  disabled={busy || (r.lines.length > 0 && (!!editing || (!!r.cardId && !financeCorrection)))}
                  value={headerCard}
                  onChange={(e) => HC(e.target.value)}
                >
                  <option value="">{t('Selectează cardul', 'Select card')}</option>
                  {masters
                    .filter(
                      (m: Any) =>
                        m.kind === 'cards' &&
                        m.active &&
                        m.from <= today() &&
                        (!m.to || m.to >= today()),
                    )
                    .map((m: Any) => (
                      <option key={m.id} value={m.id}>
                        {label(m)}
                      </option>
                    ))}
                </NativeSelect>
              </Field>
            )}
          </div>
          <p className="small muted">
            {t(
              'Un decont = o singură metodă de plată și un singur card.', 'One report = one payment method and card.',
            )}
          </p>
          <div className="header-edit">
            <Field name={t('Scopul decontului', 'Business purpose')}>
              <Input required data-report-purpose
                disabled={busy}
                aria-invalid={!String(purpose || '').trim()}
                value={purpose}
                onChange={(e) => Purpose(e.target.value)}
                placeholder={t('De exemplu, deplasare la client', 'For example, client visit')}
              />
            </Field>
            {!own && financeReview && (
              <Field name={t('Motivul modificării', 'Reason for change')}>
                <input value={reason} onChange={(e) => Reason(e.target.value)} required />
              </Field>
            )}
          </div>
          <div className="report-header-actions">
            <button type="button" className={needsHeader ? 'primary' : 'secondary'}
              disabled={headerSaveDisabled} onClick={() => void saveHeader()}>
              {needsHeader ? t('Confirmă și treci la cheltuieli', 'Confirm and continue to expenses') : t('Salvează modificările', 'Save changes')}
              {needsHeader && <ChevronRight size={18} aria-hidden="true" />}
            </button>
            {headerEditing && !needsHeader && <button type="button" className="text-button" onClick={() => {
              Purpose(r.purpose); HP(r.payment || r.lines[0]?.data.payment || ''); HC(r.cardId || ''); HCC(r.costCenter || ''); HeaderEditing(false);
            }}>{t('Renunță', 'Cancel')}</button>}
            {needsHeader && <span className="header-confirmation-note">
              {!String(purpose || '').trim() || !headerPayment || !headerCostCenter.trim()
                ? t('Scopul, metoda de plată și centrul de cost sunt obligatorii.', 'Business purpose, payment method and cost centre are required.')
                : headerPayment === 'CompanyCard' && !headerCard
                ? t('Selectează cardul pentru a continua.', 'Select a card to continue.')
                : t('Confirmarea deblochează adăugarea bonurilor.', 'Confirmation unlocks receipt entry.')}
            </span>}
          </div>
        </section>
      )}
      {headerReady && !(canEditConfirmedHeader && headerEditing) && editable && (!financeWorkspace || tab === 'expenses') && (
        <div className="report-header-brief">
          <span>{t('Date generale', 'General details')} · {r.payment === 'CompanyCard' ? t('Card companie', 'Company card') : t('Plată personală', 'Personal payment')} · {r.costCenter || '—'}</span>
          {canEditConfirmedHeader && !editing && <button type="button" className="text-button" disabled={busy} onClick={openHeader}>{t('Editează datele decontului', 'Edit report details')}</button>}
          {!canEditConfirmedHeader && <span className="small muted"><Lock size={14} aria-hidden="true"/> {t('Confirmate','Confirmed')}</span>}
        </div>
      )}
      {headerSetup && (
        <section data-ui-section="locked" className="panel receipt-step-locked" aria-label={t('Cheltuieli blocate', 'Expenses locked')}>
          <Lock size={21} aria-hidden="true" />
          <div>
            <h2>{t('2. Cheltuieli și documente', '2. Expenses and documents')}</h2>
            <p>{t('Disponibil după confirmarea datelor generale.', 'Available after confirming general details.')}</p>
          </div>
        </section>
      )}
      {!headerSetup && <>
      {auditFinance && finance && financeContextEdit && !editing && (!financeWorkspace || (correctionAllowed && tab==='expenses')) && <section className="panel finance-correction-panel">
        <h2>{financeWorkspace ? t('Editare Finance','Finance editing') : t('Corecții și aprobări Finance','Finance corrections and approvals')}</h2>
        <Field name={t('Motiv corecție / reaprobare','Correction / reapproval reason')}>
          <input value={reason} onChange={e=>Reason(e.target.value)} data-finance-reason minLength={3} required placeholder={t('Minimum 3 caractere','At least 3 characters')}/>
        </Field>
        {financeCorrection && !financeWorkspace && <p role="status">{t('Decontul este deschis pentru corecții. Deciziile vechi rămân în istoric; retrimite la aprobare după finalizarea modificărilor.',
          'The report is open for corrections. Old decisions remain in history; resubmit once changes are complete.')}</p>}
        {financeWorkspace && selfFinance && <p className="small muted">{t('Corecțiile proprii necesită o nouă aprobare și verificare Finance independentă.','Your own corrections require new approval and independent Finance review.')}</p>}
        {canStartFinanceCorrection && <button className="primary" disabled={busy || reason.trim().length<3}
          onClick={()=>change('/finance/reports/'+r.id+'/start-correction',{version:r.version,reason})}>
          {t('Deschide pentru corecții Finance','Open for Finance corrections')}</button>}
        {['ERP_EXPORTED','POSTED','CLOSED'].includes(r.state) && <p>{t('Pentru corecții, deschide ERP și anulează exportul nepostat sau înregistrează reversarea ERP înainte de redeschidere.',
          'To correct, open ERP and void the unposted export or record the ERP reversal before reopening.')}
          {' '}<button className="secondary" onClick={()=>T('erp')}>{t('Deschide ERP','Open ERP')}</button></p>}
        {financeCorrection && !financeWorkspace && <FinanceRouting report={r} t={t} run={run} refresh={refresh} reason={reason} onDirty={RoutingDirty} />}
        {(!selfFinance || financeCorrection) && ['FINANCE_CORRECTION','FINANCE_REVIEW','READY_FOR_ERP','PENDING_VENDOR','PENDING_CARD_MATCH','MANAGER_REVIEW','REAPPROVAL_REQUIRED'].includes(r.state) &&
          <button type="button" className="primary" disabled={busy || !headerReady || routingDirty || reason.trim().length<3}
            onClick={()=>{if(window.confirm(t('Trimiți o revizie nouă tuturor aprobatorilor desemnați?','Send a new revision to all assigned approvers?')))
              change('/finance/reports/'+r.id+'/resubmit',{version:r.version,reason});}}>
            {t('Retrimite la aprobare','Resubmit for approval')}
          </button>}
      </section>}
      {!editing && (!financeWorkspace || tab === 'approvals') && approvalAssignments.length > 0 && <section className="panel" aria-label={t('Aprobatori pe cheltuială','Receipt approval assignments')}>
        <h2>{t('Aprobatori pe cheltuială','Receipt approval assignments')}</h2>
        <div className="table-wrap"><table><thead><tr>
          <th>{t('Aprobator','Approver')}</th><th>{t('Bonuri','Receipts')}</th>
          <th>{t('Sumă RON','RON amount')}</th><th>{t('Decizie','Decision')}</th>
        </tr></thead><tbody>{approvalAssignments.map(a=><tr key={a.managerId}>
          <td>{a.managerName}</td><td>{a.positions.join(', ')}</td><td>{money(a.total)}</td>
          <td>{a.financeApproved?t('Aprobat excepțional de Finance','Exceptionally approved by Finance'):a.approved?t('Aprobat','Approved'):t('În așteptare','Pending')}</td>
        </tr>)}</tbody></table></div>
      </section>}
      {!creating && <div className="tabs report-workspace-tabs" id="report-workspace-tabs" role="group" aria-label={t('Secțiuni decont','Report sections')}>
        {[
          ['expenses', t('Cheltuieli', 'Expenses')],
          ...(showFinancials ? [['financials', t('Calcul și FX', 'Calculations & FX')]] : []),
          ...(financeWorkspace ? [['approvals', t('Aprobatori','Approvers')]] : []),
          ['history', t('Istoric și aprobări', 'History & approvals')],
          ...(finance || me.roles.includes('Auditor') ? [['erp', 'ERP']] : []),
        ].map(([id, name]) => (
          <button type="button" key={id} aria-pressed={tab === id} className={tab === id ? 'active' : ''}
            disabled={!!editing && id !== 'expenses'}
            title={editing && id !== 'expenses' ? t('Salvează sau închide bonul înainte de schimbarea filei',
              'Save or close the receipt before switching tabs') : undefined}
            onClick={() => {if(routingDirty && id !== tab && !window.confirm(t('Renunți la planul nesalvat?','Discard the unsaved approval plan?'))) return; T(id);}}>
            {name}
          </button>
        ))}
      </div>}
      {financeWorkspace && tab === 'approvals' && !editing && <section className="panel finance-approvals-tab">
        <h2>{t('Aprobatori și stare','Approvers & status')}</h2>
        {correctionAllowed && finance ? <>
          <FinanceRouting report={r} t={t} run={run} refresh={refresh} reason={reason} onReasonChange={Reason} onDirty={RoutingDirty} />
          <div className="actions">
            {['FINANCE_CORRECTION','FINANCE_REVIEW','READY_FOR_ERP','PENDING_VENDOR','PENDING_CARD_MATCH','MANAGER_REVIEW','REAPPROVAL_REQUIRED'].includes(r.state)&&(!selfFinance||r.state==='FINANCE_CORRECTION')&&
              <button type="button" className="secondary" disabled={busy||!headerReady||routingDirty||reason.trim().length<3} onClick={()=>{if(window.confirm(t('Retrimiți decontul tuturor aprobatorilor?','Resubmit to all assigned approvers?')))change('/finance/reports/'+r.id+'/resubmit',{version:r.version,reason});}}>{t('Retrimite la aprobare','Resubmit for approval')}</button>}
            {canForceApprove&&<button type="button" className="primary" disabled={busy||!headerReady||routingDirty||reason.trim().length<3} onClick={()=>{if(window.confirm(t('Confirmi aprobarea excepțională Finance în locul aprobatorilor restanți? Decizia și motivul vor fi înregistrate în istoric.','Confirm exceptional Finance approval in place of pending approvers? The decision and reason will be recorded.')))change('/finance/reports/'+r.id+'/force-approve',{version:r.version,reason});}}>{t('Aprobă excepțional (Finance)','Exceptional approval (Finance)')}</button>}
            {financeDecisions&&['FINANCE_CORRECTION','FINANCE_REVIEW','READY_FOR_ERP','PENDING_VENDOR','PENDING_CARD_MATCH','MANAGER_REVIEW','REAPPROVAL_REQUIRED'].includes(r.state)&&
              <button type="button" className="secondary" disabled={busy||routingDirty||reason.trim().length<3} onClick={()=>{if(window.confirm(t('Returnezi decontul angajatului pentru corecții?','Return the report to the employee for correction?')))action('return');}}>{t('Returnează angajatului','Return to employee')}</button>}
            {financeDecisions&&['FINANCE_REVIEW','PENDING_VENDOR','PENDING_CARD_MATCH'].includes(r.state)&&
              <button type="button" className="primary" disabled={busy||routingDirty||!headerReady} onClick={()=>action('complete')}>{t('Finalizează verificarea','Complete finance review')}</button>}
          </div>
          {routingDirty&&<small role="status">{t('Salvează planul înainte de schimbarea stării.','Save the plan before changing status.')}</small>}
        </>:<p>{detail.managerName || detail.approvalRouting?.managerName || '—'}</p>}
      </section>}
      {financeWorkspace && !correctionAllowed && tab === 'expenses' && <p className="small muted">{t('Decont blocat pentru editare. Verifică starea exportului în ERP.','Report locked for editing. Check its ERP export status.')}</p>}
      {financeWorkspace && tab === 'expenses' && financeReview && headerReady && !editing && !financeIntake && !(detail.pendingIntake || []).length &&
        <button type="button" className="primary" onClick={()=>FinanceIntake(true)}><Plus size={16}/>{t('Adaugă bon','Add receipt')}</button>}
      {tab === 'expenses' && editable && (headerReady || !!editing) && (!financeWorkspace || financeIntake || !!editing || !!(detail.pendingIntake || []).length) && (
        <CapturePanel
          report={r}
          compactFinance={financeWorkspace}
          ocrTools={ocrTools}
          ocrIntake={ocrIntake}
          sectionRef={captureRef}
          t={t}
          run={run}
          refresh={refresh}
          reason={own ? '' : reason}
          edit={Editing}
          editing={editing}
          activeGroupId={editing ? receiptWithSource(editing, r, detail).sourceGroupId : null}
          splitRequest={splitRequest}
          onSplitRequestHandled={() => SplitRequest(null)}
          editor={receiptEditor}
          autoFill={own || (financeWorkspace && financeReview)}
          busy={busy}
          masters={masters}
          pendingIntake={detail.pendingIntake || []}
          manualDisabled={r.lines.length >= 50 || !headerReady}
        />
      )}
       {(tab === 'expenses' || !!financePreview) && (
        <div className="detail-grid expense-detail-grid" hidden={tab !== 'expenses'}>
          <section data-ui-section="expenses" className="panel expense-table-panel">
            <div className="expense-table-heading">
              <h2>{t('Cheltuieli salvate', 'Saved expenses')} <span className="count">{r.lines.length}/50</span></h2>
              <div className="expense-total-top" aria-label={t('Total cheltuieli', 'Expense total')}>
                <span>{t('Total cheltuieli', 'Expense total')}</span>
                <strong>{money(r.total)} RON</strong>
                {r.lines.some((l:Any)=>l.data.currency !== 'RON' && l.financeRon == null && !l.reconciled) &&
                  <small>{t('Include valori estimate în valută', 'Includes estimated foreign-currency values')}</small>}
              </div>
            </div>
            {!r.lines.length && (
              <div className="empty">
                <Receipt size={30} aria-hidden="true" />
                <h3>{t('Nu există încă bonuri salvate.', 'No saved receipts yet.')}</h3>
                {editable && headerReady && <button type="button" className="text-button"
                  onClick={() => {
                    captureRef.current?.focus({ preventScroll: true });
                    captureRef.current?.scrollIntoView({ block: 'start' });
                  }}>
                  {t('Mergi la adăugarea bonurilor', 'Go to receipt entry')}
                </button>}
                {editable && !headerReady && <p>{t('Confirmă mai întâi datele generale.', 'Confirm general details first.')}</p>}
              </div>
            )}
            {r.lines.length > 0 && <div className="expense-table-context">
              <span><strong>{t('Plată', 'Payment')}:</strong> {commonPayment || t('Mixtă — vezi coloana Plată', 'Mixed — see Payment column')}</span>
              <span><strong>{t('Rambursare personală', 'Personal reimbursement')}:</strong> {money(r.personal)} RON</span>
              <span><strong>{t('Aprobator', 'Approver')}:</strong> {r.state === 'DRAFT' || r.state === 'REJECTED' || r.state === 'EMPLOYEE_CORRECTION'
                ? detail.approvalRouting?.managerName || t('Neconfigurat','Not configured')
                : detail.managerName || detail.approvalRouting?.managerName || t('Neconfigurat','Not configured')}</span>
            </div>}

            {r.lines.length > 0 && <div className="expense-table-scroll" role="region" aria-label={t('Tabel cheltuieli', 'Expense table')} tabIndex={0}>
            <table className="saved-expense-table">
              <thead><tr>
                <th scope="col">{t('Bon / dată','Receipt / date')}</th>
                <th scope="col">{t('Furnizor / document','Supplier / document')}</th>
                <th scope="col">{t('Alocare','Allocation')}</th>
                <th scope="col" className="expense-number">{t('TVA','VAT')}</th>
                <th scope="col" className="expense-number">{t('Sumă','Amount')}</th>
                <th scope="col">{t('Acțiuni','Actions')}</th>
              </tr></thead>
              <tbody>
            {r.lines.map((l: Any) => {
              const d = l.data;
              const category = masters.find((m: Any) => m.kind === 'expenseTypes' && m.code === d.category && m.from <= d.date && (!m.to || m.to >= d.date));
              const originals = [...(r.attachments || []).filter((a: Any) => !a.archived && JSON.parse(a.coveredLines || '[]').includes(l.id)).map((a: Any) => {
                const group = detail.sourceGroups?.find((g: Any) => g.expenseId === l.id && g.bundleId === a.id);
                const page = group ? JSON.parse(group.regions || '[]')[0]?.page : null;
                return {...a, url: '/api/report-attachments/' + a.id + (page && a.mime === 'application/pdf' ? '#page=' + page : '')};
              }), ...l.evidence.map((e: Any) => ({...e, url:'/api/evidence/' + e.id}))];
              const manualOcrOriginal = financeReview && !detail.sourceGroups?.some((g: Any) => g.expenseId === l.id)
                ? originals.find((o: Any) => o.receiptMode === 'Manual' && o.scan === 'Clean'
                    && r.lines.filter((other: Any) => JSON.parse(o.coveredLines || '[]').includes(other.id)).length === 1)
                : undefined;
              const finalRon = l.financeRon ?? (l.reconciled ? l.settledRon : null);
              const supplier = d.supplier || '—';
              const companyPrinted = d.hasCompanyCui ?? (d.documentType === 'InvoiceWithCui' ? true : d.documentType === 'InvoiceWithoutCui' ? false : null);
              const vatRows = (d.taxes || []).filter((tax:Any)=>tax.vat != null);
              const printedVat = vatRows.length
                ? formatOriginal(sum(vatRows.map((tax:Any)=>tax.vat)),t('ro-RO','en-GB')) + ' ' + (d.taxCurrency || d.currency)
                : d.vatTreatment && d.vatTreatment !== 'STANDARD' ? vatTreatmentLabel(d.vatTreatment) : '—';
              const date = displayDate(d.date,t);
              return <React.Fragment key={l.id}>
              <tr className="saved-expense-row" data-expense-id={l.id}>
                <td className="expense-date"><strong>#{l.position} · {date}</strong><small className="lm-cell-line" title={d.invoice || expenseDocumentLabel(d)}>{d.invoice || expenseDocumentLabel(d)}</small></td>
                <td className="expense-supplier"><strong className="lm-cell-line" title={supplier}>{supplier}</strong><small className="lm-cell-line" title={d.description || ''}>{d.description || expenseDocumentLabel(d)}</small></td>
                <td className="expense-category"><strong className="lm-cell-line" title={category ? label(category) : d.category || ''}>{category ? label(category) : d.category || '—'}</strong><small className="lm-cell-line" title={d.costCenter || ''}>{d.costCenter || '—'}</small></td>
                <td className="expense-number">{printedVat}</td>
                <td className="expense-number"><strong>{formatOriginal(d.amount,t('ro-RO','en-GB'))} {d.currency}</strong>
                  {showFinancials && d.currency !== 'RON' && <small>{finalRon != null
                    ? t('Final', 'Final') + ': ' + money(finalRon) + ' RON'
                    : t('Estimat', 'Estimated') + ': ' + money(l.estimatedRon) + ' RON'}</small>}
                  {showFinancials && d.currency === 'RON' && finalRon != null && compare(String(finalRon), String(d.amount)) !== 0 &&
                    <small>{t('Final', 'Final')}: {money(finalRon)} RON</small>}
                </td>
                <td><div className="expense-row-actions lm-icon-actions">
                  {(auditFinance || decision) && !editing && originals.some((o:Any)=>o.scan==='Clean') && <button type="button" className="icon"
                    title={t('Previzualizează','Preview')} aria-label={t('Previzualizează','Preview')}
                    aria-expanded={financePreview?.id===l.id}
                    aria-controls={financePreview?.id===l.id?'finance-inline-preview':undefined}
                    onClick={()=>FinancePreview(financePreview?.id===l.id?null:{...l,originals:originals.filter((o:Any)=>o.scan==='Clean')})}><Eye size={19} aria-hidden="true"/></button>}
                  {!financeWorkspace && !(auditFinance || decision) && originals.some((o:Any)=>o.scan==='Clean') && <a href={originals.find((o:Any)=>o.scan==='Clean')!.url} target="_blank" rel="noreferrer" className="icon lm-table-icon-link"
                    title={t('Original','Original')} aria-label={t('Original','Original')}><FileText size={19} aria-hidden="true"/></a>}
                  {!originals.some((o: Any) => o.scan === 'Clean') && <span className="error lm-table-missing" title={t('Lipsește originalul','Missing original')} aria-label={t('Lipsește originalul','Missing original')}><AlertCircle size={18}/></span>}
                  {editable && headerReady && <button type="button" className="icon" title={t('Editează','Edit')} aria-label={t('Editează','Edit')} disabled={busy || !!editing} onClick={() => { HeaderEditing(false); FinancePreview(null); Editing(l); }}><PencilLine size={18} aria-hidden="true"/></button>}
                  <button type="button" className="icon" title={t('Detalii bon','Receipt details')} aria-label={t('Detalii bon','Receipt details')} aria-expanded={expenseDetailId===l.id} aria-controls={expenseDetailId===l.id?'receipt-details-'+l.id:undefined}
                    onClick={()=>ExpenseDetailId(expenseDetailId===l.id?null:l.id)}><ChevronDown size={18} aria-hidden="true"/></button>
                </div></td>
              </tr>
              {expenseDetailId===l.id && <tr className="lm-receipt-expanded-row"><td colSpan={expenseColumns}>
                <div className="lm-receipt-expanded" id={'receipt-details-'+l.id}>
                  <dl className="lm-table-details">
                    {[
                      [t('Nr. document','Document no.'),d.invoice || '—'],
                      [t('Tip document','Document type'),expenseDocumentLabel(d)],
                      [t('Furnizor','Supplier'),supplier],
                      [t('CUI furnizor','Supplier tax ID'),d.cui || '—'],
                      [t('Țară','Country'),d.country==='ZZ'?t('Străinătate','Abroad'):d.country || '—'],
                      [t('CUI companie pe bon','Company ID on receipt'),d.country !== 'RO' || companyPrinted == null ? '—' : companyPrinted ? t('Da','Yes') : t('Nu','No')],
                      [t('Categorie','Category'),category ? label(category) : d.category || '—'],
                      [t('Centru de cost','Cost centre'),d.costCenter || '—'],
                      [t('Proiect','Project'),d.project || '—'],
                      [t('Plată','Payment'),expensePaymentLabel(d)],
                      [t('Aprobator','Approver'),approvalAssignments.find(a=>a.managerId===(l.approvalManagerId || r.managerId))?.managerName || detail.managerName || '—'],
                      [t('TVA document','Document VAT'),printedVat],
                      [t('Descriere','Description'),d.description || '—'],
                    ].map(([label,value])=><div key={label} className={label===t('Descriere','Description')?'lm-table-detail-wide':undefined}><dt>{label}</dt><dd>{value}</dd></div>)}
                  </dl>
                  {editable&&!own&&headerReady&&<Field name={t('Motiv modificare bon','Receipt change reason')}><input required minLength={3} value={reason} onChange={e=>Reason(e.target.value)}/></Field>}
                  <div className="actions lm-detail-actions">
                    {originals.filter((o:Any)=>o.scan==='Clean').map((o:Any,index:number)=><a key={o.id} href={o.url} target="_blank" rel="noreferrer" className="secondary" title={o.name}><FileText size={16}/>{t('Original','Original')} {index+1}</a>)}
                    {editable && headerReady && <>
                      {manualOcrOriginal && <button className="secondary" disabled={busy || !!editing || (!own && reason.trim().length<3)}
                        onClick={async()=>{const prepared=await change(`/reports/${r.id}/lines/${l.id}/ocr-prepare`,{...version,documentId:manualOcrOriginal.id});if(prepared){HeaderEditing(false);FinancePreview(null);Editing(l);}}}><ScanLine size={16}/>{t('Activează OCR','Enable OCR')}</button>}
                      <button className="secondary danger" title={t('Arhivează','Archive')} aria-label={t('Arhivează','Archive')} disabled={busy || !!editing || (!own && reason.trim().length<3)}
                        onClick={()=>{if(window.confirm(t('Arhivezi această cheltuială?','Archive this expense?'))) change(`/reports/${r.id}/lines/${l.id}/archive`,version);}}><Archive size={16}/>{t('Arhivează','Archive')}</button>
                    </>}
                  </div>
                </div>
              </td></tr>}
              {expenseDetailId===l.id && financeReview && !editing && financeWorkspace && <tr className="expense-finance-row finance-compact-exception"><td colSpan={expenseColumns}>
                <Field name={t('Motiv excepție bon','Receipt exception reason')}><input required minLength={3} value={reason} onChange={e=>Reason(e.target.value)}/></Field>
                <NativeSelect aria-label={t('Excepții bon ','Receipt exceptions ')+l.position} value="" disabled={busy || reason.trim().length<3}
                  onChange={e=>{const kind=e.target.value;if(kind && window.confirm(t('Confirmi această excepție pentru bon?','Confirm this receipt exception?'))) change(`/finance/reports/${r.id}/lines/${l.id}/disposition`,{...version,kind});}}>
                  <option value="">{t('Excepții Finance','Finance exceptions')}</option>
                  <option value="notDuplicate">{t('Nu este duplicat','Not a duplicate')}</option>
                  <option value="duplicate">{t('Confirmă duplicat și arhivează','Confirm duplicate and archive')}</option>
                  <option value="duplicateAllowed">{t('Justifică duplicatul','Resolve duplicate')}</option>
                  {l.data.payment==='CompanyCard' && <option value="cardOverride">{t('Excepție reconciliere','Reconciliation exception')}</option>}
                </NativeSelect></td></tr>}
              {expenseDetailId===l.id && financeReview && !financeWorkspace && !editing && <tr className="expense-finance-row"><td colSpan={expenseColumns}>
                <div className="saved-expense-finance-actions">
                  {financeReview && !editing && (
                    <>
                      <button
                        className="text-button"
                        disabled={reason.trim().length < 3}
                        onClick={() =>
                          change(`/finance/reports/${r.id}/lines/${l.id}/disposition`, {
                            ...version,
                            kind: 'notDuplicate',
                          })
                        }
                      >
                        {t('Nu este duplicat', 'Not a duplicate')}
                      </button>
                      <button
                        className="text-button danger"
                        disabled={reason.trim().length < 3}
                        onClick={() =>
                          change(`/finance/reports/${r.id}/lines/${l.id}/disposition`, {
                            ...version,
                            kind: 'duplicate',
                          })
                        }
                      >
                        {t('Confirmă duplicat și arhivează', 'Confirm duplicate and archive')}
                      </button>
                      <button
                        className="text-button"
                        disabled={busy||reason.trim().length<3}
                        onClick={() =>
                          change(`/finance/reports/${r.id}/lines/${l.id}/disposition`, {
                            ...version,
                            kind: 'duplicateAllowed',
                          })
                        }
                      >
                        {t('Justifică duplicatul', 'Resolve duplicate')}
                      </button>
                      {l.data.payment === 'CompanyCard' && (
                        <button
                          className="text-button"
                          onClick={() =>
                            change(`/finance/reports/${r.id}/lines/${l.id}/disposition`, {
                              ...version,
                              kind: 'cardOverride',
                            })
                          }
                        >
                          {t('Excepție reconciliere', 'Reconciliation exception')}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </td></tr>}
              </React.Fragment>;
            })}
              </tbody>
              <tfoot><tr><th scope="row" colSpan={expenseColumns - 2}>{t('TOTAL CHELTUIELI', 'TOTAL EXPENSES')} ({r.lines.length})</th>
                <td className="expense-number" data-expense-total><strong>{money(r.total)} RON</strong></td><td/>
              </tr></tfoot>
            </table>
            </div>}
            {financePreview && (auditFinance || decision) && !editing && <section id="finance-inline-preview" className="finance-inline-preview" aria-label={t('Previzualizare bon','Receipt preview')}>
              <div className="section-heading finance-preview-heading">
                <h3 title={financePreview.data.supplier || financePreview.data.description}>{t('Bon','Receipt')} {financePreview.position} · {financePreview.data.supplier || financePreview.data.description}</h3>
                <div className="actions">
                  {financeReview && headerReady && !editing && <button type="button" className="secondary" onClick={()=>{Editing(financePreview);FinancePreview(null);}}>{t('Editează','Edit')}</button>}
                  <button type="button" className="icon" title={t('Închide previzualizarea','Close preview')} aria-label={t('Închide previzualizarea','Close preview')} onClick={()=>FinancePreview(null)}><X size={18}/></button>
                </div>
              </div>
              <FinanceOriginalPreview key={financePreview.id} line={financePreview} report={r} detail={detail} t={t}/>
            </section>}
            {r.lines.length > 0 && Object.keys(expenseCurrencyTotals(r.lines)).some(c=>c !== 'RON') && <div className="expense-currency-totals" aria-label={t('Totaluri în moneda documentelor', 'Totals by document currency')}>
              <span>{t('Sume originale:', 'Original amounts:')}</span>
              {Object.entries(expenseCurrencyTotals(r.lines)).map(([currency,value])=><strong key={currency}>{formatOriginal(value,t('ro-RO','en-GB'))} {currency}</strong>)}
            </div>}
          </section>
          <aside data-ui-section="review" className="review-panel panel">
             <h2>{financeWorkspace ? t('Verificări','Checks') + ' · ' + visibleIssues.length : t('Verificare înainte de trimitere', 'Submission checklist')}</h2>
            {visibleIssues.length ? (
              visibleIssues.map((p: Any, i: number) => (
                <div className={'issue ' + (p.blocking ? 'blocking' : 'warning')} key={i}>
                  <AlertCircle size={17} />
                  <span>
                    {p.lineId && (
                      <strong>
                        {t('Bon', 'Receipt')}{' '}
                        {r.lines.find((l: Any) => l.id === p.lineId)?.position}:{' '}
                      </strong>
                    )}
                    {t(p.ro, p.en)}
                    {p.lineId && editable && headerReady && (
                      <button
                        className="text-button"
                        disabled={busy || !!editing}
                        onClick={() => Editing(r.lines.find((l: Any) => l.id === p.lineId))}
                      >
                        {t('Corectează bonul', 'Correct receipt')}
                      </button>
                    )}
                  </span>
                </div>
              ))
            ) : (
              <div className="issue ready">
                <CheckCircle2 size={18} />
                {t('Datele sunt complete.', 'Details are complete.')}
              </div>
            )}
            {liveStatus.failed && <p className="small muted" role="status">{t(
              'Starea nu a putut fi actualizată. Se va reîncerca automat.',
              'Status could not be updated. Retrying automatically.')}</p>}
            {own && editing && <p className="small muted">{t('Salvează sau închide bonul aflat în completare înainte de trimitere.', 'Save or close the receipt being entered before submitting.')}</p>}
            {own && (
              <button
                className="primary wide"
                disabled={busy || !!editing || !headerReady || visibleIssues.some((p: Any) => p.blocking)}
                onClick={() => change('/reports/' + r.id + '/submit', version)}
              >
                {t('Trimite la aprobare', 'Submit for approval')}
                <ArrowUpRight size={17} />
              </button>
            )}
            {!financeWorkspace && <div className="privacy">
              <ShieldCheck size={17} />
              {t(
                'Documentele originale sunt păstrate cu istoricul de modificări.',
                'Original documents are retained with change history.',
              )}
            </div>}
          </aside>
        </div>
      )}
      {((financeWorkspace && tab === 'history') || (!financeWorkspace && tab === 'expenses')) && !editing && (decision || auditFinance) && (
        <div id="manager-receipt-review" tabIndex={-1} className="manager-review-target">
          <ReceiptAuditReview report={r} detail={detail} masters={masters} t={t}
            editable={financeReview && headerReady} finance={auditFinance} onEdit={(line:Any)=>{FinancePreview(null); T('expenses'); Editing(line);}} />
        </div>
      )}
      {(!financeWorkspace || tab === 'history') && ((detail.comments || []).length > 0 || decision || finance) && <Comments detail={detail} t={t} run={run} refresh={refresh} allowed={decision || (finance && financeContextEdit)} />}
      {tab === 'history' && <RevisionComparison detail={detail} t={t} run={run} />}{' '}
      {tab === 'history' && <ReportJobs report={r} t={t} busy={busy} statusEnabled={statusEnabled} />}{' '}
      {financeWorkspace && finance && !selfFinance && tab === 'history' && <section className="panel compact">{<Field name={t('Motiv blocare legală','Legal hold reason')}><input value={reason} onChange={e=>Reason(e.target.value)}/></Field>}<button className="secondary" disabled={busy||reason.trim().length<3} onClick={()=>change('/finance/reports/'+r.id+'/legal-hold',{...version,hold:!r.legalHold})}>{r.legalHold?t('Ridică blocarea legală','Release legal hold'):t('Aplică blocare legală','Apply legal hold')}</button></section>}
      {tab === 'history' && (
        <section className="panel">
          <h2>{t('Istoric decont', 'Report history')}</h2>
          <div className="timeline">
            {detail.timeline.map((a: Any) => (
              <div key={a.id}>
                <span className="timeline-dot" />
                <strong>{eventTitle(a.action, t)}</strong>
                <small>
                  {displayDateTime(a.at,t)} · {a.actor}
                </small>
                {a.reason && <p>{a.reason}</p>}
              </div>
            ))}
          </div>
          <h3>{t('Revizii trimise', 'Submitted revisions')}</h3>
          {detail.snapshots.map((s: Any) => (
            <p key={s.revision}>
              <a
                href={`/api/reports/${r.id}/snapshots/${s.revision}`}
                target="_blank"
                rel="noreferrer"
              >
                {t('Revizia', 'Revision')} {s.revision}
              </a>{' '}
              · {displayDateTime(s.at,t)}
            </p>
          ))}
        </section>
      )}
      {tab === 'financials' && !showFinancials && <section className="panel"><p>{t('Calculul final și cursul valutar sunt verificate de Finance. Vezi sumele bonurilor în lista de cheltuieli.', 'Finance verifies final calculations and exchange rates. See receipt amounts in the expenses list.')}</p><button className="secondary" onClick={() => T('expenses')}>{t('Înapoi la cheltuieli', 'Back to expenses')}</button></section>}
      {tab === 'financials' && showFinancials && (
        <FinancialWorkspace
          report={r}
          t={t}
          run={run}
          refresh={refresh}
          finance={finance && auditFinance}
          compact={financeWorkspace}
          editable={financeReview}
          me={me}
          masters={masters}
        />
      )}
      {/* Keep the existing reversible receipt reset available during creation
          without exposing review/history tabs or loading reset data up front. */}
      {creating && own && !editing && headerReady && (
        <details className="panel draft-reset-options" open={draftResetOpen}
          onToggle={event => DraftResetOpen(event.currentTarget.open)}>
          <summary>{t('Golire și restaurare', 'Reset & restore')}</summary>
          {draftResetOpen && <ResetPanel report={r} t={t} run={run} refresh={refresh} editable={editable} showHeading={false} />}
        </details>
      )}
      {tab === 'history' && (
        <ResetPanel report={r} t={t} run={run} refresh={refresh} editable={editable} />
      )}
      {tab === 'erp' && (
        <section className="panel">
          <PostingPreview
            report={r}
            detail={detail}
            t={t}
            run={run}
            finance={finance && !selfFinance && (financeContextEdit || r.state==='READY_FOR_ERP')}
            canDownloadTest={finance}
            canGenerateExport={finance && !selfFinance && !own}
            refresh={refresh}
            busy={busy}
            change={change}
          />
          {finance && <BatchPanel report={r} me={me} t={t} run={run} refresh={refresh} />}
          {finance && !selfFinance && r.state === 'POSTED' && <div className="finance-close-step">
            {paymentPending?<div className="workflow-next-card">
              <strong>{paymentStateLabel(detail.payment.state,t)}</strong>
              <p>{paymentNextStep(detail.payment.state,t)}</p>
              <button type="button" className="primary" disabled={busy} onClick={openReimbursements}>{t('Deschide rambursările','Open reimbursements')}</button>
            </div>:externalSettlement?<div className="workflow-next-card">
              <strong>{t('Confirmă rambursarea înainte de închidere','Confirm reimbursement before closing')}</strong>
              <p className="small muted">{t('Postarea ERP nu dovedește plata. Pregătește rambursarea sau înregistrează o plată deja efectuată în afara aplicației.','ERP posting is not proof of payment. Prepare reimbursement or record a payment already made outside the application.')}</p>
              <button type="button" className="primary" disabled={busy} onClick={openReimbursements}>{t('Deschide rambursările','Open reimbursements')}</button>
              <details className="external-payment-details">
                <summary>{t('Decont achitat deja în afara aplicației','Report already paid outside the application')}</summary>
                <Field name={t('Referință reală din extrasul bancar','Actual bank statement reference')}>
                  <input value={externalReference} disabled={busy} maxLength={120} onChange={e=>ExternalReference(e.target.value)}/>
                </Field>
                <label className="finance-payment-check"><input type="checkbox" checked={externalChecked} disabled={busy} onChange={e=>ExternalChecked(e.target.checked)}/>{t('Am verificat executarea integrală a rambursării și nu voi iniția altă plată.','I verified full settlement and will not initiate another payment.')}</label>
                <button type="button" className="secondary" disabled={busy||!externalChecked||externalReference.trim().length<3} onClick={()=>void closeReport()}>{t('Înregistrează plata și închide decontul','Record payment and close report')}</button>
              </details>
            </div>:<div className="workflow-next-card">
              <strong>{t('Gata de închidere','Ready to close')}</strong>
              <p className="small muted">{detail.payment?.state==='Paid'?t('Rambursarea este confirmată.','Reimbursement has been confirmed.'):t('Nu există rambursare personală de efectuat.','There is no personal reimbursement to settle.')}</p>
              <button className="primary" type="button" disabled={busy} onClick={()=>{if(window.confirm(t('Confirmi închiderea decontului?','Confirm report closure?')))void closeReport();}}>{t('Închide decontul','Close report')}</button>
            </div>}
          </div>}
        </section>
      )}
      {!editing && decision && <ManagerDecisionPanel report={{id:r.id,number:r.number,version:Number(r.version),revision:Number(r.revision),purpose:r.purpose,employeeName:r.employeeName}}
        assignments={myApprovalAssignments.map(a=>({managerId:a.managerId,managerName:a.managerName,positions:a.positions,total:a.total}))} assignmentCount={approvalAssignments.length}
        reason={reason} setReason={Reason} blocked={blockingCount > 0} busy={busy} t={t}
        decide={(kind:string, managerId:string)=>action(kind,managerId)} />}
      {!editing && !decision && financeDecisions && (!financeWorkspace || (tab === 'expenses' && ['FINANCE_REVIEW','READY_FOR_ERP','PENDING_VENDOR','PENDING_CARD_MATCH'].includes(r.state))) && (
        <section data-ui-section="decision" className="panel decision-panel">
          {<Field name={t('Motiv / observații (obligatoriu la returnare)', 'Reason / comments (required for return)')}>
            <Textarea
              value={reason}
              onChange={(e) => Reason(e.target.value)}
              placeholder={t(
                'Obligatoriu pentru respingere, returnare și modificări Finance.',
                'Required for rejection, return and Finance changes.',
              )}
            />
          </Field>}
          <div className="actions">
            {financeDecisions && ['FINANCE_REVIEW','PENDING_VENDOR','PENDING_CARD_MATCH'].includes(r.state) && (
              <>
                <button className="primary" disabled={busy} onClick={() => action('complete')}>
                  {t('Finalizează verificarea', 'Complete finance review')}
                </button>
                <button
                  className="secondary"
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => action('return')}
                >
                  {t('Returnează angajatului', 'Return to employee')}
                </button>
              </>
            )}
            {financeDecisions && !financeWorkspace && r.state === 'POSTED' && tab!=='erp' && (
              <button className="primary" type="button" onClick={() => T('erp')}>
                {t('Deschide etapa de închidere ERP', 'Open ERP closure stage')}
              </button>
            )}
            {financeDecisions && !financeWorkspace && (
              <button
                className="secondary"
                disabled={reason.trim().length < 3}
                onClick={() =>
                  change('/finance/reports/' + r.id + '/legal-hold', {
                    ...version,
                    hold: !r.legalHold,
                  })
                }
              >
                {r.legalHold
                  ? t('Ridică blocarea legală', 'Release legal hold')
                  : t('Aplică blocare legală', 'Apply legal hold')}
              </button>
            )}
          </div>
        </section>
      )}
      </>}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<ThemeProvider>{isLegalPath(window.location.pathname) ? <LegalCenterPage /> : <App />}</ThemeProvider>);
