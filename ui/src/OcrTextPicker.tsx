import { useEffect, useRef, useState } from 'react';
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
type Props = {
  endpoint: string;
  t: (ro: string, en: string) => string;
  field: string;
  selectionToken: number;
  fields: string[];
  companyCui?: string;
  onFocusField: (field: string) => void;
  onNextField: (field: string) => void;
  finance?: boolean;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onLineChosen?: (page: number) => void;
  onOpenOriginal?: () => void;
  onApplied: (field: string, value: string) => Promise<void>;
};
export default function OcrTextPicker({
  endpoint, t, field, selectionToken, fields, companyCui, onFocusField, onNextField,
  finance, disabled,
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
  const [feedback, Feedback] = useState('');
  const pending = useRef(false);
  const linesRef = useRef<HTMLDivElement>(null);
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
  }, [key, selectionToken]);
  useEffect(() => { Reason(''); }, [endpoint]);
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
  return <section className="ocr-text-picker ocr-field-first ocr-source-only" aria-label={t('Text extras OCR', 'Extracted OCR text')} aria-busy={busy}>
    <div className="ocr-source-pane">
      <div className="section-heading">
        <h3 ref={sourceHeadingRef} tabIndex={-1}>{t('Text OCR', 'OCR text')}</h3>
        {onOpenOriginal && <button type="button" className="text-button ocr-view-original" onClick={onOpenOriginal}>{t('Vezi originalul', 'View original')}</button>}
      </div>
      <div className="ocr-source-heading">
        <strong aria-live="polite">{label(key)}</strong>
        <button type="button" className="text-button" disabled={locked} onClick={() => onFocusField(key)}>
          {t('Completează manual', 'Enter manually')}
        </button>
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
          : t('Alege rândul. Dacă lipsește valoarea, scrie-o în câmp.', 'Choose a line. If the value is missing, type it in the field.')}</p>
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
          <button type="button" className="text-button" disabled={locked} onClick={() => onNextField(next)}>
            {t('Următorul câmp', 'Next field')} →
          </button>
        </div>
    </div>
  </section>;
}
