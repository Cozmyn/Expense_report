import { useId, useMemo, useState, useSyncExternalStore } from 'react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { ArrowDown } from 'lucide-react';
import { donutSegments, donutArc, barScale } from './chartGeometry.mjs';

export type ChartPoint = {
  key: string;
  label: string;
  value: number;
  light: string;
  dark: string;
  lightEnd?: string;
  darkEnd?: string;
};

function subscribeAppearance(listener: () => void) {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  motion.addEventListener('change', listener);
  return () => { observer.disconnect(); motion.removeEventListener('change', listener); };
}
function appearance() {
  return (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light') +
    (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? ':reduce' : ':motion');
}

type Props = {
  kind: 'donut' | 'bar';
  title: string;
  description: string;
  seriesLabel: string;
  empty: string;
  points: ChartPoint[];
  locale?: string;
  highlightHint?: string;
  onOpenPoint?: (point: ChartPoint) => void;
};

export function ChartCard({ kind, title, description, seriesLabel, empty, points, locale = 'ro-RO', highlightHint, onOpenPoint }: Props) {
  const titleId = useId();
  const svgId = titleId.replace(/[^a-zA-Z0-9_-]/g, '');
  const appearanceKey = useSyncExternalStore(subscribeAppearance, appearance, () => 'light:reduce');
  const mode = appearanceKey.startsWith('dark') ? 'dark' : 'light';
  const t = (ro: string, en: string) => locale === 'en-GB' ? en : ro;
  // Hover and pinned highlighting remain presentational. A separate explicit
  // action may ask the caller to filter its own already scoped report list.
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const activeKey = hoverKey ?? pinnedKey;
  const activeIndex = points.findIndex(p => p.key === activeKey);
  const active = points[activeIndex];
  const pinnedPoint = points.find(p => p.key === pinnedKey);
  const total = points.reduce((sum, p) => sum + p.value, 0);
  const maxValue = Math.max(0, ...points.map(p => p.value));
  const leaders = points.filter(p => p.value === maxValue);
  const peak = leaders.length === 1 ? leaders[0] : undefined;
  const percent = useMemo(() => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }), [locale]);
  const number = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const palette = useMemo(() => {
    const tokens = getComputedStyle(document.documentElement);
    const color = (name: string | undefined, fallback: string) => (name && tokens.getPropertyValue(name).trim()) || fallback;
    const colors = points.map(p => color(mode === 'dark' ? p.dark : p.light, '#418C41'));
    return {
      colors,
      ends: points.map((p, index) => color(mode === 'dark' ? p.darkEnd : p.lightEnd, colors[index])),
    };
  }, [mode, points]);
  const { colors, ends } = palette;
  const segments = donutSegments(points.map(p => p.value));
  const count = segments.filter(s => s.visible).length;
  const scale = barScale(points.map(p => p.value));
  const share = (value: number) => total ? value / total : 0;
  const gradientId = (index: number) => svgId + '-gradient-' + index;
  const toggle = (key: string) => {
    setHoverKey(null);
    setPinnedKey(previous => previous === key ? null : key);
  };
  const reset = () => { setHoverKey(null); setPinnedKey(null); };
  const chartValue = active?.value ?? total;
  const chartLabel = active?.label ?? seriesLabel;
  const chartShare = percent.format(share(chartValue));
  const isDonut = kind === 'donut';

  return (
    <Card asChild className="tw:min-w-0 tw:gap-3">
      <section className="panel lm-chart-card" aria-labelledby={titleId} data-chart-kind={kind}
        data-motion={appearanceKey.endsWith(':reduce') ? 'reduce' : 'normal'}
        onKeyDown={event => { if (event.key === 'Escape') reset(); }}>
        <header className="lm-chart-heading">
          <div className="lm-chart-heading-icon" aria-hidden="true">
            {isDonut ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5a9 9 0 0 1 5.5 5.5H15z"/></svg> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M3 3v18h18M7 16h6M7 11h12M7 6h9"/></svg>}
          </div>
          <div>
            <h2 id={titleId}>{title}</h2>
            <p>{description}</p>
          </div>
        </header>
        {points.length ? (
          <>
            <div className="lm-chart-insights">
              <div><span>{isDonut ? t('În distribuție', 'In distribution') : t('În lunile afișate', 'In displayed months')}</span><strong>{number.format(total)}</strong><small>{seriesLabel}</small></div>
              <div><span>{isDonut ? t('Stări reprezentate', 'Statuses represented') : t('Luni cu deconturi', 'Months with reports')}</span><strong>{number.format(points.length)}</strong><small>{isDonut ? t('Stări distincte', 'Distinct statuses') : t('Perioade UTC', 'UTC periods')}</small></div>
            </div>
            {isDonut ? (
              <div className="lm-donut-composition">
                <div className="lm-chart-plot lm-donut-plot" aria-hidden="true"
                  data-highlight-index={activeIndex >= 0 ? activeIndex : undefined}>
                  <svg className="lm-native-chart lm-native-donut" viewBox="0 0 320 320" width="100%" aria-hidden="true">
                    <defs>{points.map((p, index) => <linearGradient key={p.key} id={gradientId(index)} x1="0%" y1="0%" x2="100%" y2="100%" gradientUnits="objectBoundingBox"><stop offset="0%" stopColor={colors[index]}/><stop offset="100%" stopColor={ends[index]}/></linearGradient>)}</defs>
                    <circle cx="160" cy="160" r="151" fill="none" stroke="var(--lm-border)" strokeOpacity=".6"/>
                    <circle cx="160" cy="160" r="116" fill="none" stroke="var(--lm-surface-subtle)" strokeWidth="44"/>
                    <circle cx="160" cy="160" r="88" fill="none" stroke="var(--lm-border)" strokeOpacity=".65"/>
                    {segments.map((segment, index) => segment.visible && <path
                      key={points[index].key} className="lm-native-donut-slice" data-slice-index={index}
                      d={donutArc(segment, count)} fill="none" stroke={'url(#' + gradientId(index) + ')'} strokeWidth={activeIndex===index ? 49 : 44}
                      strokeLinecap="butt" style={{ opacity: activeIndex < 0 || index === activeIndex ? 1 : .3 }}
                      onPointerEnter={event => { if (event.pointerType === 'mouse') setHoverKey(points[index].key); }}
                      onPointerLeave={() => setHoverKey(null)} onClick={() => toggle(points[index].key)}>
                      <title>{points[index].label}: {number.format(points[index].value)} · {percent.format(segment.share / 100)}</title>
                    </path>)}
                  </svg>
                  <div className="lm-donut-center">
                    <span>{active ? t('Stare selectată', 'Selected status') : t('Total', 'Total')}</span>
                    <strong data-chart-center>{number.format(chartValue)}</strong>
                    <span className="lm-donut-center-label">{chartLabel}</span>
                    <span className="lm-donut-center-share">{chartShare}</span>
                  </div>
                </div>
                <div className="lm-donut-breakdown">
                  <div className="lm-donut-summary" aria-live="polite" aria-atomic="true">
                    <span>{chartLabel}</span>
                    <strong data-donut-summary>{number.format(chartValue)}</strong>
                    <span>{chartShare}</span>
                  </div>
                  <dl className="lm-chart-values">
                    {points.map((p, index) => <div key={p.key} data-emphasis={activeIndex===index ? 'true' : undefined}>
                      <dt><button type="button" className="lm-donut-key" aria-pressed={pinnedKey===p.key}
                        aria-label={p.label + ': ' + number.format(p.value) + ' / ' + percent.format(share(p.value))}
                        onPointerEnter={event => { if (event.pointerType==='mouse') setHoverKey(p.key); }}
                        onPointerLeave={() => setHoverKey(null)} onClick={() => toggle(p.key)}>
                        <span className="lm-donut-key-line">
                          <span className="lm-chart-swatch" aria-hidden="true" style={{backgroundImage:'linear-gradient(135deg,'+colors[index]+','+ends[index]+')'}}/>
                          <span className="lm-donut-label">{p.label}</span>
                          <span className="lm-donut-share">{percent.format(share(p.value))}</span>
                        </span>
                        <span className="lm-donut-meter" aria-hidden="true">
                          <span style={{width:(share(p.value)*100)+'%', backgroundImage:'linear-gradient(90deg,'+colors[index]+','+ends[index]+')'}}/>
                        </span>
                      </button></dt>
                      <dd data-chart-key={p.key}>{p.value}</dd>
                    </div>)}
                  </dl>
                  {highlightHint && <p className="lm-donut-hint">{highlightHint}</p>}
                </div>
              </div>
            ) : (
              <div className="lm-native-chart lm-native-bars">
                <div className="lm-bar-axis" aria-hidden="true">
                  <span>{t('Lună', 'Month')}</span>
                  <div className="lm-bar-ticks">{scale.ticks.map((tick,index) => <span key={tick}
                    data-edge={index===0?'start':index===scale.ticks.length-1?'end':undefined}
                    style={{left:(tick/scale.max*100)+'%'}}>{number.format(tick)}</span>)}</div>
                  <span>{t('Nr.', 'No.')}</span>
                </div>
                <dl className="lm-chart-values">
                  {points.map((p,index) => <div key={p.key} className="lm-bar-row"
                    data-emphasis={activeIndex===index?'true':undefined}>
                    <dt><button type="button" className="lm-bar-key" aria-pressed={pinnedKey===p.key}
                      aria-label={p.label+': '+number.format(p.value)+' / '+percent.format(share(p.value))}
                      onPointerEnter={event => { if(event.pointerType==='mouse')setHoverKey(p.key); }}
                      onPointerLeave={()=>setHoverKey(null)} onClick={()=>toggle(p.key)}>{p.label}</button></dt>
                    <dd>
                      <svg className="lm-native-bar" aria-hidden="true" width="100%" height="30" viewBox="0 0 1000 30" preserveAspectRatio="none"
                        onPointerEnter={event=>{if(event.pointerType==='mouse')setHoverKey(p.key);}} onPointerLeave={()=>setHoverKey(null)} onClick={()=>toggle(p.key)}>
                        <defs><linearGradient id={gradientId(index)}><stop offset="0%" stopColor={colors[index]}/><stop offset="100%" stopColor={ends[index]}/></linearGradient></defs>
                        <rect x="0" y="6" width="1000" height="18" rx="6" fill="var(--lm-surface-subtle)"/>
                        {scale.ticks.map(tick=><line key={tick} x1={tick/scale.max*1000} x2={tick/scale.max*1000} y1="1" y2="29" stroke="var(--lm-border)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke"/>)}
                        <rect className="lm-native-bar-fill" x="0" y="4" width={p.value/scale.max*1000} height="22" rx="7"
                          fill={'url(#'+gradientId(index)+')'} opacity={activeIndex<0||activeIndex===index?1:.4}>
                          <title>{p.label}: {number.format(p.value)}</title>
                        </rect>
                      </svg>
                      <strong data-chart-key={p.key}>{p.value}</strong>
                    </dd>
                  </div>)}
                </dl>
                <div className="lm-bar-insight" aria-live="polite" aria-atomic="true">
                  <span>{active ? t('Lună selectată', 'Selected month') : peak ? t('Luna cu cele mai multe deconturi', 'Month with most reports') : t('Volum maxim (la egalitate)', 'Highest volume (tie)')}</span>
                  <strong>{active?.label ?? peak?.label ?? t('Mai multe luni', 'Multiple months')}</strong>
                  <span>{number.format(active?.value ?? maxValue)} · {percent.format(share(active?.value ?? maxValue))}</span>
                </div>
                <p className="lm-donut-hint">{t('Selectează o lună pentru detalii. Apasă din nou sau Escape pentru resetare.', 'Select a month for details. Select again or press Escape to reset.')}</p>
              </div>
            )}
            {onOpenPoint && <div className="lm-chart-drilldown">
              <Button type="button" variant="outline" className="secondary"
                disabled={!pinnedPoint}
                onClick={() => { if (pinnedPoint) onOpenPoint(pinnedPoint); }}>
                <ArrowDown size={16} aria-hidden="true" />
                {t('Vezi deconturile', 'View reports')}
              </Button>
              {pinnedPoint && <span>{pinnedPoint.label} · {number.format(pinnedPoint.value)} {seriesLabel.toLocaleLowerCase(locale)}</span>}
            </div>}
          </>
        ) : <div className="lm-chart-empty muted"><svg aria-hidden="true" viewBox="0 0 40 40" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="5" y="5" width="30" height="30" rx="8"/><path d="M12 26V18m8 8V13m8 13V22"/></svg><p>{empty}</p></div>}
      </section>
    </Card>
  );
}
