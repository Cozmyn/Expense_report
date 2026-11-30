import React, { useEffect, useState } from 'react';
import { api } from './api';
import { ocrFieldLabel } from './OcrLabels';
import { Field } from './Fields';
const keys = ['supplier', 'cui', 'invoice', 'date', 'currency', 'amount', 'description', 'taxVat:11', 'taxVat:21'];
type Line = { page: number; number: number; text: string; values: Record<string, string[]> };
type Source = { version: number; attemptId: string | null; lines: Line[] };
export default function OcrTextPicker({ endpoint, t, field, setField, finance, onApplied, onLineChosen }: {
  endpoint: string; t: (ro: string, en: string) => string; field: string;
  setField: (key: string) => void; finance?: boolean; onLineChosen?: (page: number) => void; onApplied: (field: string, value: string) => Promise<void>;
}) {
  const [source, Source] = useState<Source | null>(null);
  const [error, ErrorText] = useState('');
  const [busy, Busy] = useState(false);
  const [chosen, Chosen] = useState<Line | null>(null);
  const [index, Index] = useState(0);
  const [reason, Reason] = useState('');
  const [revision, Revision] = useState(0);
  const [search, Search] = useState('');
  const key = field || 'amount';
  useEffect(() => {
    let active = true;
    Source(null); Chosen(null); ErrorText('');
    api(endpoint + '/text-lines').then(data => { if (active) Source(data); })
      .catch(e => { if (active) ErrorText(e.message); });
    return () => { active = false; };
  }, [endpoint, revision]);
  useEffect(() => { Chosen(null); Index(0); }, [key]);
  const values = chosen?.values[key] || [];
  const apply = async () => {
    if (!source || !chosen || !values[index]) return;
    Busy(true); ErrorText('');
    try {
      const result = await api(endpoint + '/select-text', 'POST', {
        version: source.version, attemptId: source.attemptId, field: key,
        page: chosen.page, line: chosen.number, valueIndex: index,
        reason: finance ? reason : 'Employee selected OCR text',
      });
      Source(old => old ? { ...old, version: result.version } : old);
      Chosen(null);
      await onApplied(key, result.value);
    } catch (e) { ErrorText((e as Error).message); }
    finally { Busy(false); }
  };
  return <section className="panel ocr-text-picker" aria-label={t('Asociere text OCR', 'OCR text mapping')}>
    <h3>{t('Text OCR', 'OCR text')}</h3>
    <p className="small muted">{t('Alege câmpul și rândul. Asocierea se reține la verificarea bonului.', 'Choose a field and line. The mapping is retained after verification.')}</p>
    <div className="ocr-picker-filters">
    <Field name={t('Câmp de completat', 'Field to populate')}>
      <select value={key} onChange={e => setField(e.target.value)}>{keys.map(k => <option key={k} value={k}>{ocrFieldLabel(k,t)}</option>)}</select>
    </Field>
    <Field name={t('Caută în text', 'Search text')}><input type="search" value={search} onChange={e => Search(e.target.value)} /></Field>
    </div>
    {error && <p role="alert">{error} <button type="button" className="secondary" onClick={() => Revision(n => n+1)}>{t('Reîncarcă textul', 'Reload text')}</button></p>}
    {!source && !error && <p role="status">{t('Se încarcă textul…', 'Loading text…')}</p>}
    {source && source.lines.length > 0 && !source.lines.some(l => l.text.toLocaleLowerCase().includes(search.toLocaleLowerCase())) && <p className="muted">{t('Niciun rând găsit.', 'No matching lines.')}</p>}
    {source && source.lines.length === 0 && <p>{t('Nu există rânduri OCR în acest grup. Completează manual.', 'No OCR lines in this group. Enter manually.')}</p>}
    <div className="ocr-text-lines" aria-label={t('Rânduri OCR', 'OCR lines')}>
      {source?.lines.filter(l => l.text.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map(l =>
        <button type="button" className="ocr-text-line" key={l.page + ':' + l.number} disabled={busy || !l.values[key]?.length}
          aria-pressed={chosen?.page === l.page && chosen?.number === l.number}
          onClick={() => { Chosen(l); Index(0); onLineChosen?.(l.page); }}>
          <span className="ocr-line-number">{l.page}:{l.number}</span><span>{l.text}</span>
        </button>)}
    </div>
    {chosen && <Field name={t('Valoare selectată', 'Selected value')}>
      <select value={index} onChange={e => Index(Number(e.target.value))}>{values.map((v,i) => <option key={i} value={i}>{v}</option>)}</select>
    </Field>}
    {finance && <Field name={t('Motiv corecție Finance', 'Finance correction reason')}><input value={reason} onChange={e => Reason(e.target.value)} /></Field>}
    <button type="button" className="primary" disabled={busy || !chosen || !values[index] || !!finance && reason.trim().length < 3} onClick={() => void apply()}>
      {t('Aplică valoarea selectată', 'Apply selected value')}
    </button>
  </section>;
}
