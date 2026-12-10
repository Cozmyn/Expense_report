import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, ArrowUpRight, Receipt, ChevronLeft, ChevronRight, Clock, CheckCircle2, PencilLine, AlertCircle, Send, SlidersHorizontal, X, ChevronDown } from 'lucide-react';
import { money, stateText } from './ReportDisplay';
import { buildReportSearchIndex, filterReportRows, reportPage } from './reportView.mjs';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/select';
import { Card } from './components/ui/card';
import { KpiCard } from './components/dashboard/KpiCard';
import { Badge } from './components/ui/badge';
import { StatePanel } from './components/ui/StatePanel';
import { reportStatusAppearance } from './components/ui/report-status.mjs';
import { DataTable } from './components/ui/DataTable';
import { TableHeader, TableBody, TableRow, TableHead, TableCell } from './components/ui/table';
import { Tooltip, TooltipTrigger, TooltipContent } from './components/ui/tooltip';

type Any = Record<string, any>;

export function Stat({ title, value, note, icon, tone }: Any) {
  return <KpiCard title={title} value={value} note={note} icon={icon} tone={tone} />;
}

const knownStates = Object.keys(stateText);

export function ReportList({ rows, t, state, open, lang = 'ro', viewerId, reviewAction = false, simplified = false, friendly = simplified, personal = false, chartFilter = null, onClearChartFilter }: Any) {
  const defaultOrder = simplified ? 'newest' : 'default';
  const [q, Q] = useState(''),
    [filter, F] = useState(''),
    [order, Order] = useState<string>(defaultOrder),
    [pageIndex, PageIndex] = useState(0),
    [view, View] = useState('auto'),
    [density, Density] = useState<'comfort' | 'compact'>('comfort'),
    [pageSize, PageSize] = useState(simplified ? '10' : '50');
  const resultRef = useRef<HTMLParagraphElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const index = useMemo(() => buildReportSearchIndex(rows as Any[]), [rows]);
  const shown = useMemo(() => filterReportRows(index, { query: q, state: filter, order, chartFilter }, knownStates),
    [index, q, filter, order, chartFilter]);
  const { page: currentPage, pageCount, start, visible: visibleRows } = reportPage(shown, pageIndex, pageSize === 'all' ? null : Number(pageSize));
  // Persist the clamped index on a live shrink. A subsequent refresh must not
  // resurrect an out-of-range page. No focus/scroll changes on passive reads.
  useEffect(() => { if (pageIndex !== currentPage) PageIndex(currentPage); }, [pageIndex, currentPage]);
  // Explicit chart drill-down is the only external filter that moves focus.
  useEffect(() => {
    PageIndex(0);
    if (chartFilter) {
      resultRef.current?.focus({ preventScroll: true });
      resultRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }, [chartFilter]);
  const changePage = (next: number) => {
    PageIndex(Math.max(0, Math.min(next, pageCount - 1)));
    resultRef.current?.focus({ preventScroll: true });
    if (simplified) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    else resultRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  };
  const locale = lang === 'en' ? 'en-GB' : 'ro-RO';
  const chartLabel = chartFilter?.kind === 'month'
    ? new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(chartFilter.key + '-01T00:00:00Z'))
    : chartFilter?.key === '__other__' ? t('Alte stări', 'Other statuses') : chartFilter ? state(chartFilter.key) : '';
  const updated = (r: Any) => new Date(r.updated).toLocaleDateString(locale);
  const age = (r: Any) =>
    r.ageDays ?? Math.floor((Date.now() - new Date(r.created).getTime()) / 86400000);
  const title = (r: Any) => r.purpose || t('Decont fără titlu', 'Untitled report');
  const people = (r: Any) => [r.number, r.employeeName, r.managerName].filter(Boolean).join(' · ');
  const ageLabel = (r: Any) =>
    t(age(r) === 1 ? 'zi' : 'zile', age(r) === 1 ? 'day' : 'days');

  const roleNote = (r: Any) => viewerId ? (r.employeeId === viewerId ? t('Al meu','Mine') : r.canApprove ? t('Necesită decizia mea','Needs my decision') : '') : '';
  const reportTitle = (r: Any) => {
    const { icon, tone } = reportStatusAppearance(r.state);
    const Icon = { draft: PencilLine, clock: Clock, alert: AlertCircle, send: Send, check: CheckCircle2, receipt: Receipt }[icon];
    return friendly ? <span className="report-title-content">
      <span className="report-status-icon" data-tone={tone}><Icon size={20} aria-hidden="true" /></span>
      <span className="lm-cell-line" title={title(r)}>{title(r)}</span>
    </span> : title(r);
  };
  // Personal lists do not repeat the employee or manager on every row.
  const identity = (r: Any) => (
    <div className="report-list-identity">
      <span className="report-list-number">{r.number}</span>
      {!personal && r.employeeName && <span className="lm-cell-line" title={r.employeeName}>{r.employeeName}</span>}
      {!personal && r.managerName && <small className="lm-cell-line" title={r.managerName}>{t('Manager', 'Manager')}: {r.managerName}</small>}
    </div>
  );
  return (
    <div className="lm-smart-report-list" data-report-view={view}>
      <div className="list-toolbar">
        <div className="search">
          <Search size={18} />
          <Input
            ref={searchRef}
            aria-label={t('Caută deconturi', 'Search reports')}
            placeholder={personal ? t('Caută după număr sau scop…','Search by number or purpose…') : t('Caută după număr, scop sau persoană…', 'Search by number, purpose or person…')}
            value={q}
            onChange={(e) => { Q(e.target.value); PageIndex(0); }}
          />
        </div>
        <NativeSelect
          aria-label={t('Stare', 'Status')}
          value={filter}
          onChange={(e) => { F(e.target.value); PageIndex(0); }}
        >
          <option value="">{t('Toate stările', 'All statuses')}</option>
          {Object.keys(stateText).map((s) => (
            <option key={s} value={s}>
              {state(s)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label={t('Ordonează deconturile', 'Sort reports')}
          value={order} onChange={(event) => { Order(event.target.value); PageIndex(0); }}>
          <option value="default">{t('Ordine implicită', 'Default order')}</option>
          <option value="newest">{t('Actualizate recent', 'Recently updated')}</option>
          <option value="oldest">{t('Actualizate demult', 'Least recently updated')}</option>
          <option value="amount-high">{t('Sumă descrescător', 'Amount, high to low')}</option>
          <option value="amount-low">{t('Sumă crescător', 'Amount, low to high')}</option>
        </NativeSelect>
        {(q || filter || order !== defaultOrder || chartFilter) && (
          <Button variant="outline" type="button" className="secondary" onClick={() => {
            Q('');
            F('');
            Order(defaultOrder);
            PageIndex(0);
            onClearChartFilter?.();
            searchRef.current?.focus({ preventScroll: true });
          }}>
            {t('Resetează', 'Reset')}
          </Button>
        )}
      </div>
      <details className="lm-report-display-options">
        <summary><SlidersHorizontal size={18} aria-hidden="true" />{t('Opțiuni de afișare', 'Display options')}<ChevronDown className="lm-display-chevron" size={16} aria-hidden="true" /></summary>
        <div className="lm-report-display-grid">
          <label><span>{t('Mod de afișare', 'View mode')}</span><NativeSelect aria-label={t('Mod de afișare', 'View mode')} value={view} onChange={event => View(event.target.value)}>
            <option value="auto">{t('Automat', 'Automatic')}</option>
            <option value="table">{t('Tabel', 'Table')}</option>
            <option value="cards">{t('Carduri', 'Cards')}</option>
          </NativeSelect></label>
          <label><span>{t('Densitate tabel', 'Table density')}</span><NativeSelect aria-label={t('Densitate tabel', 'Table density')} value={density} onChange={event => Density(event.target.value === 'compact' ? 'compact' : 'comfort')}>
            <option value="comfort">{t('Confortabil', 'Comfortable')}</option>
            <option value="compact">{t('Compact', 'Compact')}</option>
          </NativeSelect></label>
          <label><span>{t('Deconturi pe pagină', 'Reports per page')}</span><NativeSelect aria-label={t('Deconturi pe pagină', 'Reports per page')} value={pageSize} onChange={event => { PageSize(event.target.value); PageIndex(0); }}>
            {['10','25','50','100'].map(size => <option key={size} value={size}>{size}</option>)}
            <option value="all">{t('Toate', 'All')}</option>
          </NativeSelect></label>
        </div>
      </details>
      {chartFilter && <div className="lm-chart-active-filter">
        <span><strong>{t('Filtru din grafic', 'Chart filter')}:</strong> {chartLabel}</span>
        <Button type="button" variant="outline" className="secondary" onClick={() => { onClearChartFilter?.(); PageIndex(0); resultRef.current?.focus({ preventScroll: true }); }}>
          <X size={16} aria-hidden="true" />{t('Șterge filtrul din grafic', 'Clear chart filter')}
        </Button>
      </div>}
      <p className="small muted report-list-result" role="status" ref={resultRef} tabIndex={-1}>
        {simplified || pageCount > 1
          ? (shown.length ? (start + 1) + '–' + (start + visibleRows.length) : '0') + ' ' + t('din','of') + ' ' + shown.length + ' ' + t('deconturi','reports') + (shown.length !== rows.length ? ' · ' + rows.length + ' ' + t('în total','in total') : '')
          : <>{shown.length} {t('din', 'of')} {rows.length} {t('deconturi afișate', 'reports shown')}</>}
      </p>
      {shown.length > 0 && <DataTable containerClassName="report-list-table" density={density} regionLabel={t('Tabel deconturi', 'Report table')}>
          <TableHeader>
            <TableRow>
              <TableHead>{simplified ? t('Decont', 'Report') : t('Decont / Scop', 'Report / Purpose')}</TableHead>
              <TableHead>{t('Stare', 'Status')}</TableHead>
              <TableHead aria-sort={order === 'newest' ? 'descending' : order === 'oldest' ? 'ascending' : undefined}>{t('Actualizat', 'Updated')}</TableHead>
              <TableHead className="right" aria-sort={order === 'amount-high' ? 'descending' : order === 'amount-low' ? 'ascending' : undefined}>{t('Total', 'Total')}</TableHead>
              <TableHead>{t('Acțiuni','Actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleRows.map((r: Any) => (
              <TableRow key={r.id}>
                <TableCell>
                  <button className="report-link" onClick={() => open(r.id)}>
                    {reportTitle(r)}
                    {!friendly && !simplified && <small>{people(r)} · {age(r)} {ageLabel(r)}</small>}
                  </button>
                  {(friendly || simplified) && identity(r)}
                </TableCell>
                <TableCell>
                  <Badge className={'badge ' + r.state.toLowerCase()}>{state(r.state)}</Badge>
                  {roleNote(r) && <small className="report-role-note">{roleNote(r)}</small>}
                </TableCell>
                <TableCell className="muted report-list-date">{updated(r)}
                  {(friendly || simplified) && !personal && <small>{t('Vechime','Age')}: {age(r)} {ageLabel(r)}</small>}
                </TableCell>
                <TableCell className="right amount">
                  {money(r.total)} <small>RON</small>
                </TableCell>
                <TableCell>
                  {simplified ? <Button type="button" variant="ghost" size="icon" className="icon" title={t('Deschide','Open')} onClick={()=>open(r.id)} aria-label={t('Deschide decontul cu numărul ', 'Open report number ') + r.number}><ArrowUpRight size={19} aria-hidden="true"/></Button> : reviewAction ? <Button type="button" variant="ghost" size="icon" className="icon" title={t('Verifică','Review')} onClick={()=>open(r.id)} aria-label={t('Verifică decontul ','Review report ')+r.number}><ArrowUpRight size={19}/></Button> : <Tooltip>
                    <TooltipTrigger asChild>
                      <Button variant="ghost" size="icon"
                        className="icon"
                        aria-label={t('Deschide decontul cu numărul ', 'Open report number ') + r.number}
                        onClick={() => open(r.id)}
                      >
                        <ArrowUpRight size={17} aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t('Deschide decontul cu numărul ', 'Open report number ') + r.number}</TooltipContent>
                  </Tooltip>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
      </DataTable>}
      {shown.length > 0 && <section className="report-cards" aria-label={t('Deconturi', 'Expense reports')}>
        {visibleRows.map((r: Any) => (
          <Card key={r.id} asChild className="tw:block tw:gap-0">
          <article className="report-card">
            <div className="report-card-heading">
              <button className="report-link report-card-title" onClick={() => open(r.id)}>
                {reportTitle(r)}
              </button>
              <Badge className={'badge ' + r.state.toLowerCase()}>{state(r.state)}</Badge>
            </div>
            {friendly || simplified ? identity(r) : <p className="report-card-meta">
              {people(r)} · {age(r)} {ageLabel(r)}
            </p>}
            {roleNote(r) && <small className="report-role-note">{roleNote(r)}</small>}
            <div className="report-card-facts">
              <div>
                <span>{t('Actualizat', 'Updated')}</span>
                <strong>{updated(r)}</strong>
                {(friendly || simplified) && !personal && <small>{t('Vechime','Age')}: {age(r)} {ageLabel(r)}</small>}
              </div>
              <div>
                <span>{t('Total', 'Total')}</span>
                <strong>{money(r.total)} RON</strong>
              </div>
            </div>
            {reviewAction && <Button type="button" variant="outline" className="secondary wide" onClick={()=>open(r.id)} aria-label={t('Verifică decontul ','Review report ')+r.number}>{t('Verifică','Review')} <ArrowUpRight size={16}/></Button>}
            {friendly && !reviewAction && <Button type="button" variant="outline" className="secondary report-card-open" onClick={()=>open(r.id)} aria-label={t('Deschide decontul cu numărul ', 'Open report number ') + r.number}>{['DRAFT','EMPLOYEE_CORRECTION','REJECTED'].includes(r.state) ? t('Continuă','Continue') : t('Deschide','Open')} <ArrowUpRight size={16} aria-hidden="true"/></Button>}
          </article>
          </Card>
        ))}
      </section>}
      {pageCount > 1 && <nav className="report-list-pagination" aria-label={t('Paginare deconturi','Report pagination')}>
        <Button type="button" variant="outline" className="secondary" disabled={currentPage === 0} onClick={() => changePage(currentPage - 1)}>
          <ChevronLeft size={17} aria-hidden="true"/> {t('Anterior','Previous')}
        </Button>
        <span>{t('Pagina','Page')} {currentPage + 1} {t('din','of')} {pageCount}</span>
        <Button type="button" variant="outline" className="secondary" disabled={currentPage >= pageCount - 1} onClick={() => changePage(currentPage + 1)}>
          {t('Următor','Next')} <ChevronRight size={17} aria-hidden="true"/>
        </Button>
      </nav>}
      {!shown.length && (
        <StatePanel
          icon={rows.length ? <Search size={26} /> : <Receipt size={26} />}
          tone={rows.length ? 'info' : 'neutral'}
          title={rows.length
            ? t('Niciun decont găsit.', 'No matching reports.')
            : t('Nu sunt deconturi de afișat.', 'No reports to display.')}
          description={rows.length
            ? t('Încearcă altă căutare sau alege „Toate stările”.', 'Try a different search or select “All statuses”.')
            : t('Deconturile disponibile vor apărea aici.', 'Available reports will appear here.')}
        />
      )}
    </div>
  );
}
