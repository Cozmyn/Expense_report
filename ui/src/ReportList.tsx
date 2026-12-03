import { useState } from 'react';
import { Search, ArrowUpRight, Receipt } from 'lucide-react';
import { money, stateText } from './ReportDisplay';
import { compare } from './decimal.mjs';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/select';
import { Card } from './components/ui/card';
import { KpiCard } from './components/dashboard/KpiCard';
import { Badge } from './components/ui/badge';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from './components/ui/table';
import { Tooltip, TooltipTrigger, TooltipContent } from './components/ui/tooltip';

type Any = Record<string, any>;

export function Stat({ title, value, note, icon, tone }: Any) {
  return <KpiCard title={title} value={value} note={note} icon={icon} tone={tone} />;
}

export function ReportList({ rows, t, state, open, lang = 'ro', viewerId, reviewAction = false }: Any) {
  const [q, Q] = useState(''),
    [filter, F] = useState(''),
    [order, Order] = useState('default');
  const shown = rows.filter(
    (r: Any) =>
      (r.number + ' ' + r.purpose + ' ' + (r.employeeName || '') + ' ' + (r.managerName || ''))
        .toLowerCase()
        .includes(q.toLowerCase()) &&
      (!filter || r.state === filter),
  ).sort((a: Any, b: Any) => {
    if (order === 'newest') return new Date(b.updated).getTime() - new Date(a.updated).getTime();
    if (order === 'oldest') return new Date(a.updated).getTime() - new Date(b.updated).getTime();
    if (order === 'amount-high') return compare(b.total ?? '0', a.total ?? '0');
    if (order === 'amount-low') return compare(a.total ?? '0', b.total ?? '0');
    return 0; // preserve ordering supplied by the caller
  });
  const locale = lang === 'en' ? 'en-GB' : 'ro-RO';
  const updated = (r: Any) => new Date(r.updated).toLocaleDateString(locale);
  const age = (r: Any) =>
    r.ageDays ?? Math.floor((Date.now() - new Date(r.created).getTime()) / 86400000);
  const title = (r: Any) => r.purpose || t('Decont fără titlu', 'Untitled report');
  const people = (r: Any) => [r.number, r.employeeName, r.managerName].filter(Boolean).join(' · ');
  const ageLabel = (r: Any) =>
    t(age(r) === 1 ? 'zi' : 'zile', age(r) === 1 ? 'day' : 'days');

  const roleNote = (r: Any) => viewerId ? (r.employeeId === viewerId ? t('Al meu','Mine') : r.canApprove ? t('Necesită decizia mea','Needs my decision') : '') : '';
  return (
    <>
      <div className="list-toolbar">
        <div className="search">
          <Search size={18} />
          <Input
            aria-label={t('Caută deconturi', 'Search reports')}
            placeholder={t('Caută după număr, scop sau persoană…', 'Search by number, purpose or person…')}
            value={q}
            onChange={(e) => Q(e.target.value)}
          />
        </div>
        <NativeSelect
          aria-label={t('Stare', 'Status')}
          value={filter}
          onChange={(e) => F(e.target.value)}
        >
          <option value="">{t('Toate stările', 'All statuses')}</option>
          {Object.keys(stateText).map((s) => (
            <option key={s} value={s}>
              {state(s)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label={t('Ordonează deconturile', 'Sort reports')}
          value={order} onChange={(event) => Order(event.target.value)}>
          <option value="default">{t('Ordine implicită', 'Default order')}</option>
          <option value="newest">{t('Actualizate recent', 'Recently updated')}</option>
          <option value="oldest">{t('Actualizate demult', 'Least recently updated')}</option>
          <option value="amount-high">{t('Sumă descrescător', 'Amount, high to low')}</option>
          <option value="amount-low">{t('Sumă crescător', 'Amount, low to high')}</option>
        </NativeSelect>
        {(q || filter || order !== 'default') && (
          <Button variant="outline" type="button" className="secondary" onClick={() => {
            Q('');
            F('');
            Order('default');
          }}>
            {t('Resetează', 'Reset')}
          </Button>
        )}
      </div>
      <p className="small muted report-list-result" role="status">
        {shown.length} {t('din', 'of')} {rows.length} {t('deconturi afișate', 'reports shown')}
      </p>
      <Table containerClassName="table-wrap report-list-table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('Decont / Scop', 'Report / Purpose')}</TableHead>
              <TableHead>{t('Stare', 'Status')}</TableHead>
              <TableHead>{t('Actualizat', 'Updated')}</TableHead>
              <TableHead className="right">{t('Total', 'Total')}</TableHead>
              <TableHead aria-label={t('Acțiuni', 'Actions')} />
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((r: Any) => (
              <TableRow key={r.id}>
                <TableCell>
                  <button className="report-link" onClick={() => open(r.id)}>
                    {title(r)}
                    <small>
                      {people(r)} · {age(r)} {ageLabel(r)}
                    </small>
                  </button>
                </TableCell>
                <TableCell>
                  <Badge className={'badge ' + r.state.toLowerCase()}>{state(r.state)}</Badge>
                  {roleNote(r) && <small className="report-role-note">{roleNote(r)}</small>}
                </TableCell>
                <TableCell className="muted">{updated(r)}</TableCell>
                <TableCell className="right amount">
                  {money(r.total)} <small>RON</small>
                </TableCell>
                <TableCell>
                  {reviewAction ? <Button type="button" variant="outline" className="secondary" onClick={()=>open(r.id)} aria-label={t('Verifică decontul ','Review report ')+r.number}>{t('Verifică','Review')} <ArrowUpRight size={16}/></Button> : <Tooltip>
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
      </Table>
      <section className="report-cards" aria-label={t('Deconturi', 'Expense reports')}>
        {shown.map((r: Any) => (
          <Card key={r.id} asChild className="tw:block tw:gap-0">
          <article className="report-card">
            <div className="report-card-heading">
              <button className="report-link report-card-title" onClick={() => open(r.id)}>
                {title(r)}
              </button>
              <Badge className={'badge ' + r.state.toLowerCase()}>{state(r.state)}</Badge>
            </div>
            <p className="report-card-meta">
              {people(r)} · {age(r)} {ageLabel(r)}
            </p>
            {roleNote(r) && <small className="report-role-note">{roleNote(r)}</small>}
            <div className="report-card-facts">
              <div>
                <span>{t('Actualizat', 'Updated')}</span>
                <strong>{updated(r)}</strong>
              </div>
              <div>
                <span>{t('Total', 'Total')}</span>
                <strong>{money(r.total)} RON</strong>
              </div>
            </div>
            {reviewAction && <Button type="button" variant="outline" className="secondary wide" onClick={()=>open(r.id)} aria-label={t('Verifică decontul ','Review report ')+r.number}>{t('Verifică','Review')} <ArrowUpRight size={16}/></Button>}
          </article>
          </Card>
        ))}
      </section>
      {!shown.length && (
        <div className="empty">
          <Receipt size={32} />
          <h3>
            {rows.length
              ? t('Niciun decont găsit.', 'No matching reports.')
              : t('Nu sunt deconturi de afișat.', 'No reports to display.')}
          </h3>
          <p>
            {rows.length
              ? t(
                  'Încearcă altă căutare sau alege „Toate stările”.',
                  'Try a different search or select “All statuses”.',
                )
              : t(
                  'Deconturile disponibile vor apărea aici.',
                  'Available reports will appear here.',
                )}
          </p>
        </div>
      )}
    </>
  );
}
