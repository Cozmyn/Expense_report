import { Input } from './components/ui/input';
import { createPortal } from 'react-dom';
import { ReceiptOcrProposal, ReceiptOcrBatch, type BatchProgress } from './ReceiptOcrProposals';
import { uiLabel } from './i18n.mjs';
import { reviewableOcrProposals, selectBatchProposals, type OcrProposal, type OcrProposalHint } from './receiptOcrPresentation.mjs';
import { FileText, ListFilter, X } from 'lucide-react';
import { NativeSelect } from './components/ui/select';
import { filterOcrLines, ocrLinePages } from './receiptWorkbench.mjs';
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { ocrFieldLabel } from './OcrLabels';
import { Field } from './Fields';
import { correctionIssue } from './ocrCorrection.mjs';

export function receiptOcrFields(domestic: boolean, withCompanyCui: boolean, standardVat: boolean): string[] {
  // Basic fields are always selectable. Classification is a final-save
  // prerequisite, not a gate on OCR selection.
  return [
    ...(domestic ? ['hasCompanyCui'] : []),
    'amount', 'date',
    ...(withCompanyCui ? ['cui', 'invoice'] : []),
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
  finance?: boolean;
  financeReason?: string;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onLineChosen?: (page: number) => void;
  getSelectionContext: () => Record<string, number>;
  onApplied: (field: string, value: string, context: Record<string, number>) => Promise<boolean>;
  proposalHost?: HTMLElement | null;
  proposalHints?: Record<string,OcrProposalHint>;
  isMapped?: (field:string)=>boolean;
  proposalSlots?: Record<string,HTMLElement>;
  proposalCurrency?: string;
  allowBatch?: (proposal:OcrProposal)=>boolean;
  onPreviewField?: (field:string)=>void;
  sourceOpen?: boolean;
};
export default function OcrTextPicker({
  endpoint, t, field, selectionToken, fields, companyCui,
  finance, financeReason = '', disabled,
  onBusyChange, getSelectionContext, onApplied, onLineChosen,
  proposalHost, proposalHints, isMapped, proposalSlots, proposalCurrency, allowBatch, onPreviewField, sourceOpen=true,
}: Props) {
  const [source, Source] = useState<Source | null>(null);
  const [error, ErrorText] = useState('');
  const [busy, Busy] = useState(false);
  const [batchRunning,BatchRunning]=useState(false);
  const [batchProgress,SetBatchProgress]=useState<BatchProgress|null>(null);
  const batchRef=useRef<BatchProgress|null>(null);
  const [batchReviewRequired,BatchReviewRequired]=useState<string[]>([]);
  const publishBatch=(batch:BatchProgress)=>SetBatchProgress({...batch,entries:batch.entries.map(entry=>({...entry}))});
  const stopBatch=(batch:BatchProgress,message:string)=>{
    batch.stopped=true;batch.message=message;
    for(const entry of batch.entries)if(entry.status==='pending')entry.status='notProcessed';
    publishBatch(batch);
  };
  const [chosen, Chosen] = useState<Line | null>(null);
  const [editingValue, EditingValue] = useState(false);
  const [correctedValue, CorrectedValue] = useState('');
  const [correctionError, CorrectionError] = useState('');
  const clearLine = () => { Chosen(null); EditingValue(false); CorrectedValue(''); CorrectionError(''); };
  const [revision, Revision] = useState(0);
  const [search, Search] = useState('');
  const [pageFilter, PageFilter] = useState('');
  const [compatibleOnly, CompatibleOnly] = useState(false);
  const searchRef=useRef<HTMLInputElement>(null);
  const [feedback, Feedback] = useState('');
  // Serialize mutations against the authoritative report version. Unlike
  // an inert form, this permits choosing the next field/row immediately.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pendingCount = useRef(0);
  const sourceRef = useRef<Source | null>(null);
  const mounted = useRef(true);
  const interaction = useRef(0);
  const linesRef = useRef<HTMLDivElement>(null);
  const sourceHeadingRef = useRef<HTMLHeadingElement>(null);
  const key = fields.includes(field) ? field : fields[0];
  const locked = !!disabled || batchRunning;
  const reasonReady = !finance || financeReason.trim().length >= 3;
  const label = (id: string) => id === 'amount' ? t('Total bon', 'Receipt total')
    : id === 'hasCompanyCui' ? t('CUI companie pe bon?', 'Company VAT ID printed?') : ocrFieldLabel(id, t);
  const classificationField = key === 'hasCompanyCui';

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    let active = true;
    sourceRef.current = null;
    Source(null); clearLine(); ErrorText(''); PageFilter(''); CompatibleOnly(false);
    api<Source>(endpoint + '/text-lines').then(data => {
      if (active) { sourceRef.current = data; Source(data); }
    }).catch(e => { if (active) ErrorText(e.message); });
    return () => { active = false; };
  }, [endpoint, revision]);
  useEffect(() => {
    interaction.current++;
    clearLine(); Search(''); PageFilter(''); CompatibleOnly(false); Feedback(''); ErrorText('');
    if (linesRef.current) linesRef.current.scrollTop = 0;
  }, [key, selectionToken]);
  // Preserve the server's value indexes even when excluding our own company's
  // CUI from the supplier choices. Never classify based on a generic CUI.
  const choicesForField = (line: Line, target: string) => (line.values[target] || []).map((value, index) => ({ value, index }))
    .filter(option => {
      const digits = option.value.replace(/\D/g, '');
      if (target === 'hasCompanyCui') return !!companyCui && digits === companyCui;
      return target !== 'cui' || !companyCui || digits !== companyCui;
    }).filter((option, i, all) => all.findIndex(other => other.value === option.value) === i);
  const choices = (line: Line) => choicesForField(line,key);
  const allLines=source?.lines || [];
  const availablePages=ocrLinePages(allLines);
  const visible=filterOcrLines(allLines,search,pageFilter,compatibleOnly,line=>choices(line).length>0);
  const resetFilters=()=>{
    interaction.current++; Search(''); PageFilter(''); CompatibleOnly(false); clearLine();
    if(linesRef.current) linesRef.current.scrollTop=0;
    searchRef.current?.focus();
  };
  const changeFilter=(change:()=>void)=>{
    interaction.current++; change(); clearLine();
    if(linesRef.current) linesRef.current.scrollTop=0;
  };
  const openCorrection = (line: Line, suggested?: string) => {
    EditingValue(true);
    CorrectionError('');
    CorrectedValue(suggested ?? line.text);
  };
  // Both entry points use the same validated queue and exact source indexes.
  // The legacy picker defaults to its current field; proposal buttons supply
  // the explicitly named field, not a value or a guessed source.
  const apply = (line: Line, index: number, correction?: string, field=key, batch?:BatchProgress) => {
    const value = correction === undefined ? line.values[field]?.[index] : correction.trim();
    if (!source || !fields.includes(field) || value == null || !value || locked || !reasonReady ||
        (correction === undefined && !choicesForField(line,field).some(option => option.index === index))) return;
    if (correction !== undefined) {
      const issue = correctionIssue(field, correction, companyCui);
      if (issue) {
        const messages: Record<string, [string,string]> = {
          amount: ['Introdu doar suma (de exemplu 121,50).', 'Enter only the amount (for example 121.50).'],
          date: ['Introdu o dată calendaristică validă (de exemplu 15.10.2026).', 'Enter a valid calendar date (for example 15.10.2026).'],
          currency: ['Introdu codul monedei din trei litere (de exemplu RON).', 'Enter a three-letter currency code (for example RON).'],
          cui: ['Format CUI incorect: folosește RO urmat de cifre (de exemplu RO 12345) sau numai cifre. Nu folosi alte litere, semne sau spații între cifre.', 'Incorrect tax ID format: enter RO followed by digits (for example RO 12345) or digits only. No other letters, symbols or spaces between digits.'],
          company: ['CUI-ul companiei nu poate fi CUI-ul furnizorului.', 'The company\'s VAT ID cannot be the supplier\'s VAT ID.'],
          invalid: ['Introdu o valoare validă pentru câmpul ales.', 'Enter a valid value for the selected field.'],
        };
        ErrorText('');
        CorrectionError(t(...messages[issue]));
        return;
      }
    }
    CorrectionError('');
    const entry=batch?.entries.find(item=>item.field===field);
    let serverAccepted=false;
    const context = getSelectionContext();
    const contextChanged=()=>{
      const current=getSelectionContext();
      return [...new Set([...Object.keys(current),...Object.keys(context)])].some(k=>(current[k]||0)!==(context[k]||0));
    };
    const attempt = source.attemptId;
    const reason = finance ? financeReason : null;
    const serial = ++interaction.current;
    pendingCount.current++;
    Busy(true); onBusyChange?.(true); ErrorText(''); Feedback('');
    queue.current = queue.current.then(async () => {
      if (!mounted.current || batch?.stopped) return;
      if(batch&&contextChanged()){
        const message=uiLabel('receiptReview','batchChanged',t);
        stopBatch(batch,message);ErrorText(message);return;
      }
      const latest = sourceRef.current;
      if (!latest || latest.attemptId !== attempt)
        throw new Error(t('Textul OCR s-a schimbat. Selectează din nou.', 'OCR text changed. Choose again.'));
      if(batch&&entry){entry.status='sending';publishBatch(batch);}
      const result = await api(endpoint + '/select-text', 'POST', {
        version: latest.version, attemptId: attempt, field,
        page: line.page, line: line.number, valueIndex: index,
        ...(correction === undefined ? {} : { correctedValue: correction }),
        reason,
      });
      serverAccepted=true;
      if (!mounted.current) return;
      sourceRef.current = {...latest, version: result.version};
      Source(sourceRef.current);
      const applied = await onApplied(field, result.value, context);
      if (!mounted.current) return;
      if(batch&&entry){
        if(applied){entry.status='confirmed';batch.done++;}
        else{
          entry.status='manual';
          BatchReviewRequired(old=>old.includes(field)?old:[...old,field]);
        }
        if(!applied||contextChanged()){
          const message=uiLabel('receiptReview','batchChanged',t);
          stopBatch(batch,message);ErrorText(message);
        }else publishBatch(batch);
      }else if(applied)BatchReviewRequired(old=>old.filter(key=>key!==field));
      if (serial === interaction.current) {
        Chosen(null); EditingValue(false); CorrectedValue('');
      }
      Feedback(label(field) + ': ' + (applied
        ? (field === 'hasCompanyCui' ? t('Da', 'Yes') : result.value) + ' ✓' +
          (result.prefixCorrected ? ' · ' + t('Prefix OCR corectat: R0 → RO', 'OCR prefix corrected: R0 → RO') : '')
        : t('Valoarea manuală a fost păstrată', 'Manual value preserved')));
    }).catch(e => {
      if(!mounted.current)return;
      const message=label(field) + ': ' + (e as Error).message;
      if(batch&&entry){
        if(entry.status==='sending'){
          entry.status=serverAccepted?'acceptedReview':'failed';
          BatchReviewRequired(old=>old.includes(field)?old:[...old,field]);
        }
        stopBatch(batch,message);
      }
      ErrorText(message);
    }).finally(() => {
      pendingCount.current--;
      if (mounted.current && pendingCount.current === 0) {
        Busy(false); onBusyChange?.(false);
        if(batchRef.current){publishBatch(batchRef.current);batchRef.current=null;BatchRunning(false);}
      }
    });
  };
  const chooseLine = (line: Line) => {
    const available = choices(line);
    if (locked) return;
    interaction.current++;
    Chosen(line); EditingValue(false); CorrectedValue(''); ErrorText(''); Feedback('');
    onLineChosen?.(line.page);
    // Apply the sole compatible value in a single click, including a date.
    // For ambiguous rows, the distinct values are already directly clickable.
    if (available.length === 0 && !classificationField) openCorrection(line);
    else if (available.length === 1 && reasonReady) apply(line, available[0].index);
  };
  // Editing is explicit and available even if OCR found a compatible value.
  // Do not auto-apply the recognized value when the user chose to correct it.
  const editLine = (line: Line) => {
    if (locked || classificationField) return;
    interaction.current++;
    Chosen(line); ErrorText(''); Feedback('');
    onLineChosen?.(line.page);
    const available = choices(line);
    openCorrection(line, available.length === 1 ? available[0].value : undefined);
  };
  const chooseValue = (line: Line, index: number) => {
    if (locked || !reasonReady) return;
    Chosen(line); EditingValue(false); CorrectedValue('');
    onLineChosen?.(line.page);
    apply(line, index);
  };
  const proposals=reviewableOcrProposals(fields,proposalHints,allLines,choicesForField,companyCui,proposalCurrency);
  const mapped=isMapped||(()=>false);
  const allowed=(p:OcrProposal)=>!!proposalSlots?.[p.field]&&!!allowBatch?.(p)&&!batchReviewRequired.includes(p.field);
  const eligible=selectBatchProposals(proposals,mapped,allowed);
  const confirmProposal=(field:string,line:Line,index:number)=>{
    if(locked||!reasonReady||!fields.includes(field))return;
    if(!proposals.some(p=>p.field===field&&p.sources.some(s=>s.line===line&&s.index===index)))return;
    onLineChosen?.(line.page);
    apply(line,index,undefined,field);
  };
  const confirmAll=()=>{
    if(locked||!reasonReady||pendingCount.current||batchRef.current||!eligible.length)return;
    const batch:BatchProgress={done:0,total:eligible.length,stopped:false,entries:eligible.map(p=>({
      field:p.field,page:p.sources[0].line.page,line:p.sources[0].line.number,index:p.sources[0].index,value:p.sources[0].value,status:'pending'
    }))};
    batchRef.current=batch;BatchRunning(true);publishBatch(batch);
    // Exactly one explicit click authorizes this fixed list. The original
    // serialized apply path owns every individual versioned API operation.
    for(const p of eligible){
      const choice=p.sources[0];
      apply(choice.line,choice.index,undefined,p.field,batch);
    }
  };
  return <>
    {proposalHost&&createPortal(<>
      <ReceiptOcrBatch t={t} proposals={proposals} eligible={eligible}
        disabled={locked||!reasonReady} busy={busy} progress={batchProgress} onConfirm={confirmAll}/>
      {!sourceOpen&&error&&error!==batchProgress?.message&&<p className="issue blocking" role="alert">{error}</p>}
      {!sourceOpen&&(busy||feedback)&&<p className="small" role="status">{busy?t('Se salvează asocierile… Poți continua.', 'Saving mappings… You can continue.'):feedback}</p>}
    </>,proposalHost)}
    {proposals.map(p=>proposalSlots?.[p.field]?createPortal(
      <ReceiptOcrProposal t={t} proposal={p} mapped={mapped(p.field)} batchAllowed={p.batchSafe&&allowed(p)}
        disabled={locked} canConfirm={reasonReady} onConfirm={confirmProposal} onPreview={field=>onPreviewField?.(field)}/>,
      proposalSlots[p.field],p.field):null)}
    <section className="ocr-text-picker ocr-field-first ocr-source-only" data-ui-workflow="ocr-text" aria-label={t('Text extras OCR', 'Extracted OCR text')} aria-busy={busy}>
    <div className="ocr-source-pane">
      <div className="section-heading">
        <h3 ref={sourceHeadingRef} tabIndex={-1}><FileText className="lm-workflow-heading-icon" size={22} aria-hidden="true" />{t('Text OCR', 'OCR text')}</h3>

      </div>
      <div className="ocr-source-heading">
        <strong aria-live="polite">{label(key)}</strong>

      </div>
        {finance && !reasonReady && <p className="small issue warning">{t('Completează motivul Finance din antet.', 'Enter the Finance reason in the header.')}</p>}
        <div className="ocr-source-controls lm-ocr-filter-controls">
          <Input type="search" ref={searchRef} aria-label={t('Caută în text', 'Search text')} placeholder={t('Caută în text…', 'Search text…')} value={search} disabled={locked}
            onChange={e => { const value=e.target.value; changeFilter(()=>Search(value)); }} />
          {source && allLines.length>0 && <>
            <div className="lm-ocr-filter-row">
              {availablePages.length>1 && <NativeSelect aria-label={t('Pagina textului OCR','OCR text page')} value={pageFilter} disabled={locked}
                onChange={e=>{const value=e.target.value;changeFilter(()=>PageFilter(value));}}>
                <option value="">{t('Toate paginile','All pages')}</option>
                {availablePages.map(page=><option key={page} value={String(page)}>{t('Pagina','Page')} {page}</option>)}
              </NativeSelect>}
              <button type="button" className="secondary lm-ocr-compatible" aria-pressed={compatibleOnly} disabled={locked}
                onClick={()=>changeFilter(()=>CompatibleOnly(value=>!value))}>
                <ListFilter size={16} aria-hidden="true"/>{t('Doar valori compatibile','Matching values only')}
              </button>
            </div>
            <div className="lm-ocr-filter-summary">
              <small role="status">{visible.length} {t('din','of')} {allLines.length} {t('rânduri','lines')}</small>
              {(search || pageFilter || compatibleOnly) && <button type="button" className="text-button" disabled={locked} onClick={resetFilters}><X size={15} aria-hidden="true"/>{t('Resetează filtrele OCR','Reset OCR filters')}</button>}
            </div>
          </>}
        </div>
        <p className="small muted ocr-reselection-note">{classificationField
          ? companyCui
            ? t('Selectează rândul cu CUI-ul companiei: ', 'Select the line containing the company VAT ID: ') + companyCui + '. ' + t('Dacă lipsește, alege Nu.', 'If absent, choose No.')
            : t('CUI-ul companiei nu este configurat. Confirmă manual pe bon.', 'Company VAT ID is not configured. Confirm manually on the receipt.')
          : t('Alege rândul pentru preluare rapidă sau Editează pentru a corecta valoarea chiar aici, înainte de aplicare.', 'Choose a row to map it quickly, or Edit to correct the value here before applying it.')}</p>
        {error && <div role="alert" className="ocr-mapping-error">{error}{' '}
          <button type="button" className="text-button" disabled={locked || busy} onClick={() => Revision(n => n + 1)}>{t('Reîncarcă textul', 'Reload text')}</button>
        </div>}
        {!source && !error && <p role="status">{t('Se încarcă textul…', 'Loading text…')}</p>}
        {source && !source.lines.length && <p className="muted">{t('Nu există text OCR pentru acest bon. Completează manual în formular.', 'No OCR text for this receipt. Enter values manually in the form.')}</p>}
        {source && source.lines.length > 0 && !visible.length && <p className="muted">{t('Niciun rând găsit.', 'No matching lines.')}</p>}
        <div className="ocr-text-lines" ref={linesRef} aria-label={t('Rânduri OCR', 'OCR lines')}>
          {visible.map(line => {
            const values = choices(line);
            const active = chosen?.page === line.page && chosen?.number === line.number;
            return <div key={line.page + ':' + line.number}>
              <div className="ocr-text-row">
              <button type="button" className={'ocr-text-line' + (!values.length ? ' ocr-line-needs-value' : '')} disabled={locked}
                aria-pressed={active} onClick={() => chooseLine(line)}>
                <span className="ocr-line-number">{line.page}:{line.number}</span>
                <span className="ocr-line-content">{line.text}</span>
                {values.length === 0 && <span className="ocr-line-choice-count">{classificationField ? t('Fără potrivire', 'No match') : t('Manual', 'Manual')}</span>}
                {values.length > 1 && <span className="ocr-line-choice-count">{t('Alege valoarea', 'Choose value')}</span>}
                {values.length === 1 && values[0].value.length <= 14 && values[0].value !== line.text && (
                  <span className="ocr-line-value-preview" aria-hidden="true">→ {values[0].value}</span>
                )}
              </button>
              {!classificationField && <button type="button" className="secondary ocr-line-edit" disabled={locked}
                aria-label={t('Editează valoarea din rândul OCR', 'Edit value from OCR line') + ' ' + line.page + ':' + line.number}
                onClick={() => editLine(line)}>{t('Editează', 'Edit')}</button>}
              </div>
              {values.length > 1 && <div className="ocr-value-options ocr-inline-values" role="group" aria-label={t('Valori disponibile', 'Available values')}>
                {values.map(({ value, index }) => <button key={index} type="button" disabled={locked || !reasonReady}
                  onClick={() => chooseValue(line, index)}>{value}</button>)}
              </div>}
              {active && classificationField && !values.length && <small className="ocr-value-options">
                {t('Acesta nu este CUI-ul companiei. Poți confirma Da/Nu direct în formular.', 'This is not the company VAT ID. Confirm Yes/No directly in the form.')}
              </small>}
              {active && !classificationField && editingValue && <div className="ocr-value-options">
                <div className="ocr-manual-value">
                  <small>{t('Corectează valoarea câmpului selectat. Rândul OCR original rămâne nemodificat în istoric.', 'Correct the selected field value. The original OCR row remains unchanged in history.')}</small>
                  <Field name={t('Valoare corectată', 'Corrected value')}>
                    <Input type="text" maxLength={1000} value={correctedValue} disabled={locked}
                      autoFocus onFocus={e => e.currentTarget.select()}
                      onChange={e => { CorrectedValue(e.target.value); CorrectionError(''); }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') { e.preventDefault(); apply(line, -1, correctedValue); }
                      }} />
                  </Field>
                  <button type="button" disabled={locked || !reasonReady || !correctedValue.trim()}
                    onClick={() => apply(line, -1, correctedValue)}>
                    {t('Aplică valoarea corectată', 'Apply corrected value')}
                  </button>
                  {correctionError && <p className="issue blocking" role="alert">{correctionError}</p>}
                </div>
              </div>}
            </div>;
          })}
        </div>
        <div className="ocr-mapping-feedback" role="status">{busy ? t('Se salvează asocierile… Poți continua.', 'Saving mappings… You can continue.') : feedback}</div>

    </div>
  </section></>;
}
