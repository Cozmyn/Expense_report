import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from './api';
import { ocrFieldLabel } from './OcrLabels';
import { Field } from './Fields';

export function receiptOcrFields(domestic: boolean, classificationReady: boolean, withCompanyCui: boolean, standardVat: boolean): string[] {
  if (domestic && !classificationReady) return ['hasCompanyCui'];
  return [
    ...(domestic ? ['hasCompanyCui'] : []),
    'amount', 'date',
    ...(withCompanyCui ? ['cui', 'supplier', 'invoice'] : []),
    'currency',
    ...(withCompanyCui && standardVat ? ['taxVat:11', 'taxVat:21'] : []),
  ];
}
type Line = { page: number; number: number; text: string; values: Record<string, string[]> };
type Source = { version: number; attemptId: string | null; lines: Line[] };
type SavedField = { value?: string | number | null; source?: string };
type Props = {
  endpoint: string;
  t: (ro: string, en: string) => string;
  field: string;
  setField: (key: string) => void;
  fields: string[];
  companyCui?: string;
  companyConfirmation?: ReactNode;
  currencyOptions: string[];
  onManualCurrency: (value: string) => void;
  currentValues: Record<string, unknown>;
  sourceFields: Record<string, SavedField>;
  finance?: boolean;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onLineChosen?: (page: number) => void;
  onOpenOriginal?: () => void;
  onApplied: (field: string, value: string) => Promise<void>;
};
const display = (value: unknown) => value == null ? '' : String(value).trim();
const same = (left: unknown, right: unknown) => display(left) !== '' && display(left) === display(right);

export default function OcrTextPicker({
  endpoint, t, field, setField, fields, companyCui, companyConfirmation, currencyOptions, onManualCurrency,
  currentValues, sourceFields, finance, disabled,
  onBusyChange, onApplied, onLineChosen, onOpenOriginal,
}: Props) {
  const [source, Source] = useState<Source | null>(null);
  const [error, ErrorText] = useState('');
  const [busy, Busy] = useState(false);
  const [chosen, Chosen] = useState<Line | null>(null);
  const [editingValue, EditingValue] = useState(false);
  const [correctedValue, CorrectedValue] = useState('');
  const clearLine = () => { Chosen(null); EditingValue(false); CorrectedValue(''); };
  const [reason, Reason] = useState('');
  const [revision, Revision] = useState(0);
  const [search, Search] = useState('');
  const [matchesOnly, MatchesOnly] = useState(false);
  const [mapped, Mapped] = useState<Record<string, string>>({});
  const [feedback, Feedback] = useState('');
  const pending = useRef(false);
  const linesRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLDivElement>(null);
  const sourceHeadingRef = useRef<HTMLHeadingElement>(null);
  const key = fields.includes(field) ? field : fields[0];
  const locked = busy || !!disabled;
  const reasonReady = !finance || reason.trim().length >= 3;
  const label = (id: string) => id === 'amount' ? t('Total bon', 'Receipt total')
    : id === 'hasCompanyCui' ? t('CUI companie pe bon?', 'Company VAT ID printed?') : ocrFieldLabel(id, t);
  const classificationField = key === 'hasCompanyCui';

  useEffect(() => {
    let active = true;
    Source(null); clearLine(); ErrorText('');
    api(endpoint + '/text-lines').then(data => { if (active) Source(data); })
      .catch(e => { if (active) ErrorText(e.message); });
    return () => { active = false; };
  }, [endpoint, revision]);
  useEffect(() => {
    clearLine(); Search(''); MatchesOnly(false); Feedback('');
    if (linesRef.current) linesRef.current.scrollTop = 0;
  }, [key]);
  useEffect(() => { Mapped({}); Reason(''); }, [endpoint]);

  const isMapped = (id: string) => same(currentValues[id], mapped[id]) ||
    (['HumanTextSelected', 'HumanTextCorrected'].includes(sourceFields[id]?.source || '') && same(currentValues[id], sourceFields[id].value));
  // Preserve the server's value indexes even when excluding our own company's
  // CUI from the supplier choices. Never classify based on a generic CUI.
  const choices = (line: Line) => (line.values[key] || []).map((value, index) => ({ value, index }))
    .filter(option => {
      const digits = option.value.replace(/\D/g, '');
      if (classificationField) return !!companyCui && digits === companyCui;
      return key !== 'cui' || !companyCui || digits !== companyCui;
    });
  const visible = (source?.lines || []).filter(line =>
    (!matchesOnly || choices(line).length > 0) &&
    line.text.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const count = source?.lines.filter(line => choices(line).length > 0).length || 0;
  const changeField = (id: string) => {
    if (locked || pending.current) return;
    // Selecting even the currently active target starts a fresh selection.
    // Association is a status, never a lock or a one-use counter.
    clearLine(); Search(''); MatchesOnly(false); Feedback(''); ErrorText('');
    setField(id);
    if (linesRef.current) linesRef.current.scrollTop = 0;
    // On a phone the two columns stack. Take the user straight to the
    // OCR text instead of making them scroll past the other eight fields.
    if (window.matchMedia('(max-width:760px)').matches) {
      sourceHeadingRef.current?.scrollIntoView({block: 'start'});
      sourceHeadingRef.current?.focus({preventScroll: true});
    }
  };
  const openCorrection = (line: Line, suggested?: string) => {
    EditingValue(true);
    CorrectedValue(suggested ?? line.text);
  };
  const apply = async (line: Line, index: number, correction?: string) => {
    const value = correction === undefined ? line.values[key]?.[index] : correction.trim();
    if (!source || value == null || !value || locked || pending.current || !reasonReady ||
        (correction === undefined && !choices(line).some(option => option.index === index))) return;
    pending.current = true;
    Busy(true); onBusyChange?.(true); ErrorText(''); Feedback('');
    try {
      const result = await api(endpoint + '/select-text', 'POST', {
        version: source.version, attemptId: source.attemptId, field: key,
        page: line.page, line: line.number, valueIndex: index,
        ...(correction === undefined ? {} : { correctedValue: correction }),
        reason: finance ? reason : 'Employee selected OCR text',
      });
      Source(old => old ? { ...old, version: result.version } : old);
      Mapped(old => ({ ...old, [key]: result.value }));
      await onApplied(key, result.value);
      EditingValue(false); CorrectedValue('');
      Feedback(label(key) + ': ' + (classificationField ? t('Da', 'Yes') : result.value) + ' ✓');
    } catch (e) {
      ErrorText((e as Error).message);
    } finally {
      pending.current = false;
      Busy(false); onBusyChange?.(false);
    }
  };
  const chooseLine = (line: Line) => {
    const available = choices(line);
    if (locked || pending.current) return;
    Chosen(line); EditingValue(false); CorrectedValue(''); ErrorText(''); Feedback('');
    onLineChosen?.(line.page);
    // All source rows are selectable; a failed automatic parse is not a lock.
    // Preserve the one-click shortcut for unique, compatible values.
    if (available.length === 0 && !classificationField) openCorrection(line);
    else if (available.length === 1 && reasonReady) void apply(line, available[0].index);
  };
  const next = fields[(fields.indexOf(key) + 1) % fields.length];
  return <section className="ocr-text-picker ocr-field-first" aria-label={t('Completare din text OCR', 'Fill from OCR text')} aria-busy={busy}>
    <div className="section-heading">
      <h3>{t('Completează bonul din OCR', 'Fill receipt from OCR')}</h3>
      {onOpenOriginal && <button type="button" className="text-button" onClick={onOpenOriginal}>{t('Vezi bonul original', 'View original receipt')}</button>}
    </div>
    <div className="ocr-mapping-grid">
      <div className="ocr-targets" ref={targetRef} role="group" aria-label={t('Câmpurile bonului', 'Receipt fields')}>
        <h4>{t('1. Alege câmpul', '1. Choose field')}</h4>
        <div className="ocr-target-list">
          {fields.map(id => {
            const value = id === 'hasCompanyCui'
              ? currentValues[id] === true ? t('Da', 'Yes') : currentValues[id] === false ? t('Nu', 'No') : ''
              : display(currentValues[id]);
            const mapped = isMapped(id);
            return <button key={id} type="button" className="ocr-target-button" data-ocr-target={id}
              aria-pressed={key === id} disabled={locked} onClick={() => changeField(id)}
              aria-label={label(id) + (value ? ': ' + value : ': ' + t('Necompletat', 'Empty'))}>
              <span className="ocr-target-label">{label(id)}</span>
              <span className={'ocr-target-value' + (!value ? ' empty-value' : '')}>{value || '—'}</span>
              <span className={'ocr-target-state' + (mapped ? ' mapped' : '')}>
                {mapped ? t('Asociat · modificabil', 'Mapped · editable') : value ? t('De verificat', 'Review') : t('Lipsă', 'Empty')}
              </span>
            </button>;
          })}
        </div>
        {fields.includes('hasCompanyCui') && companyConfirmation && <div className="ocr-manual-controls">
          {companyConfirmation}
        </div>}
        {fields.includes('currency') && <div className="ocr-manual-controls">
          <Field name={t('Monedă — completare manuală', 'Currency — manual entry')}>
            <select value={display(currentValues.currency)} disabled={locked} onChange={e => {
              clearLine(); Feedback(''); ErrorText('');
              Mapped(old => { const updated = {...old}; delete updated.currency; return updated; });
              onManualCurrency(e.target.value);
            }}>
              <option value="">{t('Alege moneda', 'Choose currency')}</option>
              {currencyOptions.map(code => <option key={code} value={code}>{code}</option>)}
            </select>
          </Field>
        </div>}
      </div>
      <div className="ocr-source-pane">
        <div className="ocr-source-heading">
          <h4 ref={sourceHeadingRef} tabIndex={-1}>{t('2. Alege din text', '2. Choose from text')}</h4>
          <strong aria-live="polite">{label(key)}</strong>
          <button type="button" className="text-button ocr-change-target" disabled={locked} onClick={() => {
            targetRef.current?.scrollIntoView({block: 'start'});
            targetRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({preventScroll: true});
          }}>{t('Schimbă câmpul', 'Change field')}</button>
        </div>
        {finance && <Field name={t('Motiv corecție Finance', 'Finance correction reason')}><input disabled={locked} value={reason} onChange={e => Reason(e.target.value)} /></Field>}
        <div className="ocr-source-controls">
          <input type="search" aria-label={t('Caută în text', 'Search text')} placeholder={t('Caută în text…', 'Search text…')} value={search} disabled={locked}
            onChange={e => { Search(e.target.value); clearLine(); }} />
          <button type="button" className="secondary" disabled={locked || !source} aria-pressed={matchesOnly}
            onClick={() => { MatchesOnly(v => !v); clearLine(); }}>
            {matchesOnly ? t('Toate rândurile', 'All lines') : t('Doar potriviri', 'Matches only')} ({count})
          </button>
        </div>
        <p className="small muted ocr-reselection-note">{classificationField
          ? companyCui
            ? t('Selectează rândul cu CUI-ul companiei: ', 'Select the line containing the company VAT ID: ') + companyCui + '. ' + t('Dacă lipsește, alege Nu.', 'If absent, choose No.')
            : t('CUI-ul companiei nu este configurat. Confirmă manual pe bon.', 'Company VAT ID is not configured. Confirm manually on the receipt.')
          : t('Poți reasocia orice câmp. Alege orice rând și corectează valoarea dacă este nevoie.', 'You can remap any field. Choose any row and correct the value if needed.')}</p>
        {error && <div role="alert" className="ocr-mapping-error">{error}{' '}
          <button type="button" className="text-button" disabled={locked} onClick={() => Revision(n => n + 1)}>{t('Reîncarcă textul', 'Reload text')}</button>
        </div>}
        {!source && !error && <p role="status">{t('Se încarcă textul…', 'Loading text…')}</p>}
        {source && !source.lines.length && <p className="muted">{t('Nu există text OCR pentru acest bon. Completează manual în formular.', 'No OCR text for this receipt. Enter values manually in the form.')}</p>}
        {source && source.lines.length > 0 && !visible.length && <p className="muted">{t('Niciun rând găsit.', 'No matching lines.')}</p>}
        <div className="ocr-text-lines" ref={linesRef} aria-label={t('Rânduri OCR', 'OCR lines')}>
          {visible.map(line => {
            const values = choices(line);
            const active = chosen?.page === line.page && chosen?.number === line.number;
            return <div key={line.page + ':' + line.number}>
              <button type="button" className={'ocr-text-line' + (!values.length ? ' ocr-line-needs-value' : '')} disabled={locked}
                aria-pressed={active} onClick={() => chooseLine(line)}>
                <span className="ocr-line-number">{line.page}:{line.number}</span>
                <span className="ocr-line-content">{line.text}</span>
                {values.length === 0 && <span className="ocr-line-choice-count">{classificationField ? t('Fără potrivire', 'No match') : t('Manual', 'Manual')}</span>}
                {values.length > 1 && <span className="ocr-line-choice-count">{values.length} {t('valori', 'values')}</span>}
                {values.length === 1 && values[0].value.length <= 14 && values[0].value !== line.text && (
                  <span className="ocr-line-value-preview" aria-hidden="true">→ {values[0].value}</span>
                )}
              </button>
              {active && <div className="ocr-value-options" role="group" aria-label={t('Valori disponibile', 'Available values')}>
                {values.length > 0 && (values.length > 1 || !reasonReady || !!finance) && <>
                  <span>{t('Alege valoarea exactă', 'Choose the exact value')}</span>
                  {values.map(({ value, index }) => <button key={index} type="button" disabled={locked || !reasonReady} onClick={() => void apply(line, index)}>{value}</button>)}
                </>}
                {!reasonReady && <small>{t('Completează motivul corecției.', 'Enter the correction reason.')}</small>}
                {classificationField && !values.length && <small>{t('Rândul nu conține CUI-ul companiei configurate. Alege alt rând sau confirmă manual.', 'This line does not contain the configured company VAT ID. Choose another line or confirm manually.')}</small>}
                {!classificationField && !editingValue && <button type="button" className="ocr-correct-value" disabled={locked}
                  onClick={() => openCorrection(line, values.length === 1 ? values[0].value : undefined)}>
                  {t('Alege / corectează manual valoarea', 'Choose / correct value manually')}
                </button>}
                {!classificationField && editingValue && <div className="ocr-manual-value">
                  <Field name={t('Valoare corectată', 'Corrected value')}>
                    <input type="text" maxLength={1000} value={correctedValue} disabled={locked}
                      onChange={e => CorrectedValue(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') { e.preventDefault(); void apply(line, -1, correctedValue); }
                      }} />
                  </Field>
                  <small>{t('Păstrează doar valoarea câmpului din rândul selectat.', 'Keep only the field value from the selected line.')}</small>
                  <button type="button" disabled={locked || !reasonReady || !correctedValue.trim()}
                    onClick={() => void apply(line, -1, correctedValue)}>
                    {t('Aplică valoarea corectată', 'Apply corrected value')}
                  </button>
                </div>}
              </div>}
            </div>;
          })}
        </div>
        <div className="ocr-mapping-feedback" role="status">{busy ? t('Se completează…', 'Applying…') : feedback}</div>
        <div className="ocr-mapping-footer">
          <small>{t('Potrivirile exacte se învață după verificarea bonului.', 'Exact matches are learned after receipt verification.')}</small>
          <button type="button" className="text-button" disabled={locked} onClick={() => {
            changeField(next);
            if (!window.matchMedia('(max-width:760px)').matches)
              targetRef.current?.querySelector<HTMLElement>('[data-ocr-target="' + next + '"]')?.focus();
          }}>{t('Următorul câmp', 'Next field')} →</button>
        </div>
      </div>
    </div>
  </section>;
}
