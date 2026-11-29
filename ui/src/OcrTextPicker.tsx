import React, { useEffect, useState } from 'react';
import { api } from './api';
import { ocrFieldLabel } from './OcrLabels';
import { Field } from './Fields';
const keys = ['supplier', 'cui', 'invoice', 'date', 'currency', 'amount', 'description', 'taxVat:11', 'taxVat:21'];
type Line = { page: number; number: number; text: string; values: Record<string, string[]> };
type Source = { version: number; attemptId: string | null; lines: Line[] };
export default function OcrTextPicker({ endpoint, t, field, setField, finance, onApplied }: {
  endpoint: string; t: (ro: string, en: string) => string; field: string;
  setField: (key: string) => void; finance?: boolean; onApplied: (field: string, value: string) => Promise<void>;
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
    <h3>{t('Text OCR — selectează rândul', 'OCR text — choose a line')}</h3>
    <p>{t('Alege câmpul, apoi rândul și valoarea. Asocierea este reținută după salvarea și verificarea bonului.', 'Choose the field, then a line and value. The mapping is remembered after saving and verifying the receipt.')}</p>
    <Field name={t('Câmp de completat', 'Field to populate')}>
      <select value={key} onChange={e => setField(e.target.value)}>{keys.map(k => <option key={k} value={k}>{ocrFieldLabel(k,t)}</option>)}</select>
    </Field>
    <Field name={t('Caută în text', 'Search text')}><input value={search} onChange={e => Search(e.target.value)} /></Field>
    {error && <p role="alert">{error} <button type="button" className="secondary" onClick={() => Revision(n => n+1)}>{t('Reîncarcă textul', 'Reload text')}</button></p>}
    {!source && !error && <p role="status">{t('Se încarcă textul…', 'Loading text…')}</p>}
    {source && source.lines.length === 0 && <p>{t('Nu există rânduri OCR în acest grup. Completează manual.', 'No OCR lines in this group. Enter manually.')}</p>}
    <div style={{maxHeight: '22rem', overflowY: 'auto', display: 'grid', gap: '.25rem'}}>
      {source?.lines.filter(l => l.text.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map(l =>
        <button type="button" className="secondary" key={l.page + ':' + l.number}
          style={{textAlign: 'left', whiteSpace: 'normal'}} disabled={busy || !l.values[key]?.length}
          aria-pressed={chosen?.page === l.page && chosen?.number === l.number}
          onClick={() => { Chosen(l); Index(0); }}>
          {l.page}:{l.number} · {l.text}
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
