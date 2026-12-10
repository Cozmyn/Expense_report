import { useEffect, useState } from 'react';
import { api } from './api';
import { Field, validateFields } from './Fields';
import { ImportProgress } from './ImportProgress';
import { financeCsvCell } from './financeWorklist.mjs';
import { displayDate, displayDateTime, importErrorMessage } from './i18n.mjs';

type Any = Record<string, any>;
type Translate = (ro: string, en: string) => string;
const pageSize = 50;
const statusLabel = (status: string, t: Translate) =>
  status === 'new' ? t('Nou', 'New') : t('Nemodificat', 'Unchanged');
const businessDate = (date: string | null, t: Translate) =>
  date ? displayDate(date, t) : t('Fără termen', 'No end date');

function Pages({ page, count, set, t }: { page: number; count: number; set: (n: number) => void; t: Translate }) {
  if (count <= pageSize) return null;
  const last = Math.ceil(count / pageSize) - 1;
  return <div className="actions">
    <button type="button" className="secondary" disabled={page === 0} onClick={() => set(page - 1)}>{t('Anterior', 'Previous')}</button>
    <span>{page * pageSize + 1}–{Math.min(count, (page + 1) * pageSize)} / {count}</span>
    <button type="button" className="secondary" disabled={page >= last} onClick={() => set(page + 1)}>{t('Următor', 'Next')}</button>
  </div>;
}

function RecordTable({ rows, t, kindName, history = false }: { rows: Any[]; t: Translate; kindName: (k: string) => string; history?: boolean }) {
  const [page, Page] = useState(0);
  return <>
    <div className="table-wrap">
      <table>
        <thead><tr>
          {history ? <th>{t('Nomenclator', 'Master type')}</th> : <th>{t('Rând', 'Row')}</th>}
          <th>{t('Cod înregistrare', 'Record code')}</th>
          <th>{t('Denumire', 'Name')}</th>
          <th>{t('Valabil din', 'Effective from')}</th>
          <th>{t('Valabil până la', 'Effective to')}</th>
          <th>{t('Activ', 'Active')}</th>
          <th>{t('Rezultat', 'Result')}</th>
        </tr></thead>
        <tbody>{rows.slice(page * pageSize, (page + 1) * pageSize).map((r, index) =>
          <tr key={r.row ?? page * pageSize + index}>
            <td>{history ? kindName(r.kind) : r.row}</td><td>{r.code}</td>
            <td>{t(r.nameRo, r.nameEn)}</td><td>{businessDate(r.from, t)}</td>
            <td>{businessDate(r.to, t)}</td><td>{r.active ? t('Da', 'Yes') : t('Nu', 'No')}</td>
            <td><strong>{statusLabel(r.status, t)}</strong></td>
          </tr>)}</tbody>
      </table>
    </div>
    {!rows.length && <p className="muted">{t('Nu există rânduri pentru acest filtru.', 'No records match this filter.')}</p>}
    <Pages page={page} count={rows.length} set={Page} t={t} />
  </>;
}

function ErrorTable({ errors, t }: { errors: Any[]; t: Translate }) {
  const [page, Page] = useState(0);
  const download = () => {
    // Treat record identifiers as text, never as spreadsheet formulae.
    const cell = (value:unknown)=>financeCsvCell(value);
    const rows = [[t('Rând', 'Row'), t('Înregistrare', 'Record'), t('Ce trebuie corectat', 'What to correct')],
      ...errors.map(e => [e.row, e.recordCode, importErrorMessage(e, t)])];
    const url = URL.createObjectURL(new Blob(['\uFEFF' + rows.map(row => row.map(cell).join(';')).join('\r\n')], {type:'text/csv;charset=utf-8'}));
    const a = document.createElement('a');
    a.href = url; a.download = 'import-errors.csv'; document.body.append(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <section aria-label={t('Erori de import', 'Import errors')}>
    <div className="section-heading">
      <h3>{t('Ce trebuie corectat', 'What to correct')}</h3>
      <button className="secondary" type="button" onClick={download}>{t('Descarcă lista erorilor', 'Download error list')}</button>
    </div>
    <p className="issue blocking" role="alert">{t('Corectează rândurile de mai jos în fișier și încarcă-l din nou. Nu s-au modificat date.', 'Correct the rows below in the file and upload it again. No data has been changed.')}</p>
    <div className="table-wrap"><table>
      <thead><tr><th>{t('Rând', 'Row')}</th><th>{t('Înregistrare', 'Record')}</th><th>{t('Explicație și soluție', 'Explanation and solution')}</th></tr></thead>
      <tbody>{errors.slice(page * pageSize, (page + 1) * pageSize).map((e) =>
        <tr key={e.row}><td>{e.row}</td><td>{e.recordCode || '—'}</td><td>{importErrorMessage(e, t)}</td></tr>)}</tbody>
    </table></div>
    <Pages page={page} count={errors.length} set={Page} t={t} />
  </section>;
}

export function ConfigurationImport({ kind, kinds, onKindChange, t, run, refresh, onBusyChange }: Any) {
  const [preview, P] = useState<Any | null>(null);
  const [fileName, FileName] = useState('');
  const [reason, R] = useState('');
  const [receipt, Receipt] = useState<Any | null>(null);
  const [busy, BusyState] = useState(false);
  const Busy=(value:boolean)=>{BusyState(value);onBusyChange?.(value);};
  const [phase, Phase] = useState<'idle'|'checking'|'confirming'|'error'>('idle');
  const [filter, Filter] = useState('all');
  const [history, History] = useState<Any[]>([]);
  const [next, Next] = useState<number|null>(null);
  const [historyBusy, HistoryBusy] = useState(false);
  const [historyError, HistoryError] = useState(false);
  const [detail, Detail] = useState<Any|null>(null);
  const kindName = (k: string) => kinds[k] ? t(...kinds[k]) : t('Nomenclator nespecificat', 'Unspecified master type');
  const template = '/api/configuration/import/template/' + encodeURIComponent(kind);
  const loadHistory = async (before?: number) => {
    HistoryBusy(true); HistoryError(false);
    try {
      const result = await api('/configuration/import/history' + (before ? '?before=' + before : ''));
      History(old => before ? [...old, ...result.rows] : result.rows);
      Next(result.next ?? null);
    } catch { HistoryError(true); }
    finally { HistoryBusy(false); }
  };
  useEffect(() => { void loadHistory(); }, []);
  const showDetail = (id: number) => {
    Detail(null);
    run(async () => {
      const result = await api('/configuration/import/history/' + id);
      Detail({ id, records: result.records });
    });
  };
  return <section className="panel" data-ui-workflow="master-import" aria-label={t('Import nomenclator CSV / XLSX', 'Import master data CSV / XLSX')}>
    <h2>{t('Import nomenclator CSV / XLSX', 'Import master data CSV / XLSX')}</h2>
    <ImportProgress t={t} step={receipt?3:preview&&preview.errors.length===0?2:fileName?1:0}/>
    <Field name={t('Nomenclator de import', 'Master type to import')}>
      <select value={kind} disabled={busy} onChange={e => onKindChange(e.target.value)}>
        {Object.keys(kinds).map(k => <option key={k} value={k}>{kindName(k)}</option>)}
      </select>
    </Field>
    <div className="import-template-actions actions">
      <a href={template + '/xlsx'} className="secondary">{t('Descarcă șablon Excel', 'Download Excel template')}</a>
      <a href={template} className="text-button">{t('Exemplu CSV pentru nomenclatorul ales', 'CSV example for selected master')}</a>
    </div>
    <p className="small muted">{t('Șablonul Excel are coloane separate. Păstrează anteturile; completează codul, cele două denumiri și data de început. Data de sfârșit poate rămâne goală. Folosește AAAA-LL-ZZ, Da/Nu și păstrează zerourile de la începutul codurilor.', 'The Excel template has separate columns. Keep the headers; enter the code, both names and the start date. The end date may be blank. Use YYYY-MM-DD, Yes/No, and retain leading zeros in codes.')}</p>
    <p className="small muted">{t('Un fișier nou nu înlocuiește lista existentă. Rândurile identice sunt omise; diferențele și perioadele suprapuse trebuie rezolvate înainte de import. Nu introduce parole sau numere complete de card.', 'A new file does not replace the existing list. Identical records are skipped; differences and overlapping periods must be resolved before import. Never enter passwords or full card numbers.')}</p>
    <Field name={t('Fișier import', 'Import file')} note={t('CSV sau XLSX, maximum 5 MB și 10.000 de rânduri, o singură foaie, fără formule.', 'CSV or XLSX, up to 5 MB and 10,000 rows, one worksheet, no formulas.')}>
      <input type="file" accept=".csv,.xlsx" disabled={busy} onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        P(null); Receipt(null); R(''); Filter('all'); FileName(file.name); Busy(true); Phase('checking');
        run(async () => {
          try {
            const body = new FormData(); body.append('file', file); body.append('kind', kind);
            P(await api('/configuration/import/preview', 'POST', body)); Phase('idle');
          } catch (error) { Phase('error'); throw error; }
          finally { Busy(false); }
        });
      }} />
    </Field>
    {fileName && <p className="small">{t('Fișier selectat', 'Selected file')}: <strong>{fileName}</strong></p>}
    {phase === 'checking' && <p role="status">{t('Se verifică fișierul. Datele existente nu sunt modificate.', 'Checking the file. Existing data is not changed.')}</p>}
    {phase === 'confirming' && <p role="status">{t('Se confirmă importul…', 'Confirming import…')}</p>}
    {phase === 'error' && <p className="issue blocking" role="alert">{t('Verificarea fișierului nu a reușit. Consultă mesajul afișat și selectează din nou fișierul corectat.', 'File validation did not complete. Review the displayed message and select the corrected file again.')}</p>}
    {preview && <>
      <h3>{t('Rezultatul verificării', 'Validation results')}</h3>
      <div className="form-grid" role="status">
        <p><strong>{preview.count + preview.errors.length}</strong> {t('rânduri analizate', 'rows checked')}</p>
        <p className="import-count" data-tone="success"><strong>{preview.created}</strong> {t('noi', 'new')}</p>
        <p className="import-count" data-tone="neutral"><strong>{preview.unchanged}</strong> {t('nemodificate', 'unchanged')}</p>
        <p className="import-count" data-tone={preview.errors.length?'danger':'neutral'}><strong>{preview.errors.length}</strong> {t('cu erori', 'with errors')}</p>
      </div>
      {preview.errors.length > 0 && <ErrorTable errors={preview.errors} t={t} />}
      <Field name={t('Afișează rândurile', 'Show rows')}>
        <select value={filter} onChange={e => Filter(e.target.value)}>
          <option value="all">{t('Toate rândurile valide', 'All valid records')}</option>
          <option value="new">{t('Doar rândurile noi', 'New records only')}</option>
          <option value="unchanged">{t('Doar cele nemodificate', 'Unchanged records only')}</option>
        </select>
      </Field>
      <RecordTable key={filter} rows={preview.lines.filter((r: Any) => filter === 'all' || r.status === filter)} t={t} kindName={kindName} />
      {preview.errors.length === 0 && preview.created === 0
        ? <p role="status" className="small muted">{t('Toate datele sunt deja înregistrate. Poți confirma verificarea pentru istoric; nu se va rescrie nicio înregistrare.', 'All data is already recorded. You may confirm the check for history; no record will be rewritten.')}</p>
        : null}
      <Field validationKey="reason" name={t('Motiv import', 'Import reason')}>
        <input minLength={3} value={reason} disabled={busy} placeholder={t('Ex.: adăugare centre noi', 'E.g. add new cost centres')} onChange={e => R(e.target.value)} />
      </Field>
      <button type="button" className="primary" disabled={busy || preview.errors.length > 0 || !preview.count}
        onClick={e => {
          if(!validateFields(e.currentTarget.closest('section'),[{key:'reason',message:reason.trim().length<3?t('Motiv import: introdu minimum 3 caractere.','Import reason: enter at least 3 characters.'):''}]))return;
          Busy(true); Phase('confirming');
          run(async () => {
            try {
              const result = await api('/configuration/import/confirm', 'POST', { rows: preview.rows, reason, fileName });
              Receipt({...result, fileName}); P(null); R(''); Phase('idle');
              await loadHistory(); await refresh();
            } catch (error) { Phase('idle'); throw error; }
            finally { Busy(false); }
          });
        }}>{t('Confirmă importul integral', 'Confirm complete import')}</button>
    </>}
    {receipt && <section role="status" data-testid="master-import-result">
      <h3>{t('Import finalizat', 'Import completed')}</h3>
      <p>{receipt.fileName} · <strong>{receipt.created}</strong> {t('adăugate', 'added')} · <strong>{receipt.unchanged}</strong> {t('nemodificate', 'unchanged')}</p>
      <p>{t('Înregistrarea importului este disponibilă în istoricul de mai jos.', 'The import record is available in the history below.')}</p>
    </section>}
    <section aria-label={t('Istoric importuri', 'Import history')}>
      <div className="section-heading">
        <h3>{t('Istoric importuri', 'Import history')}</h3>
        <button className="secondary" type="button" disabled={historyBusy || busy} onClick={() => { Detail(null); void loadHistory(); }}>{t('Actualizează istoricul', 'Refresh history')}</button>
      </div>
      {historyError && <p role="alert" className="issue warning">{t('Istoricul nu a putut fi încărcat. Actualizează pentru a reîncerca.', 'The history could not be loaded. Refresh to retry.')}</p>}
      {historyBusy && <p role="status">{t('Se încarcă istoricul…', 'Loading history…')}</p>}
      {!historyBusy && !historyError && !history.length && <p className="muted">{t('Nu există importuri confirmate.', 'No confirmed imports yet.')}</p>}
      {!!history.length && <div className="table-wrap"><table>
        <thead><tr>
          <th>{t('Data și ora', 'Date & time')}</th><th>{t('Utilizator', 'User')}</th>
          <th>{t('Nomenclator / fișier', 'Master type / file')}</th><th>{t('Rezultat', 'Result')}</th>
          <th>{t('Motiv', 'Reason')}</th><th>{t('Detalii', 'Details')}</th>
        </tr></thead>
        <tbody>{history.map(row => <tr key={row.id}>
          <td>{displayDateTime(row.at, t)}</td><td>{row.actor || t('Cont indisponibil', 'Account unavailable')}</td>
          <td>{row.kinds?.map(kindName).join(', ') || t('Import anterior', 'Earlier import')}<small>{row.fileName || '—'}</small></td>
          <td>{t('Finalizat', 'Completed')} · {row.created} {t('adăugate', 'added')} · {row.unchanged} {t('nemodificate', 'unchanged')}</td>
          <td>{row.reason || '—'}</td>
          <td>{row.hasDetails ? <button className="secondary" type="button" disabled={busy}
            onClick={() => detail?.id === row.id ? Detail(null) : showDetail(row.id)}>
            {detail?.id === row.id ? t('Ascunde rândurile', 'Hide records') : t('Vezi rândurile', 'View records')}
          </button> : t('Doar rezumat', 'Summary only')}</td>
        </tr>)}</tbody>
      </table></div>}
      {next && <button className="secondary" type="button" disabled={historyBusy || busy} onClick={() => void loadHistory(next)}>{t('Încarcă importurile mai vechi', 'Load older imports')}</button>}
      {detail && <section aria-label={t('Rândurile importului selectat', 'Records from selected import')}>
        <h4>{t('Rândurile importului selectat', 'Records from selected import')}</h4>
        <RecordTable key={detail.id} rows={detail.records} t={t} kindName={kindName} history />
      </section>}
    </section>
  </section>;
}
