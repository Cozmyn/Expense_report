import { useEffect, useState } from 'react';
import { Receipt, WalletCards, Clock, CheckCheck, Building2, FileText } from 'lucide-react';
import { api } from '../../api';
import { money, stateText } from '../../ReportDisplay';
import { financeOverviewTotals } from '../../expenseOverview.mjs';
import { ReportList, Stat } from '../../ReportList';
import { PageHeader } from '../layout/PageHeader';
import { DashboardCharts } from './DashboardCharts';
import type { ChartSelection } from './reportChartData.mjs';

type Report = Record<string, any>;
type Props = {
  t: (ro: string, en: string) => string;
  lang: string;
  open: (id: string) => void;
  openWorkspace?: () => void;
};
const refreshMs = 30_000;

export function FinanceLiveOverview({ t, lang, open, openWorkspace }: Props) {
  const [rows, setRows] = useState<Report[] | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [chartFilter, setChartFilter] = useState<ChartSelection | null>(null);

  useEffect(() => {
    let active = true;
    let controller: AbortController | null = null;
    async function refresh() {
      if (!active || controller) return;
      controller = new AbortController();
      setRefreshing(true);
      try {
        // The authenticated server endpoint scopes every response. We never
        // access the Finance-only write/operations workspace for Admin/Auditor.
        const data = await api<Report[]>('/reports', 'GET', undefined, { signal: controller.signal });
        if (!Array.isArray(data)) throw new Error('Invalid reports response');
        if (active) {
          setRows(data);
          setLastUpdated(Date.now());
          setFailed(false);
        }
      } catch {
        if (active) {
          // Clear the previous result on failure, including permission changes.
          setRows(null);
          setChartFilter(null);
          setLastUpdated(null);
          setFailed(true);
        }
      } finally {
        controller = null;
        if (active) setRefreshing(false);
      }
    }
    const visibleRefresh = () => { if (!document.hidden) void refresh(); };
    void refresh();
    const timer = window.setInterval(visibleRefresh, refreshMs);
    document.addEventListener('visibilitychange', visibleRefresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visibleRefresh);
      controller?.abort();
    };
  }, [refreshVersion]);

  const status = (s: string) => Object.hasOwn(stateText, s) ? t(...stateText[s]) : s;
  const totals = rows ? financeOverviewTotals(rows, Object.keys(stateText)) : null;
  const refreshed = lastUpdated === null ? '' : new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ro-RO', {
    dateStyle: 'short', timeStyle: 'medium',
  }).format(new Date(lastUpdated));

  return <>
    <PageHeader>
      <div>
        <span className="eyebrow">FINANCE</span>
        <h1>{t('Finance — Status live', 'Finance — Live status')}</h1>
        <p>{t('Monitorizarea tuturor deconturilor din organizație. Acces de citire; drepturile de operare rămân separate.', 'Monitoring all reports in the organization. Read access; operational permissions remain separate.')}</p>
      </div>
      {openWorkspace && <button className="secondary" type="button" onClick={openWorkspace}>{t('Spațiu de lucru Finance', 'Finance workspace')}</button>}
    </PageHeader>
    <section className="panel lm-data-view finance-live-refresh" aria-label={t('Actualizare status live', 'Live status refresh')}>
      <div className="section-heading">
        <div>
          <strong>{failed ? t('Date indisponibile', 'Data unavailable') : refreshing ? t('Se actualizează…', 'Refreshing…') : t('Status actualizat', 'Status updated')}</strong>
          <p className="muted" role="status">{refreshed ? t('Ultima actualizare: ', 'Last updated: ') + refreshed : t('Nu există încă o actualizare confirmată.', 'No confirmed update yet.')} · {t('Automat la 30 de secunde cât timp pagina este vizibilă.', 'Automatically every 30 seconds while the page is visible.')}</p>
        </div>
        <button type="button" className="secondary" disabled={refreshing} onClick={() => setRefreshVersion(v => v + 1)}>{t('Actualizează acum', 'Refresh now')}</button>
      </div>
    </section>
    {failed && <p className="panel error" role="alert">{t('Nu s-au putut actualiza deconturile. Datele anterioare nu sunt afișate. Încearcă din nou.', 'Reports could not be refreshed. Previous data is not displayed. Please retry.')}</p>}
    {rows === null && !failed && <p className="panel muted" role="status">{t('Se încarcă deconturile…', 'Loading reports…')}</p>}
    {rows !== null && totals !== null && <>
      <div className="stats dashboard-stats">
        <Stat title={t('Total deconturi', 'Total reports')} value={String(totals.count)} note={t('Toate stările', 'All statuses')} icon={<Receipt/>} tone="green"/>
        <Stat title={t('Valoare totală', 'Total amount')} value={money(totals.amount) + ' RON'} note={t('Valori estimate sau reconciliate', 'Estimated or reconciled amounts')} icon={<WalletCards/>} tone="blue"/>
        <Stat title={t('La manager / reaprobări', 'Manager review / reapproval')} value={String(totals.manager)} note={t('În așteptarea deciziei managerului', 'Awaiting manager decision')} icon={<Clock/>} tone="orange"/>
        <Stat title={t('În circuit Finance', 'In Finance workflow')} value={String(totals.finance)} note={t('Verificare și corecții Finance', 'Finance review and corrections')} icon={<Building2/>} tone="violet"/>
        <Stat title={t('Gata / exportate ERP', 'Ready / exported to ERP')} value={String(totals.erp)} note={t('Înainte de postare', 'Before posting')} icon={<FileText/>} tone="blue"/>
        <Stat title={t('Postate / închise', 'Posted / closed')} value={String(totals.completed)} note={t('Procesate contabil sau închise', 'Posted or closed')} icon={<CheckCheck/>} tone="green"/>
      </div>
      <section className="panel lm-data-view" aria-labelledby="finance-live-status-heading">
        <h2 id="finance-live-status-heading">{t('Status live pe toate stările', 'Live status across all states')}</h2>
        <div className="table-wrap lm-data-table">
          <table>
            <thead><tr><th>{t('Stare', 'Status')}</th><th>{t('Număr deconturi', 'Report count')}</th><th className="right">{t('Valoare RON', 'Amount RON')}</th></tr></thead>
            <tbody>{totals.states.map(s => <tr key={s.state} data-finance-status={s.state}>
              <td><span className={'badge ' + s.state.toLowerCase()}>{s.state === '__other__' ? t('Alte stări', 'Other statuses') : status(s.state)}</span></td>
              <td>{s.count}</td><td className="right amount">{money(s.amount)} RON</td>
            </tr>)}</tbody>
            <tfoot><tr><th>{t('Total', 'Total')}</th><td>{totals.count}</td><td className="right amount">{money(totals.amount)} RON</td></tr></tfoot>
          </table>
        </div>
      </section>
      <DashboardCharts reports={rows} t={t} lang={lang} onDrillDown={setChartFilter}/>
      <section className="panel lm-data-view dashboard-reports" aria-labelledby="finance-live-reports-heading">
        <h2 id="finance-live-reports-heading">{t('Toate deconturile organizației', 'All organization reports')}</h2>
        <ReportList rows={rows} t={t} state={status} open={open} lang={lang} chartFilter={chartFilter} onClearChartFilter={() => setChartFilter(null)}/>
      </section>
    </>}
  </>;
}
