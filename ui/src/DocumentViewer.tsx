import { FileText, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, RotateCw, Maximize2 } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { normalizeRegion, normalizeRegions, receiptRegionBounds } from './documentGeometry.mjs';
type Region = { page: number; x: number; y: number; width: number; height: number };
type Doc = {
  name: string;
  url: string;
  mime?: string;
  previewUrl?: string | null;
  reportId?: string;
  id?: string;
  pageCount?: number;
  initialPage?: number;
};
type Props = {
  document: Doc;
  t: (ro: string, en: string) => string;
  regions?: Region[];
  highlights?: Region[];
  focus?: Region | null;
  focusPage?: number;
  focusToken?: number;
  onRegionSelect?: (r: Region) => void;
  isolateReceipt?: boolean;
  directSelection?: boolean;
  compact?: boolean;
};
/** View/crop coordinates refer to the original rendered page; originals are never modified. */
export default function DocumentViewer({
  document: doc,
  t,
  regions: rawRegions = [],
  highlights: rawHighlights = [],
  focus: rawFocus,
  focusPage,
  focusToken,
  onRegionSelect,
  isolateReceipt = false,
  directSelection = false,
  compact = false,
}: Props) {
  const regions = normalizeRegions(rawRegions);
  const highlights = normalizeRegions(rawHighlights);
  const focus = normalizeRegion(rawFocus);
  const invalidRegions = rawRegions.length !== regions.length;
  const [zoom, Z] = useState(100),
    [rotation, R] = useState(0),
    [loaded, L] = useState(false),
    [failed, F] = useState(false),
    [attempt, A] = useState(0),
    [ratio, Ratio] = useState(1),
    [page, P] = useState(doc.initialPage || Number(doc.url.match(/#page=(\d+)/)?.[1]) || 1),
    [pages, Pages] = useState(doc.pageCount || 1),
    [crop, Crop] = useState(directSelection),
    [draft, Draft] = useState<Region | null>(null),
    [keyboardSelection, KeyboardSelection] = useState<Region>({
      page: 1, x: .1, y: .1, width: .8, height: .8,
    });
  const [viewer, Viewer] = useState('');
  const [fullPage, FullPage] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pan = useRef<{ x:number; y:number; left:number; top:number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const pdf = doc.mime === 'application/pdf',
    paged = pdf && !!doc.reportId && !!doc.id,
    nativePdf = pdf && !paged;
  const unsupported = doc.mime?.includes('heic') && !doc.previewUrl;
  useEffect(() => {
    let active = true;
    if (paged)
      api('/reports/' + doc.reportId + '/documents/' + doc.id + '/preview-info')
        .then((info) => {
          if (active) {
            Viewer(info.viewer || '');
            Pages(info.pages);
            P((n) => Math.min(n, info.pages));
          }
        })
        .catch(() => {
          if (active) F(true);
        });
    return () => {
      active = false;
    };
  }, [doc.reportId, doc.id, attempt]);
  useEffect(() => {
    const target = focus?.page || focusPage;
    if (target && target !== page) {
      P(target);
      L(false);
      F(false);
      Draft(null);
      KeyboardSelection(r => ({ ...r, page: target }));
    }
  }, [focus?.page, focusPage, focusToken]);
  const pageChange = (value: number) => {
    P(Math.max(1, Math.min(pages, value)));
    L(false);
    F(false);
    Draft(null);
    KeyboardSelection(r => ({ ...r, page: Math.max(1, Math.min(pages, value)) }));
  };
  const src = paged
    ? '/api/reports/' +
      doc.reportId +
      '/documents/' +
      doc.id +
      '/pages/' +
      page +
      '/preview' +
      (viewer ? '?viewer=' + encodeURIComponent(viewer) : '')
    : doc.previewUrl || doc.url;
  const groupPages = Array.from(new Set(regions.map(r => r.page))).sort((a,b) => a-b);
  const scopedPages = isolateReceipt && !fullPage && groupPages.length > 0;
  const navigablePages = scopedPages ? groupPages : Array.from({length: pages}, (_, n) => n + 1);
  const pageIndex = navigablePages.indexOf(page);
  const pageRegions = regions.filter(r => r.page === page);
  const maskId = React.useId().replace(/:/g,'');
  const targetRegion = isolateReceipt && !invalidRegions ? receiptRegionBounds(pageRegions, page) : null;
  const isolated = !fullPage && rotation === 0 && !crop ? targetRegion : null;
  const odd = rotation % 180 !== 0;
  const displayRatio = isolated ? ratio * isolated.width / isolated.height : odd ? 1 / ratio : ratio;
  const layer: React.CSSProperties = isolated ? {
    position: 'absolute', width: 100 / isolated.width + '%', height: 100 / isolated.height + '%',
    left: -100 * isolated.x / isolated.width + '%', top: -100 * isolated.y / isolated.height + '%',
    maxWidth: 'none', maxHeight: 'none',
  } : {
    position: 'absolute',
    width: (odd ? ratio * 100 : 100) + '%',
    height: (odd ? 100 / ratio : 100) + '%',
    left: (odd ? (1 - ratio) * 50 : 0) + '%',
    top: (odd ? (1 - 1 / ratio) * 50 : 0) + '%',
    transform: 'rotate(' + rotation + 'deg)',
    maxWidth: 'none', maxHeight: 'none',
  };
  const resetView = () => {
    Z(100);
    if (groupPages.length && !groupPages.includes(page)) pageChange(groupPages[0]);
    FullPage(false); R(0); Crop(directSelection); Draft(null);
    scrollRef.current?.scrollTo(0,0);
  };
  const point = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };
  const outline = (r: Region, key: string, color: string, number?:number) => (
    <div
      key={key}
      aria-hidden="true"
      style={{
        position: 'absolute',
        left: r.x * 100 + '%',
        top: r.y * 100 + '%',
        width: r.width * 100 + '%',
        height: r.height * 100 + '%',
        border: '3px solid ' + color,
        background: color + '18',
        boxSizing: 'border-box',
      }}
    >{number != null && <span className="receipt-region-number">{number}</span>}</div>
  );
  return (
    <section
      data-ui-workflow="document"
      className={"document-viewer" + (compact ? " document-viewer-compact" : "")}
      aria-label={t('Previzualizare document', 'Document preview')}
    >
      <div className="document-title">{!compact && <h3><FileText className="lm-workflow-heading-icon" size={22} aria-hidden="true" />{t('Document original', 'Original document')}</h3>}
        <span className="small muted" title={doc.name}>{doc.name}</span>
        {!directSelection && <a href={doc.url} target="_blank" rel="noopener noreferrer">{t('Deschide originalul', 'Open original')}</a>}
      </div>
      {isolateReceipt && invalidRegions && <p role="alert">{t('Delimitarea nu poate fi afișată sigur. Verifică regiunile pe pagina originală.', 'The boundaries cannot be displayed safely. Review the regions on the original page.')}</p>}
      {isolateReceipt && !invalidRegions && (targetRegion || (paged && groupPages.length > 0 && groupPages.length < pages)) && <div className="document-toolbar">
        <strong>{fullPage ? t('Pagina originală', 'Original page') : t('Extrasul bonului curent', 'Current receipt crop')}</strong>
        <button type="button" className="secondary" aria-pressed={fullPage} onClick={() => {
          if (fullPage && groupPages.length && !groupPages.includes(page)) pageChange(groupPages[0]);
          FullPage(n => !n); Z(100); R(0); Crop(false);
          scrollRef.current?.scrollTo(0,0);
        }}>{fullPage ? t('Înapoi la bon', 'Back to receipt') : t('Vezi pagina întreagă', 'View full page')}</button>
      </div>}
      {paged && (
        <div className="document-toolbar">
          <button
            type="button"
            className="secondary"
            disabled={pageIndex <= 0}
            onClick={() => pageChange(navigablePages[pageIndex - 1])}
            aria-label={t('Pagina anterioară', 'Previous page')} title={t('Pagina anterioară', 'Previous page')}
          >
            <ChevronLeft size={18} aria-hidden="true"/>
          </button>
          <label>
            {t('Pagina', 'Page')}{' '}
            <select
              aria-label={t('Pagina documentului', 'Document page')}
              value={page}
              onChange={(e) => pageChange(Number(e.target.value))}
            >
              {navigablePages.map(n => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>{' '}
            / {pages}
          </label>
          <button
            type="button"
            className="secondary"
            disabled={pageIndex < 0 || pageIndex >= navigablePages.length - 1}
            onClick={() => pageChange(navigablePages[pageIndex + 1])}
            aria-label={t('Pagina următoare', 'Next page')} title={t('Pagina următoare', 'Next page')}
          >
            <ChevronRight size={18} aria-hidden="true"/>
          </button>
        </div>
      )}
      {!nativePdf && !unsupported && (
        <div
          className="document-toolbar"
          role="group"
          aria-label={t('Controale imagine', 'Image controls')}
        >
          <button
            type="button"
            className="secondary"
            disabled={zoom <= 50}
            onClick={() => Z((n) => Math.max(50, n - 25))}
            aria-label={t('Micșorează', 'Zoom out')}
          >
            <ZoomOut size={18} aria-hidden="true"/>
          </button>
          <output aria-live="polite">{zoom}%</output>
          <button
            type="button"
            className="secondary"
            disabled={zoom >= 300}
            onClick={() => Z((n) => Math.min(300, n + 25))}
            aria-label={t('Mărește', 'Zoom in')}
          >
            <ZoomIn size={18} aria-hidden="true"/>
          </button>
          {!directSelection && <button
            type="button"
            className="secondary"
            onClick={() => {
              FullPage(true);
              R((n) => (n + 90) % 360);
              Crop(false);
            }}
          >
            <RotateCw size={17} aria-hidden="true"/>{t('Rotește', 'Rotate')}
          </button>}
          <button
            type="button"
            className="secondary"
            onClick={resetView}
          >
            <Maximize2 size={17} aria-hidden="true"/>{compact ? t('Încadrează','Fit') : t('Resetează', 'Reset')}
          </button>
          {onRegionSelect && !directSelection && (
            <button
              type="button"
              className="secondary"
              disabled={rotation !== 0}
              aria-pressed={crop}
              onClick={() => Crop((n) => !n)}
            >
              {t('Delimitează regiunea', 'Select source region')}
            </button>
          )}
        </div>
      )}
      {crop && (
        <div className={directSelection ? 'direct-selection-accessibility' : undefined}>
          {!directSelection && <p className="small" role="status">
            {t(
              'Trage pe imagine sau folosește câmpurile procentuale și butonul de confirmare.',
              'Drag across the image, or use the percentage fields and confirm button.',
            )}
          </p>}
          <details open={!directSelection ? true : undefined}>
            <summary>{t('Selectare cu tastatura', 'Keyboard selection')}</summary>
          <fieldset>
            <legend>{t('Regiune accesibilă prin tastatură', 'Keyboard accessible source region')}</legend>
            {([
              ['x', t('Stânga (%)', 'Left (%)')],
              ['y', t('Sus (%)', 'Top (%)')],
              ['width', t('Lățime (%)', 'Width (%)')],
              ['height', t('Înălțime (%)', 'Height (%)')],
            ] as const).map(([axis, name]) => (
              <label key={axis}>
                {name}{' '}
                <input type="number" min={0} max={100} step={1}
                  value={Math.round(keyboardSelection[axis] * 100)}
                  onChange={e => {
                    const value = Math.max(0, Math.min(1, Number(e.target.value) / 100));
                    KeyboardSelection(old => ({ ...old, page, [axis]: value }));
                  }}
                />
              </label>
            ))}
            <button type="button" className="secondary"
              disabled={!loaded || rotation !== 0 || keyboardSelection.width <= 0 || keyboardSelection.height <= 0
                || keyboardSelection.x + keyboardSelection.width > 1
                || keyboardSelection.y + keyboardSelection.height > 1}
              onClick={() => {
                const selected = { ...keyboardSelection, page };
                Draft(directSelection ? null : selected);
                onRegionSelect?.(selected);
              }}>
              {t('Confirmă regiunea', 'Confirm source region')}
            </button>
          </fieldset>
          </details>
        </div>
      )}
      {unsupported ? (
        <p>
          {t(
            'Pentru previzualizarea HEIC, salvează bonul și așteaptă scanarea.',
            'To preview HEIC, save the receipt and wait for scanning.',
          )}
        </p>
      ) : (
        <>
          {!loaded && !failed && (
            <p role="status">{t('Se încarcă documentul…', 'Loading document…')}</p>
          )}
          {failed ? (
            <div role="alert">
              <p>
                {t(
                  'Previzualizarea nu s-a încărcat. Reîncearcă sau deschide originalul.',
                  'The preview could not load. Retry or open the original.',
                )}
              </p>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  F(false);
                  L(false);
                  A((n) => n + 1);
                }}
              >
                {t('Reîncearcă', 'Retry')}
              </button>
            </div>
          ) : nativePdf ? (
            <>
              <iframe
                key={attempt}
                title={doc.name}
                src={compact ? doc.url.split('#')[0] + '#view=Fit' : doc.url}
                onLoad={() => L(true)}
                onError={() => F(true)}
              />
              {!compact && <p className="small muted">
                {t(
                  'PDF-ul local folosește controalele browserului până la încărcare și scanare.',
                  'Local PDF uses browser controls until uploaded and scanned.',
                )}
              </p>}
            </>
          ) : (
            <div
              ref={scrollRef}
              className="document-image-scroll"
              tabIndex={0}
              aria-keyshortcuts={!crop ? '= - 0' : undefined}
              onKeyDown={event=>{
                // Only the focused image viewport handles zoom. Never steal
                // input shortcuts or change geometry during region selection.
                if(crop || event.target!==event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
                if(event.key==='+' || event.key==='=') Z(n=>Math.min(300,n+25));
                else if(event.key==='-') Z(n=>Math.max(50,n-25));
                else if(event.key==='0') resetView();
                else return;
                event.preventDefault();
              }}
              onPointerDown={(event) => {
                if (crop || event.pointerType !== 'mouse' || event.button !== 0) return;
                const view = event.currentTarget;
                pan.current = {x:event.clientX, y:event.clientY, left:view.scrollLeft, top:view.scrollTop};
                view.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                if (!pan.current) return;
                event.currentTarget.scrollLeft = pan.current.left + pan.current.x - event.clientX;
                event.currentTarget.scrollTop = pan.current.top + pan.current.y - event.clientY;
              }}
              onPointerUp={() => { pan.current = null; }}
              onPointerCancel={() => { pan.current = null; }}
              onLostPointerCapture={() => { pan.current = null; }}
              aria-label={t('Imagine; derulează pentru detalii', 'Image; scroll for details')}
              aria-description={!crop ? t('Taste: plus și minus pentru zoom, zero pentru resetare.','Keys: plus and minus to zoom, zero to reset.') : undefined}
            >
              <div
                className="document-image-stage"
                style={{
                  // In the compact read-only preview, 100% means fit the entire
                  // receipt within both viewport dimensions, not fit the width.
                  // The same crop/rotation aspect ratio is used for subsequent zooms.
                  width: compact
                    ? 'min(' + zoom + '%, calc(var(--compact-preview-height) * ' + (displayRatio * zoom / 100) + '))'
                    : zoom + '%',
                  aspectRatio: String(displayRatio),
                  overflow: 'hidden',
                  touchAction: crop ? 'none' : 'pan-x pan-y',
                  cursor: crop ? 'crosshair' : 'grab',
                }}
                onPointerDown={(e) => {
                  if (!crop || rotation !== 0 || !loaded || e.button !== 0) return;
                  e.preventDefault();
                  start.current = point(e);
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (!start.current || !crop) return;
                  const p = point(e),
                    a = start.current;
                  Draft({
                    page,
                    x: Math.min(a.x, p.x),
                    y: Math.min(a.y, p.y),
                    width: Math.abs(p.x - a.x),
                    height: Math.abs(p.y - a.y),
                  });
                }}
                onPointerUp={(e) => {
                  if (!start.current) return;
                  const p = point(e),
                    a = start.current;
                  start.current = null;
                  const selected = {
                    page,
                    x: Math.min(a.x, p.x),
                    y: Math.min(a.y, p.y),
                    width: Math.abs(p.x - a.x),
                    height: Math.abs(p.y - a.y),
                  };
                  if (selected.width > 0.01 && selected.height > 0.01) {
                    Draft(directSelection ? null : selected);
                    onRegionSelect?.(selected);
                  }
                  if (e.currentTarget.hasPointerCapture(e.pointerId))
                    e.currentTarget.releasePointerCapture(e.pointerId);
                }}
                onPointerCancel={() => {
                  start.current = null;
                  Draft(null);
                }}
              >
                <img
                  key={attempt + ':' + page}
                  draggable={false}
                  alt={doc.name}
                  src={src}
                  style={layer}
                  onLoad={(e) => {
                    Ratio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 1);
                    L(true);
                  }}
                  onError={() => F(true)}
                />
                {isolated && pageRegions.length > 1 && <svg aria-hidden="true" style={{...layer,pointerEvents:'none'}} viewBox="0 0 1 1" preserveAspectRatio="none">
                  <defs><mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="1" height="1">
                    <rect x="0" y="0" width="1" height="1" fill="white"/>
                    {pageRegions.map((r,i)=><rect key={i} x={r.x} y={r.y} width={r.width} height={r.height} fill="black"/>)}
                  </mask></defs><rect x="0" y="0" width="1" height="1" fill="white" mask={'url(#'+maskId+')'}/>
                </svg>}
                <div style={{ ...layer, pointerEvents: 'none' }}>
                  {regions.map((r,n) => r.page === page && !isolated
                    ? outline(r, 'region' + n, '#075e50', directSelection ? n+1 : undefined) : null)}
                  {highlights
                    .filter((r) => r.page === page)
                    .map((r, n) => outline(r, 'recognised' + n, '#16a34a'))}
                  {focus?.page === page && outline(focus, 'focus', '#1d4ed8')}
                  {draft?.page === page && outline(draft, 'draft', '#b45309')}
                  {crop && !directSelection && outline({ ...keyboardSelection, page }, 'keyboard', '#2563eb')}
                </div>
              </div>
            </div>
          )}
        </>
      )}

    </section>
  );
}
