import { NumericInput } from './components/ui/NumericInput';
import { numericTextError } from './numericText.mjs';
import { uiLabel } from './i18n.mjs';
import { FileText } from 'lucide-react';
import DocumentViewer from './DocumentViewer';
import { normalizeRegions } from './documentGeometry.mjs';
import React, { useEffect, useState } from 'react';
import { api } from './api';
import { Field } from './Fields';
import { ocrFieldLabel } from './OcrLabels';
type Any = Record<string, any>;
type Region = { page: number; x: number; y: number; width: number; height: number };
const uncertainBoundary = (g: Any) => g.warnings?.some((w: string) => w.startsWith('BOUNDARY_REVIEW:'));
export default function OcrGroupBoard({
  file,
  report,
  t,
  run,
  refresh,
  propose,
  linkExisting,
  autoOpen,
  activeEditingGroupId,
  requestedSplitGroupId,
  onSplitRequestHandled,
  disabled,
  createDisabled,
  advanced = false,
}: Any) {
  const advancedRef = React.useRef<HTMLElement>(null);
  // Only unresolved grouping needs its own controls; ordinary single-file
  // intake goes directly to the editor. Keep an exception session open until
  // the user enters a receipt rather than hiding controls after each mutation.
  const [technicalOpen, TechnicalOpen] = useState(false);
  const [activeGroupId, ActiveGroup] = useState<string | null>(null);
  const [focus, Focus] = useState<Region | null>(null),
    [focusPage, FP] = useState(1),
    [focusToken, FT] = useState(0);
  const [focusGroup, FocusGroup] = useState<string | null>(null);
  const [changing, Changing] = useState(false);
  const [data, Data] = useState<Any | null>(null),
    [error, E] = useState(''),
    [retry, Retry] = useState(0),
    [selected, S] = useState<string[]>([]),
    [reason, R] = useState(''),
    [splitPages, SP] = useState(''),
    [regionGroup, RG] = useState<Any | null>(null),
    [regions, Regions] = useState<Region[]>([]),
    [drawIndex, DrawIndex] = useState<number | null>(null),
     [existing, X] = useState<Any>({}),
    [visibleCounts, VisibleCounts] = useState<Record<number, string | number>>({});
  const [splitGroup, SplitGroup] = useState<Any | null>(null);
  const [splitRegions, SplitRegions] = useState<Region[]>([]);
  const [splitTarget, SplitTarget] = useState('');
  const [splitEditIndex, SplitEditIndex] = useState<number | null>(null);
  const [splitFocusToken, SplitFocusToken] = useState(0);
  const multipleMode = file.receiptMode !== 'Single' && file.receiptMode !== 'Manual';
  const [splitNotice, SplitNotice] = useState('');
  const splitRef = React.useRef<HTMLElement>(null);
  const beginManualSplit = (group: Any) => {
    if (!group || !multipleMode) return;
    const pending = (data?.review?.candidates || []).filter((g:Any) => g.state === 'ReviewRequired');
    TechnicalOpen(false);
    ActiveGroup(group.id || null);
    SplitGroup(group); SplitRegions([]); SplitEditIndex(null); SplitNotice('');
    SplitTarget(String(Math.max(1, pending.length)));
  };
  useEffect(() => {
    const review = data?.review;
    if (!advanced || !requestedSplitGroupId || !review || review.version !== report.version || disabled) return;
    const group = review.candidates.find((g:Any) => g.id === requestedSplitGroupId && g.state === 'ReviewRequired');
    if (group && multipleMode) beginManualSplit({id:file.id, pages:group.pages});
    else SplitNotice(t('Bonul a fost modificat. Selectează un bon neverificat pentru separare.', 'The receipt has changed. Select an unverified receipt to split.'));
    onSplitRequestHandled?.();
  }, [requestedSplitGroupId, data, report.version, disabled]);
  useEffect(() => {
    if (splitGroup) splitRef.current?.scrollIntoView({block:'start'});
  }, [splitGroup?.id]);
  const base = '/reports/' + report.id + '/documents/' + file.id;
  useEffect(() => {
    let active = true;
    api(base + '/review')
      .then((result) => {
        if (active) {
          Data(result);
          E('');
        }
      })
      .catch((e) => {
        if (active) E(e.message);
      });
    return () => {
      active = false;
    };
  }, [report.version, file.id, file.ocr, retry]);
  // Review data and the report may be returned on different server revisions.
  // Re-read both when that happens, keeping write controls locked until they agree.
  const reviewVersion = data?.review?.version;
  useEffect(() => {
    if (reviewVersion == null || reviewVersion === report.version || changing || disabled || error) return;
    let active = true;
    const timer = window.setTimeout(() => {
      // The parent report has its own live read. Only re-read this review;
      // never launch a second workspace refresh or retry a mutation here.
      if (active && !document.hidden) Retry(n => n + 1);
    }, 1500);
    const visible = () => { if (active && !document.hidden) Retry(n => n + 1); };
    document.addEventListener('visibilitychange', visible);
    return () => { active = false; window.clearTimeout(timer); document.removeEventListener('visibilitychange', visible); };
  }, [reviewVersion, report.version, changing, disabled, error, retry]);
  const perform = (work: () => Promise<any>) => {
    if (changing) return;
    Changing(true);
    return run(async () => {
      try {
        await work();
      } finally {
        Changing(false);
      }
    });
  };
  const command = (action: string, extra: Any = {}) =>
    perform(async () => {
      await api(base + '/groups', 'POST', {
        version: report.version,
        action,
        groups: selected,
        reason,
        ...extra,
      });
      S([]);
      RG(null);
      await refresh();
    });
  // Normal OCR intake directly fills the report's inline form. Grouping
  // exceptions remain explicit and never start an editor during regrouping.
  const openCandidate = (candidate: Any, automatic = false) => {
    if (uncertainBoundary(candidate) || candidate.warnings?.some((w:string) => w.startsWith('MULTIPLE_SECTIONS_SINGLE:'))) {
      if (multipleMode) beginManualSplit({id:file.id,pages:candidate.pages});
      return false;
    }
    const accepted = propose({...candidate, sourceGroupId: candidate.id}, automatic);
    if (accepted) {
      TechnicalOpen(false);
     }
    return accepted;
  };
  useEffect(() => {
    const review = data?.review;
    if (advanced && review && !disabled && (review.unassignedPages?.length || review.pageStates?.some((p: Any) => p.error)))
      TechnicalOpen(true);
  }, [data, disabled]);
  useEffect(() => {
    const review = data?.review;
    if (!autoOpen || requestedSplitGroupId || splitGroup || technicalOpen || disabled || changing || error ||
        !data?.available || !review || review.version !== report.version) return;
    const groups = review.candidates || [];
    const conflict = groups.some((g: Any) => uncertainBoundary(g) || g.warnings?.some((w: string) => w.startsWith('MULTIPLE_SECTIONS_SINGLE:')));
    const first = groups.find((g: Any) => g.state === 'ReviewRequired');
    if (!first || review.unassignedPages?.length ||
        review.pageStates?.some((p: Any) => p.error) || conflict) return;
    openCandidate(first, true);
  }, [autoOpen, technicalOpen, data, report.version, disabled, changing, error, requestedSplitGroupId, splitGroup]);
  if (error)
    return (
      <div role="alert">
        <p>{error}</p>
        <button className="secondary" onClick={() => Retry((n) => n + 1)}>
          {t('Reîncearcă', 'Retry')}
        </button>
      </div>
    );
  if (!data)
    return (
      <p role="status">{t('Se încarcă grupurile de documente…', 'Loading document groups…')}</p>
    );
  // Legacy OCR documents can still supply ordinary editable receipt fields.
  // Never mount raw-text, regrouping or technical tools for standard users.
  if (!advanced) {
    const review = data.review;
    if (!data.available || !review)
      return <p role="status">{t('Documentul necesită verificare. Solicită ajutorul unui utilizator autorizat.', 'This document needs review. Ask an authorized user for help.')}</p>;
    if (review.version !== report.version) return <p role="status">{t(
      'Se actualizează grupurile…', 'Updating document groups…')}</p>;
    const candidates: Any[] = review.candidates || [];
    const conflict = (g: Any) => uncertainBoundary(g) || g.warnings?.some((w: string) => w.startsWith('MULTIPLE_SECTIONS_SINGLE:'));
    const pending = candidates.filter(g => g.state === 'ReviewRequired' && !g.expenseId);
    const needsExpert = !!review.unassignedPages?.length || review.pageStates?.some((p: Any) => p.error) || pending.some(conflict);
    return <section className="panel" aria-label={t('Documente de completat', 'Documents to complete')}>
      {pending.filter(g => !conflict(g)).map((g, index) => <div className="simple-row" key={g.id}>
        <span>{t('Bon', 'Receipt')} {index + 1} · {t('Pagina', 'Page')} {g.pages.join(', ')}</span>
        <button type="button" className="secondary" disabled={disabled || createDisabled || changing || review.version !== report.version}
          onClick={() => openCandidate(g)}>{t('Completează bonul', 'Complete receipt')}</button>
      </div>)}
      {needsExpert && <p role="status">{t('Unele pagini necesită verificare specializată. Solicită acces autorizat înainte de trimitere; documentul original este păstrat.', 'Some pages need specialized review. Ask for authorized review before submitting; the original is preserved.')}</p>}
      {!needsExpert && (review.missingCoveragePages || []).map((page: number) => {
        const onPage = candidates.filter(g => g.pages.includes(page));
        if (onPage.some(g => g.state !== 'Verified')) return null;
        return <div key={page} className="panel">
          <p>{t('Confirmă numărul de bonuri vizibile pe pagina', 'Confirm the number of receipts visible on page')} {page}.</p>
          <a className="secondary" href={'/api/report-attachments/' + file.id + (file.mime === 'application/pdf' ? '#page=' + page : '')} target="_blank" rel="noreferrer">{t('Vezi originalul', 'View original')}</a>
          <label className="field">{t('Număr de bonuri vizibile', 'Visible receipt count')}
            <NumericInput min="0" max="50" required value={visibleCounts[page] ?? ''} onChange={e => VisibleCounts(previous => ({...previous, [page]: e.target.value}))}/>
          </label>
          <button type="button" className="secondary" disabled={disabled || changing || numericTextError(visibleCounts[page],{min:0,max:50,step:1,required:true})!==null}
            onClick={() => perform(async () => {
              await api(base + '/pages/' + page + '/coverage', 'POST', {version: report.version, page, visibleReceipts: Number(visibleCounts[page])});
              await refresh();
            })}>{t('Confirm că toate bonurile sunt acoperite', 'Confirm all receipts are covered')}</button>
        </div>;
      })}
      {!pending.length && !needsExpert && !review.missingCoveragePages?.length && <p className="muted">{t('Documentele sunt completate.', 'Documents are complete.')}</p>}
    </section>;
  }
  if (!data.available && (!file.ocr || ['Pending','Processing'].includes(JSON.parse(file.ocr).state)))
    return <p role="status">{t('Se citesc datele bonului…', 'Reading receipt details…')}</p>;
  if (!data.available)
    return (
      <>
        <Field name={t('Motiv verificare manuală', 'Manual review reason')}>
          <input value={reason} onChange={(e) => R(e.target.value)} />
        </Field>
        <button
          className="secondary"
          onClick={() =>
            perform(async () => {
              await api(base + '/review/start', 'POST', { version: report.version, reason });
              await refresh();
            })
          }
        >
          {t('Deschide verificarea paginilor', 'Start page review')}
        </button>
        <p className="small">
          {t(
            'Dacă OCR nu este disponibil, adaugă un motiv și verifică manual fiecare pagină.',
            'If OCR is unavailable, enter a reason and review each page manually.',
          )}
        </p>
      </>
    );
  const review = data.review,
    groups = review.candidates as Any[],
    stale = review.version !== report.version;
  const activeGroup = groups.find((g: Any) => g.id === activeGroupId)
    || groups.find((g: Any) => g.state !== 'Verified') || groups[0];
  const splitRequired = file.receiptMode === 'Single' && groups.some((g: Any) =>
    g.warnings?.some((w: string) => w.startsWith('MULTIPLE_SECTIONS_SINGLE:')));
  const singleConflict = !multipleMode && (splitRequired || groups.some(uncertainBoundary));
  const pendingGroups = groups.filter((g: Any) => g.state === 'ReviewRequired');
  // Snap rectangle endpoints to integer millionths before sending decimal
  // geometry. Adjacent edges then remain exactly adjacent on the server.
  const snapRegion = (r: Region): Region => {
    const snap = (n:number) => Math.round(n * 1_000_000);
    const x = snap(r.x), y = snap(r.y);
    return {page:r.page, x:x/1_000_000, y:y/1_000_000,
      width:(snap(r.x+r.width)-x)/1_000_000,
      height:(snap(r.y+r.height)-y)/1_000_000};
  };
  const splitOverlaps = (a:Region,b:Region) => a.page === b.page &&
    Math.round(a.x*1e6) < Math.round((b.x+b.width)*1e6) &&
    Math.round(b.x*1e6) < Math.round((a.x+a.width)*1e6) &&
    Math.round(a.y*1e6) < Math.round((b.y+b.height)*1e6) &&
    Math.round(b.y*1e6) < Math.round((a.y+a.height)*1e6);
  const otherRegions = splitGroup
    ? normalizeRegions(groups.filter((g:Any)=>g.state === 'Verified').flatMap((g:Any)=>g.regions || [])) : [];
  const splitConflict = splitRegions.some((r,i) =>
    splitRegions.slice(i+1).some(q=>splitOverlaps(r,q)) || otherRegions.some(q=>splitOverlaps(r,q)));
  const splitLimit = Math.max(0, 50 - groups.filter((g:Any)=>g.state==='Verified').length);
  const targetCount = Number(splitTarget);
  const targetValid = numericTextError(splitTarget,{min:1,max:splitLimit,step:1,required:true})===null;
  const splitReady = targetValid && splitRegions.length === targetCount && !splitConflict && splitEditIndex === null;
  const saveManualSplit = () => {
    if (!splitGroup || !splitReady || !multipleMode) return;
    const parents = pendingGroups.map((g:Any)=>g.id);
    const regions = splitRegions;
    const selectionReason = reason.trim().length >= 3 ? reason : 'User manually reselected receipt boundaries';
    return perform(async () => {
      const result = await api(base + '/groups', 'POST', {version:report.version, action:'reselect-regions', groups:parents, regions, reason:selectionReason});
      SplitGroup(null); SplitRegions([]); SplitEditIndex(null); S([]); RG(null); ActiveGroup(null);
      SplitNotice(t('Bonurile au fost separate. Originalul a fost păstrat.', 'Receipts were separated. The original was preserved.'));
      try {
        const latest = (await api(base + '/review')).review;
        const created = latest.candidates.filter((g:Any) => g.state === 'ReviewRequired');
        if (created.length !== regions.length || latest.version !== result.version)
          throw new Error(t('Grupurile s-au modificat. Recitește fiecare bon din lista actualizată.', 'Groups have changed. Re-read each receipt from the updated list.'));
        let version = result.version;
        for (let n=0; n<created.length; n++) {
          SplitNotice(t('Se recitește OCR bonul ', 'Re-reading receipt ') + (n+1) + '/' + created.length);
          const next = await api(base + '/groups', 'POST', {version, action:'reread', groups:[created[n].id], reason:selectionReason});
          version = next.version;
        }
        SplitNotice(t('Bonurile au fost separate și recitite individual. Verifică fiecare bon înainte de salvare.', 'Receipts were separated and re-read individually. Review each receipt before saving.'));
      } catch (e) {
        SplitNotice(t('Selecția a fost salvată. Recitirea OCR nu s-a finalizat: ', 'Selection was saved. OCR re-reading did not finish: ') + (e as Error).message +
          ' ' + t('Poți completa bonurile manual.', 'You can enter the receipts manually.'));
      } finally {
        TechnicalOpen(false);
        await refresh();
      }
    });
  };
  const controlsDisabled = changing || stale || !!disabled;
  const openTechnical = () => { TechnicalOpen(true); };
  const automaticEntry = autoOpen && !technicalOpen && !splitGroup && !splitRequired && !groups.some(uncertainBoundary) &&
    !review.unassignedPages?.length && !review.pageStates?.some((p: Any) => p.error);
  const select = (id: string, checked: boolean) =>
    S((old) => (checked ? [...old, id] : old.filter((x) => x !== id)));
  const warning = (value: string) => {
    const parts = value.split(' / ');
    return parts.length > 1 ? t(parts[0], parts.slice(1).join(' / ')) : value;
  };
  const grouping = (value: string) => {
    const labels: Record<string, [string, string]> = {
      'Unverified text boundary': [
        'Grupare sugerată din text; verifică originalul',
        'Suggested grouping from text; check the original',
      ],
      'Consecutive printed page numbering; human verification required': [
        'Paginile par să aparțină aceleiași facturi; verifică',
        'Pages may belong to one invoice; please check',
      ],
      'Single receipt chosen by employee': [
        'Un singur bon ales la încărcare',
        'Single receipt selected at upload',
      ],
      'Human regrouping; review source history': [
        'Grupare modificată manual; verifică istoricul',
        'Grouping changed manually; check the history',
      ],
    };
    const label = labels[value] || [
      'Grupare sugerată; verifică originalul',
      'Suggested grouping; check the original',
    ];
    return t(label[0], label[1]);
  };
  const openRegions = (g: Any) => {
    RG(g);
    DrawIndex(0);
    Regions(normalizeRegions(g.regions));
  };
  return (
    <section
      className="ocr-group-board" data-ui-workflow="ocr-groups"
      aria-label={t('Verificarea documentelor', 'Document review')}
    >
      <div className="ocr-review-summary-heading">
        <h3><FileText className="lm-workflow-heading-icon" size={22} aria-hidden="true" />{multipleMode ? t('Bonuri detectate', 'Detected receipts') + ': ' + groups.length : t('Bon / factură', 'Receipt / invoice')}</h3>
        {multipleMode && <span className="small muted">{pendingGroups.length} {t('de completat', 'to enter')}</span>}
      </div>
      {splitNotice && <p role="status" className="small">{splitNotice}</p>}
      {multipleMode && !splitGroup && groups.some(uncertainBoundary) && <p className="issue warning" role="alert">{t('Verifică numărul bonurilor pe original. Dacă lipsește un bon sau zonele sunt greșite, selectează-le manual.', 'Check the number of receipts on the original. If any are missing or incorrectly bounded, select them manually.')}</p>}
      {(changing || stale) && (
        <p role="status">
          {t(
            'Se actualizează grupurile. Așteaptă înainte de următoarea modificare.',
            'Updating document groups. Wait before the next change.',
          )}
        </p>
      )}
      <fieldset className="ocr-review-controls" disabled={controlsDisabled}>
        {singleConflict && <section className="panel" aria-label={t('Verificare bon unic', 'Single receipt review')}>
          <p className="issue warning" role="alert">{t('OCR nu a identificat un set sigur de câmpuri pentru bonul unic. Verifică originalul. Dacă fișierul conține mai multe bonuri, renunță la documentul nesalvat și încarcă-l din nou în modul „Mai multe bonuri”.', 'OCR could not identify reliable single-receipt fields. Check the original. If it contains several receipts, discard the unsaved document and upload it in Multiple receipts mode.')}</p>
          <DocumentViewer document={{name:file.name, url:'/api/report-attachments/'+file.id, mime:file.mime, id:file.id, reportId:report.id, pageCount:review.pageCount,
            previewUrl:file.mime === 'image/heic' ? base+'/preview' : null}} t={t}/>
          {groups.length === 1 && pendingGroups.length === 1 && <button type="button" className="primary" onClick={() => {
            if (!window.confirm(t('Confirmi că originalul conține un singur bon sau o singură factură? Verifică valorile propuse și completează câmpurile neclare.', 'Confirm that the original contains one receipt or invoice? Review suggested values and fill unclear fields.'))) return;
            void command('confirm-single', {groups:[pendingGroups[0].id], reason:reason.trim().length >= 3 ? reason : 'User visually confirmed one receipt'});
          }}>{t('Confirmă bonul unic', 'Confirm single receipt')}</button>}
        </section>}
        {!splitGroup && multipleMode && (pendingGroups.length > 0 || review.missingCoveragePages?.length > 0 || review.unassignedPages.length > 0) && splitLimit > 0 &&
          <button type="button" className="primary" onClick={() => beginManualSplit({id:file.id,pages:pendingGroups[0]?.pages || [review.unassignedPages[0] || 1]})}>
            {t('Selectează manual bonurile', 'Select receipts manually')}
          </button>}
        {splitGroup && <section className="manual-receipt-split" ref={splitRef}
          aria-label={t('Separare manuală bonuri', 'Manual receipt separation')}>
          <h4>{t('Selectează manual bonurile', 'Select receipts manually')}</h4>
          <label className="split-receipt-count">
            {otherRegions.length ? t('Câte bonuri rămase vrei să delimitezi?', 'How many remaining receipts will you select?') : t('Câte bonuri sunt în document?', 'How many receipts are in the document?')}
            <NumericInput min={1} max={splitLimit} step={1} required value={splitTarget} onChange={e => SplitTarget(e.target.value)}/>
          </label>
          <p className="small">{t('Trage pe imagine câte un dreptunghi pentru fiecare bon, fără suprapuneri. Bonurile deja salvate nu se modifică.', 'Draw one rectangle around each receipt without overlapping. Previously saved receipts are not changed.')}</p>
          <p className="small" role="status">{splitEditIndex !== null
            ? t('Redesenează zona bonului ', 'Redraw the area for receipt ') + (splitEditIndex+1)
            : targetValid && splitRegions.length < targetCount
            ? t('Selectează bonul ', 'Select receipt ') + (splitRegions.length+1) + '/' + targetCount
            : t('Editează sau elimină o zonă din lista de mai jos.', 'Edit or remove an area in the list below.')}</p>
          <DocumentViewer key={'split:'+splitGroup.id}
            document={{name:file.name, url:'/api/report-attachments/'+file.id, mime:file.mime, id:file.id, reportId:report.id,
              pageCount:review.pageCount, initialPage:splitGroup.pages?.[0] || 1,
              previewUrl:file.mime === 'image/heic' ? base+'/preview' : null}}
            t={t} regions={splitRegions} highlights={otherRegions} directSelection
            focus={splitEditIndex !== null ? splitRegions[splitEditIndex] : null} focusToken={splitFocusToken}
            onRegionSelect={r => {
              const next = snapRegion(r);
              if (!targetValid || next.width <= 0 || next.height <= 0) return;
              if (splitEditIndex !== null) {
                SplitRegions(old => old.map((v,i) => i === splitEditIndex ? next : v));
                SplitEditIndex(null);
              } else SplitRegions(old => old.length < targetCount ? [...old,next] : old);
            }}/>
          <div className="selection-footer">
            <strong role="status">{t('Bonuri delimitate', 'Receipts selected')}: {splitRegions.length}/{targetValid ? targetCount : '—'}</strong>
            <ol className="split-receipt-list" aria-label={t('Bonuri selectate', 'Selected receipts')}>
              {splitRegions.map((r,index) => <li className={splitEditIndex === index ? 'split-receipt-row editing' : 'split-receipt-row'} key={index}>
                <span className="split-receipt-number">{index+1}</span>
                <span>{t('Bonul', 'Receipt')} {index+1} · {t('Pagina', 'Page')} {r.page}</span>
                <button type="button" className="secondary" aria-label={t('Editează bonul ', 'Edit receipt ')+(index+1)}
                  aria-pressed={splitEditIndex === index} onClick={() => { SplitEditIndex(index); SplitFocusToken(n=>n+1); }}>
                  {t('Editează', 'Edit')}
                </button>
                <button type="button" className="icon" aria-label={t('Elimină bonul ', 'Remove receipt ')+(index+1)}
                  onClick={() => { SplitRegions(old=>old.filter((_,i)=>i!==index)); SplitEditIndex(null); }}>×</button>
              </li>)}
            </ol>
            {splitEditIndex !== null && <button type="button" className="text-button" onClick={()=>SplitEditIndex(null)}>{t('Anulează editarea zonei', 'Cancel area edit')}</button>}
            {!targetValid && <p role="alert" className="issue warning">{t('Introdu un număr valid de bonuri.', 'Enter a valid receipt count.')}</p>}
            {splitConflict && <p role="alert" className="issue blocking">{t('Zonele se suprapun. Editează sau elimină zona suprapusă.', 'Regions overlap. Edit or remove an overlapping area.')}</p>}
            {targetValid && splitRegions.length > targetCount && <p role="alert" className="issue warning">{t('Elimină zonele în plus sau corectează numărul de bonuri.', 'Remove extra areas or correct the receipt count.')}</p>}
            <button type="button" className="primary" disabled={!splitReady}
              onClick={()=>void saveManualSplit()}>{t('Salvează și recitește OCR', 'Save and re-read OCR')}</button>
            <button type="button" className="secondary" onClick={()=>{SplitGroup(null);SplitRegions([]);SplitEditIndex(null);}}>{t('Anulează', 'Cancel')}</button>
          </div>
          <p className="small muted">{t('Selecția înlocuiește doar bonurile nesalvate; datele introduse în acestea nu se copiază. Documentul și istoricul rămân păstrate.', 'Selection replaces only unsaved receipts; their entered values are not copied. The document and history are retained.')}</p>
        </section>}
        {!splitGroup && !technicalOpen && !singleConflict && pendingGroups.length > 0 && (
          automaticEntry ? <p role="status">{t('Se deschide formularul bonului…', 'Opening receipt entry…')}</p> :
          <div className="ocr-direct-list" aria-label={t('Bonuri de completat', 'Receipts to enter')}>
            {pendingGroups.map((g: Any, index: number) => (
              <div className="pending-receipt-row" key={g.id}>
              <button type="button" className="secondary pending-receipt-button"
                data-ocr-group-id={g.id} disabled={createDisabled || uncertainBoundary(g)}
                onClick={() => openCandidate(g)}>
                {uncertainBoundary(g) ? t('Verifică delimitarea', 'Check boundaries') : t('Continuă completarea', 'Resume receipt')}{multipleMode ? ' ' + (index + 1) + '/' + pendingGroups.length + ' · ' + t('Pagini', 'Pages') + ' ' + g.pages.join(', ') : ''}
              </button>
              <button type="button" className="secondary"
                onClick={() => {
                  if (!window.confirm(t('Renunți la acest bon nesalvat?', 'Discard this unsaved receipt?'))) return;
                  void perform(async () => {
                    await api(base + '/groups', 'POST', {version: report.version, action: 'discard',
                      groups: [g.id], reason: 'Receipt explicitly discarded by user'});
                    await refresh();
                  });
                }}>{t('Renunță', 'Discard')}</button>
              </div>
            ))}
          </div>
        )}
        {!splitGroup && !technicalOpen && !review.unassignedPages.length &&
          (review.dispositions?.length > 0 || pendingGroups.some((g:Any)=>g.pages.length > 1)) && (
          <button type="button" className="secondary" onClick={openTechnical}>
            {t('Gestionează paginile justificative / documentele multipagină', 'Manage supporting pages / multipage documents')}
          </button>
        )}
        {review.pageStates
          ?.filter((p: Any) => p.error)
          .map((p: Any) => (
            <p className="issue warning" key={p.number}>
              {t('Pagina necesită verificare manuală', 'Page requires manual review')}: {p.number}
            </p>
          ))}
        {technicalOpen && <p>
          {review.pageCount} {t('pagini originale', 'original pages')} ·{' '}
          {groups.filter((g) => g.state === 'Verified').length}/{groups.length}{' '}
          {t('documente verificate', 'documents verified')} · {review.unassignedPages.length}{' '}
          {t('pagini neatribuite', 'unassigned pages')}
        </p>}
        {!splitGroup && review.unassignedPages.length > 0 && (
          <div className="issue warning ocr-page-warning" role="status">
            <strong>
              {t('Pagini de verificat', 'Pages needing review')}: {review.unassignedPages.join(', ')}
            </strong>
            <p>
              {t(
                'Atribuie aceste pagini unui bon sau marchează-le ca documente justificative.',
                'Assign these pages to a receipt or mark them as supporting documents.',
              )}
            </p>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                openTechnical();
                requestAnimationFrame(() => {
                  advancedRef.current?.scrollIntoView({block:'nearest'});
                  advancedRef.current?.querySelector<HTMLInputElement>('input')?.focus();
                });
              }}
            >
              {t('Verifică paginile', 'Review pages')}
            </button>
          </div>
        )}
        {!splitGroup && review.coverageRequired && review.missingCoveragePages?.length > 0 && (technicalOpen || pendingGroups.length === 0) && (
          <section className="panel" aria-label={t('Confirmarea tuturor bonurilor', 'Confirm all visible receipts')}>
            <h4>{t('Confirmă fiecare bon vizibil pe pagină', 'Account for every visible receipt on each page')}</h4>
            <p className="small">
              {t(
                'OCR poate identifica un bon din trei pe aceeași pagină. Numără bonurile pe original; dacă lipsesc, selectează separat regiunile. Confirmarea este salvată cu delimitarea curentă și se invalidează automat la regrupare.',
                'OCR might find only one of several receipts on a page. Count them on the original; select missing regions. The attestation is tied to current grouping and is invalidated by regrouping.'
              )}
            </p>
            {(review.missingCoveragePages as number[]).length === 0 ? (
              <p role="status" className="success">{t('Toate paginile au fost confirmate.', 'All pages have been confirmed.')}</p>
            ) : (
              <p className="issue warning" role="status">
                {t('Pagini care necesită confirmarea numărului de bonuri', 'Pages awaiting a visible receipt count')}:
                {' '}{review.missingCoveragePages.join(', ')}
              </p>
            )}
            {(review.missingCoveragePages as number[]).map((page: number) => {
              const expected = Number(review.pageVisibleGroupCounts?.[page] ?? 0);
              const current = visibleCounts[page] ?? expected;
              const pageGroups = groups.filter((g: Any) => g.regions?.some((r: Region) => r.page === page));
              const ready = pageGroups.every((g: Any) => g.state === 'Verified') &&
                (expected > 0 || review.dispositions?.some((d: Any) => d.page === page));
              return (
                <div className="simple-row" key={page}>
                  <label>
                    {t('Bonuri vizibile pe pagina', 'Visible receipts on page')} {page}
                    <NumericInput min={0} max={100} step={1} required value={current}
                      onChange={(event) => VisibleCounts(old => ({ ...old, [page]: event.target.value }))}/>
                  </label>
                  <span className="small">{expected} {t('grupuri atribuite', 'assigned groups')}</span>
                  <button type="button" className="secondary"
                    disabled={changing || stale || !ready || numericTextError(current,{min:0,max:100,step:1,required:true})!==null || Number(current) !== expected}
                    onClick={() => perform(async () => {
                      await api(base + '/pages/' + page + '/coverage', 'POST', {
                        version: report.version, page, visibleReceipts: Number(current)
                      });
                      await refresh();
                    })}>
                    {t('Confirm că toate bonurile sunt acoperite', 'I confirm every receipt is accounted for')}
                  </button>
                  {!ready && <span className="small muted">{t(
                    'Verifică bonurile sau clasifică pagina ca justificativă înainte de confirmare.',
                    'Verify receipts or mark the page supporting before confirming.'
                  )}</span>}
                  {ready && Number(current) !== expected && <span className="issue warning">{t(
                    'Număr diferit: delimitează bonurile lipsă sau corectează numărătoarea.',
                    'Counts differ: split missing receipts or correct the count.'
                  )}</span>}
                </div>
              );
            })}
          </section>
        )}
        {technicalOpen && !splitGroup && <>
        <section className="ocr-group-tools" ref={advancedRef}>
          <h4>{t('Corectează paginile și delimitarea', 'Correct pages and boundaries')}</h4>
          <p className="small muted">
            {t('Folosește aceste instrumente numai dacă OCR a grupat greșit bonurile sau există pagini neatribuite. Bonurile verificate și originalele rămân disponibile.',
              'Use these tools when OCR has grouped receipts incorrectly or pages remain unassigned. Verified receipts and originals stay available.')}
          </p>
        <Field
          name={t('Motivul modificării grupării', 'Reason for grouping change')}
          note={t(
            'Necesar pentru delimitare, ștergere sau marcarea documentelor justificative.',
            'Required for regrouping, deletion or supporting-page disposition.',
          )}
        >
          <input value={reason} onChange={(e) => R(e.target.value)} />
        </Field>
        {review.unassignedPages.length > 0 && (
          <div className="issue warning" role="status">
            <strong>
              {t('Pagini neatribuite', 'Unassigned pages')}: {review.unassignedPages.join(', ')}
            </strong>
            <p>
              {t(
                'Atribuie fiecare pagină sau marcheaz-o justificativă cu motiv. Trimiterea este blocată până la verificare.',
                'Assign each page or mark it as supporting evidence with a reason. Submission is blocked until review is complete.',
              )}
            </p>
            {review.unassignedPages.map((page: number) => (
              <div className="actions" key={page}>
                <span>
                  {t('Pagina', 'Page')} {page}
                </span>
                <button
                  className="secondary"
                  disabled={reason.trim().length < 3}
                  onClick={() =>
                    command('add', {
                      groups: [],
                      regions: [{ page, x: 0, y: 0, width: 1, height: 1 }],
                    })
                  }
                >
                  {t('Creează document din pagină', 'Create document from page')}
                </button>
                <button
                  className="secondary"
                  disabled={reason.trim().length < 3}
                  onClick={() =>
                    perform(async () => {
                      await api(base + '/pages', 'POST', {
                        version: report.version,
                        page,
                        supporting: true,
                        reason,
                      });
                      await refresh();
                    })
                  }
                >
                  {t('Marchează justificativă', 'Mark supporting')}
                </button>
              </div>
            ))}
          </div>
        )}
        {review.dispositions.map((d: Any) => (
          <div className="simple-row" key={d.page}>
            <span>
              {t('Pagina justificativă', 'Supporting page')} {d.page}: {d.reason}
            </span>
            <button
              className="text-button"
              disabled={reason.trim().length < 3}
              onClick={() =>
                perform(async () => {
                  await api(base + '/pages', 'POST', {
                    version: report.version,
                    page: d.page,
                    supporting: false,
                    reason,
                  });
                  await refresh();
                })
              }
            >
              {t('Reverifică pagina', 'Review page again')}
            </button>
          </div>
        ))}
        <div className="actions">
          <button
            className="secondary"
            disabled={selected.length < 2 || reason.trim().length < 3}
            onClick={() => command('merge')}
          >
            {t('Unește documentele selectate', 'Merge selected documents')}
          </button>
          <Field
            name={t('Pagini pentru separare', 'Pages to split')}
            note={t(
              'De exemplu: 2, 3. Selectează un singur grup.',
              'For example: 2, 3. Select one group.',
            )}
          >
            <input value={splitPages} onChange={(e) => SP(e.target.value)} />
          </Field>
          <button
            className="secondary"
            disabled={selected.length !== 1 || reason.trim().length < 3 || !splitPages}
            onClick={() =>
              command('split', { pages: splitPages.split(',').map((s) => Number(s.trim())) })
            }
          >
            {t('Separă paginile', 'Split pages')}
          </button>
        </div>
        </section>
        {groups.length > 1 && (
          <div className="receipt-group-switcher" role="group" aria-label={t('Selectează bonul pentru verificare', 'Choose receipt to review')}>
            {groups.map((g: Any, index: number) => (
              <button type="button" key={g.id}
                className={activeGroup?.id === g.id ? 'primary' : 'secondary'}
                aria-pressed={activeGroup?.id === g.id}
                onClick={() => {
                  ActiveGroup(g.id);
                  FP(g.pages?.[0] || 1);
                  FocusGroup(g.id);
                  Focus(g.regions?.[0] || null);
                  FT((n) => n + 1);
                }}>
                {t('Bon', 'Receipt')} {index + 1} · {g.state === 'Verified' ? t('Verificat', 'Verified') : t('De verificat', 'Needs review')}
              </button>
            ))}
          </div>
        )}
        <div className="ocr-review-layout">
          <aside className="ocr-review-original">
            <DocumentViewer
              document={{
                name: file.name,
                url: '/api/report-attachments/' + file.id,
                mime: file.mime,
                id: file.id,
                reportId: report.id,
                pageCount: review.pageCount,
                previewUrl: file.mime === 'image/heic' ? base + '/preview' : null,
              }}
              t={t}
              regions={groups.flatMap((g: Any) => g.regions || [])}
              focus={focusGroup === activeGroup?.id ? focus : activeGroup?.regions?.[0] || null}
              focusPage={focusGroup === activeGroup?.id ? focusPage : activeGroup?.pages?.[0] || 1}
              focusToken={focusToken}
            />
          </aside>
          <div className="ocr-review-groups">
            {groups.map((g: Any, index: number) => activeGroup?.id !== g.id ? null : (
              <section className="capture-document" key={g.id}>
                <h4>
                  {t('Document detectat', 'Detected document')} {index + 1} · {t('Pagini', 'Pages')}{' '}
                  {g.pages.join(', ')} ·{' '}
                  {g.state === 'Verified'
                    ? t('Verificat', 'Verified')
                    : t('De verificat', 'Needs review')}
                </h4>
                <label className="confirmation">
                  <input
                    type="checkbox"
                    checked={selected.includes(g.id)}
                    disabled={g.state === 'Verified'}
                    onChange={(e) => select(g.id, e.target.checked)}
                  />
                  {t('Selectează documentul', 'Select document')} {index + 1}
                </label>
                <details className="ocr-grouping-details">
                  <summary>
                    {t('Dovezi și alternative de grupare', 'Grouping evidence and alternatives')}
                  </summary>
                  <p className="small muted">{grouping(g.groupingReason)}</p>
                  {g.alternatives?.map((a: Any, n: number) => (
                    <div key={n}>
                      <strong>
                        {t('Pagini', 'Pages')}: {a.pages.join(', ')}
                      </strong>
                      {Object.entries(a.alternatives || a.fields).filter(([key]) => key !== 'description').map(
                        ([key, value]: [string, any]) => (
                          <p key={key}>
                            {ocrFieldLabel(key, t)}:{' '}
                            {(Array.isArray(value) ? value : [value])
                              .map((v: Any) => v.value ?? t('Necunoscut', 'Unknown'))
                              .join(' / ')}
                          </p>
                        ),
                      )}
                    </div>
                  ))}
                </details>
                <dl className="ocr-fields">
                  {Object.entries(g.fields).filter(([key]) => key !== 'description').map(([key, f]: [string, any]) => (
                    <div
                      className={
                        typeof f.confidence === 'number' && f.confidence < 0.7
                          ? 'issue warning'
                          : ''
                      }
                      key={key}
                    >
                      <dt>
                        {ocrFieldLabel(key, t)}
                      </dt>
                      <dd>
                        {f.value ?? t('Necunoscut', 'Unknown')}{' '}
                        <small>
                          {t('Pagina', 'Page')}{' '}
                          {f.page}
                        </small>
                        <details className="ocr-field-more">
                          <summary>
                            {t('Cum a fost citit', 'Recognition details')}
                          </summary>
                          <blockquote>{f.evidence}</blockquote>
                          <span className="small">
                            {typeof f.confidence === 'number'
                              ? t('Calitatea recunoașterii textului: ', 'Text recognition quality: ') +
                                Math.round(f.confidence * 100) +
                                '%'
                              : f.source === 'TextLayer'
                                ? t('Text din PDF; fără scor OCR', 'Text from PDF; no OCR score')
                                : t(
                                    'Scor indisponibil; verifică originalul',
                                    'Score unavailable; check the original',
                                  )}
                          </span>
                        </details>
                        <button
                          type="button" className="text-button"
                          onClick={() => {
                            FP(f.page);
                            FocusGroup(g.id);
                            Focus(f.box ? { page: f.page, ...f.box } : null);
                            FT((n) => n + 1);
                          }}
                        >
                          {t('Arată sursa câmpului', 'Show field source')}
                        </button>
                      </dd>
                    </div>
                  ))}
                </dl>
                {Array.from(new Set<string>(g.warnings || [])).map((w: string, n: number) => (
                  <p className="issue warning" key={n}>
                    {warning(w)}
                  </p>
                ))}
                {g.state === 'Verified' && g.correctedExpense && (
                  <p className="success">
                    {t('Total verificat', 'Verified total')}: {g.correctedExpense.amount}{' '}
                    {g.correctedExpense.currency}
                  </p>
                )}
                <div className="actions">
                  <button
                    className="primary"
                    disabled={g.state === 'Verified' || splitRequired || createDisabled || uncertainBoundary(g)}
                    onClick={() => openCandidate(g)}
                  >
                    {t('Completează bonul', 'Enter receipt details')}
                  </button>
                  <a
                    className="secondary"
                    href={'/api/report-attachments/' + file.id + '#page=' + g.pages[0]}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t('Vezi paginile sursă', 'View source pages')}
                  </a>
                  {g.state !== 'Verified' && (
                    <>
                      {uncertainBoundary(g) && <button type="button" className="secondary" onClick={() => {
                        if (!window.confirm(t('Ai verificat toate bonurile și această delimitare este corectă?', 'Have you checked every receipt and confirmed these boundaries?'))) return;
                        command('confirm-boundaries', {groups:[g.id], reason:reason || 'Receipt boundaries visually confirmed'});
                      }}>{t('Confirmă delimitarea', 'Confirm boundaries')}</button>}
                      <button type="button" className="secondary" disabled={reason.trim().length < 3 || g.regions.length > 6}
                        onClick={() => command('reread', {groups:[g.id]})}>{t('Recitește OCR bonul selectat', 'Re-read selected receipt')}</button>
                      <button className="secondary" onClick={() => openRegions(g)}>
                        {t('Ajustează paginile / regiunea', 'Adjust pages / region')}
                      </button>

                      <button
                        className="secondary"
                        disabled={reason.trim().length < 3}
                        onClick={() => command('supporting', { groups: [g.id] })}
                      >
                        {t('Document justificativ', 'Supporting document')}
                      </button>
                      <button
                        className="secondary danger"
                        disabled={reason.trim().length < 3}
                        onClick={() => {
                          if (
                            window.confirm(
                              t(
                                'Elimini propunerea? Originalul și istoricul se păstrează; paginile vor necesita reverificare.',
                                'Remove this proposal? The original and history remain; its pages will need review.',
                              ),
                            )
                          )
                            command('delete', { groups: [g.id] });
                        }}
                      >
                        {t('Elimină propunerea', 'Remove proposal')}
                      </button>
                    </>
                  )}
                </div>
                {g.state !== 'Verified' && report.lines.length > 0 && (
                  <div className="actions">
                    <Field name={t('Asociază unui bon existent', 'Link to an existing receipt')}>
                      <select
                        value={existing[g.id] || ''}
                        onChange={(e) => X((old: Any) => ({ ...old, [g.id]: e.target.value }))}
                      >
                        <option value="">{t('Selectează bonul', 'Select receipt')}</option>
                        {report.lines.map((l: Any) => (
                          <option key={l.id} value={l.id}>
                            {l.position}. {l.data.description}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <button
                      className="secondary"
                      disabled={!existing[g.id]}
                      onClick={() =>
                        linkExisting(
                          { ...g, sourceGroupId: g.id },
                          report.lines.find((l: Any) => l.id === existing[g.id]),
                        )
                      }
                    >
                      {t('Verifică asocierea', 'Review link')}
                    </button>
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>
        {regionGroup && (
          <section className="panel">
            <h4>{t('Delimitarea sursei', 'Source boundaries')}</h4>
            <DocumentViewer
              key={regionGroup.id}
              document={{
                name: file.name,
                url: '/api/report-attachments/' + file.id,
                mime: file.mime,
                id: file.id,
                reportId: report.id,
                pageCount: review.pageCount,
                initialPage: regions[0]?.page || 1,
                previewUrl: file.mime === 'image/heic' ? base + '/preview' : null,
              }}
              t={t}
              regions={regions}
              highlights={groups.filter((g: Any) => g.id !== regionGroup.id).flatMap((g: Any) => g.regions || [])}
              onRegionSelect={r => {
                Regions(old => drawIndex != null && drawIndex < old.length ? old.map((v,i) => i === drawIndex ? r : v) : [...old,r]);
                DrawIndex(null);
              }}
            />
            <p>
              {t(
                'Apasă Delimitează regiunea și trage pe imagine. Pentru bonuri suprapuse, selectează doar zonele vizibile, fără a dubla textul. Poți folosi mai multe dreptunghiuri pentru un bon.',
                'Select source region and drag on the image. For overlapping receipts select only visible areas without duplicating text. You can use several rectangles for one receipt.',
              )}
            </p>
            {regions.map((r: Region, index: number) => (
              <div className="form-grid" key={index}>
                <button type="button" className={drawIndex === index ? 'primary' : 'secondary'} aria-pressed={drawIndex === index}
                  onClick={() => DrawIndex(index)}>{t('Redesenează zona', 'Redraw area')} {index+1}</button>
                {(['page', 'x', 'y', 'width', 'height'] as const).map((key) => (
                  <Field
                    key={key}
                    name={t(
                      {
                        page: 'Pagina',
                        x: 'Stânga (%)',
                        y: 'Sus (%)',
                        width: 'Lățime (%)',
                        height: 'Înălțime (%)',
                      }[key],
                      {
                        page: 'Page',
                        x: 'Left (%)',
                        y: 'Top (%)',
                        width: 'Width (%)',
                        height: 'Height (%)',
                      }[key],
                    )}
                  >
                    <NumericInput
                      min={key === 'page' ? 1 : 0}
                      max={key === 'page' ? review.pageCount : 100}
                      step={key === 'page' ? 1 : 0.1}
                      value={key === 'page' ? r[key] : Math.round(r[key] * 1000) / 10}
                      commitOnBlur required
                      onChange={(e) =>
                        Regions((old) =>
                          old.map((v, n) =>
                            n === index
                              ? { ...v, [key]: Number(e.target.value) / (key === 'page' ? 1 : 100) }
                              : v,
                          ),
                        )
                      }
                    />
                  </Field>
                ))}
                <button
                  className="secondary"
                  onClick={() => Regions((old) => old.filter((_, n) => n !== index))}
                >
                  {t('Elimină regiunea', 'Remove region')}
                </button>
              </div>
            ))}
            <div className="actions">
              <button type="button" className="secondary" onClick={() => DrawIndex(null)}>{t('Desenează zonă suplimentară', 'Draw another area')}</button>
              <button
                className="secondary"
                onClick={() =>
                  Regions((old) => [...old, { page: 1, x: 0, y: 0, width: 1, height: 1 }])
                }
              >
                {t('Adaugă pagină / regiune', 'Add page / region')}
              </button>
              {regionGroup.id !== 'new-region' && <>
                <button
                  className="primary"
                  disabled={reason.trim().length < 3 || !regions.length || regions.length > 6}
                  onClick={e=>{if(!e.currentTarget.closest('section')?.querySelector('input[data-numeric-text]:invalid')) command('reread', { groups: [regionGroup.id], regions });}}
                >
                  {t('Salvează delimitarea și recitește OCR', 'Save boundaries and re-read OCR')}
                </button>
                <button
                  className="secondary"
                  disabled={reason.trim().length < 3 || !regions.length}
                  onClick={e=>{if(!e.currentTarget.closest('section')?.querySelector('input[data-numeric-text]:invalid')) command('regions', { groups: [regionGroup.id], regions });}}
                >
                  {t('Salvează delimitarea', 'Save boundaries')}
                </button>
              </>}
              {regionGroup.id === 'new-region' && <button className="primary"
                disabled={reason.trim().length < 3 || !regions.length || regions.length > 6}
                onClick={e=>{if(!e.currentTarget.closest('section')?.querySelector('input[data-numeric-text]:invalid')) command('add-reread', {groups:[],regions});}}>
                {t('Creează bonul și recitește OCR', 'Create receipt and re-read OCR')}
              </button>}
              <button
                className="secondary"
                disabled={reason.trim().length < 3 || regions.length === 0}
                onClick={e=>{if(!e.currentTarget.closest('section')?.querySelector('input[data-numeric-text]:invalid')) command('add', { groups: [], regions });}}
              >
                {t('Creează un bon separat din regiune', 'Create separate receipt group from region')}
              </button>
              <button className="text-button" onClick={() => RG(null)}>
                {t('Închide', 'Close')}
              </button>
            </div>
          </section>
        )}
        <section>
          <h4>
            {t('Grupuri modificate sau eliminate', 'Changed or removed groups')} (
            {review.tombstones?.length || 0})
          </h4>
          {review.tombstones?.map((g: Any) => (
            <div className="simple-row" key={g.id}>
              <span>
                {uiLabel('status',g.state,t)} · {g.id.slice(0, 8)}
              </span>
              {['Deleted', 'Supporting'].includes(g.state) && (
                <button
                  className="secondary"
                  disabled={reason.trim().length < 3}
                  onClick={() => command('restore', { groups: [g.id] })}
                >
                  {t('Restaurează propunerea', 'Restore proposal')}
                </button>
              )}
            </div>
          ))}
        </section>
        </>}
      </fieldset>
    </section>
  );
}
