import { useId, useMemo, useState, useSyncExternalStore } from 'react';
import { Card } from '../ui/card';
import { donutSegments, barScale } from './chartGeometry.mjs';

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
  unavailable: string;
  points: ChartPoint[];
  locale?: string;
  highlightHint?: string;
};

export function ChartCard({ kind, title, description, seriesLabel, empty, points, locale = 'ro-RO', highlightHint }: Props) {
  const titleId = useId();
  const appearanceKey = useSyncExternalStore(subscribeAppearance, appearance, () => 'light:reduce');
  const mode = appearanceKey.startsWith('dark') ? 'dark' : 'light';
  // Presentation only: an emphasized slice never filters reports or changes totals.
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const activeKey = hoverKey ?? pinnedKey;
  const activeIndex = kind === 'donut' ? points.findIndex(p => p.key === activeKey) : -1;
  const total = points.reduce((sum, p) => sum + p.value, 0);
  const percent = useMemo(() => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }), [locale]);
  const number = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const palette = useMemo(() => {
    const tokens = getComputedStyle(document.documentElement);
    const color = (name: string | undefined, fallback: string) => (name && tokens.getPropertyValue(name).trim()) || fallback;
    const colors = points.map(p => color(mode === 'dark' ? p.dark : p.light, '#418C41'));
    return {
      colors,
      ends: points.map((p, index) => color(mode === 'dark' ? p.darkEnd : p.lightEnd, colors[index])),
      foreground: color('--lm-text', mode === 'dark' ? '#EDF1E8' : '#201E1A'),
      muted: color('--lm-muted', mode === 'dark' ? '#B3BFB0' : '#575756'),
      surface: color('--lm-surface', mode === 'dark' ? '#202B23' : '#FFFFFF'),
      border: color('--lm-border', '#D6D6D6'),
    };
  }, [mode, points]);
  const { colors, ends, foreground, muted, surface, border } = palette;
  const segments = donutSegments(points.map(p=>p.value));
  const scale = barScale(points.map(p=>p.value));
  const barHeight = Math.max(220, points.length*42+44);
  const xStart = 140, plotWidth = 264;
  const gradientId = (index:number)=>titleId+'-gradient-'+index;
  const centerLabel = activeIndex>=0 ? points[activeIndex].label : seriesLabel;
  return (
    <Card asChild className="tw:min-w-0 tw:gap-3">
      <section className="panel lm-chart-card" aria-labelledby={titleId} data-chart-kind={kind}>
        <div>
          <h2 id={titleId}>{title}</h2>
          <p className="muted">{description}</p>
        </div>
        {points.length ? (
          <>
            <div className={kind === 'donut' ? 'lm-donut-composition' : undefined}>
            <div className="lm-chart-plot" aria-hidden="true"
              data-highlight-index={activeIndex >= 0 ? activeIndex : undefined}>
              {kind==='donut' ? <svg className="lm-native-chart lm-native-donut" viewBox="0 0 280 280" width="100%" aria-hidden="true">
                <defs>{points.map((p,index)=><linearGradient key={p.key} id={gradientId(index)} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={colors[index]}/><stop offset="100%" stopColor={ends[index]}/></linearGradient>)}</defs>
                <circle cx="140" cy="140" r="104" fill="none" stroke={border} strokeWidth="45"/>
                {segments.map((segment,index)=>segment.visible && <circle key={points[index].key} className="lm-native-donut-slice" data-slice-index={index}
                  cx="140" cy="140" r="104" fill="none" stroke={'url(#'+gradientId(index)+')'} strokeWidth="45"
                  pathLength="100" strokeDasharray={segment.share+' '+(100-segment.share)} strokeDashoffset={-segment.offset}
                  transform="rotate(-90 140 140)" style={{opacity:activeIndex<0||index===activeIndex?1:.3}}
                  onPointerEnter={e=>{if(e.pointerType==='mouse')setHoverKey(points[index].key);}} onPointerLeave={()=>setHoverKey(null)}>
                  <title>{points[index].label}: {number.format(points[index].value)} · {percent.format(segment.share/100)}</title>
                </circle>)}
                <circle cx="140" cy="140" r="81" fill={surface}/>
                <text x="140" y="136" textAnchor="middle" fill={foreground} fontSize="32" fontWeight="700">{number.format(activeIndex>=0?points[activeIndex].value:total)}</text>
                <text x="140" y="160" textAnchor="middle" fill={muted} fontSize="16">{centerLabel.length>18?centerLabel.slice(0,17)+'…':centerLabel}</text>
              </svg> : <svg className="lm-native-chart lm-native-bars" viewBox={'0 0 440 '+barHeight} width="100%" aria-hidden="true">
                {scale.ticks.map(tick=><g key={tick}><line x1={xStart+tick/scale.max*plotWidth} y1="8" x2={xStart+tick/scale.max*plotWidth} y2={barHeight-34} stroke={border} strokeDasharray="4 4"/><text x={xStart+tick/scale.max*plotWidth} y={barHeight-10} textAnchor="middle" fill={muted} fontSize="16">{number.format(tick)}</text></g>)}
                {points.map((p,index)=>{
                  const y=12+index*42;
                  return <g key={p.key}><text x={xStart-10} y={y+20} textAnchor="end" fill={foreground} fontSize="16">{p.label}</text><rect x={xStart} y={y+3} width={Math.max(0,p.value/scale.max*plotWidth)} height="24" rx="5" fill={colors[index]}><title>{p.label}: {number.format(p.value)}</title></rect></g>;
                })}
              </svg>}

            </div>
            <div className={kind === 'donut' ? 'lm-donut-breakdown' : undefined}>
            {kind === 'donut' && (
              <div className="lm-donut-summary" aria-live="polite" aria-atomic="true">
                <span>{activeIndex >= 0 ? points[activeIndex].label : seriesLabel}</span>
                <strong data-donut-summary>{number.format(activeIndex >= 0 ? points[activeIndex].value : total)}</strong>
                <span>{percent.format(total > 0 ? (activeIndex >= 0 ? points[activeIndex].value / total : 1) : 0)}</span>
              </div>
            )}
            <dl className="lm-chart-values">
              {points.map((p, index) => (
                <div key={p.key} data-emphasis={kind === 'donut' && activeIndex === index ? 'true' : undefined}>
                  <dt>
                    {kind === 'donut' ? (
                      <button type="button" className="lm-donut-key" aria-pressed={pinnedKey === p.key}
                        aria-label={p.label + ': ' + number.format(p.value) + ' / ' + percent.format(total > 0 ? p.value / total : 0)}
                        onPointerEnter={event => { if (event.pointerType === 'mouse') setHoverKey(p.key); }}
                        onPointerLeave={() => setHoverKey(null)}
                        onClick={() => { setHoverKey(null); setPinnedKey(previous => previous === p.key ? null : p.key); }}>
                        <span className="lm-donut-key-line">
                          <span className="lm-chart-swatch" aria-hidden="true" style={{ backgroundColor: colors[index] }} />
                          <span className="lm-donut-label">{p.label}</span>
                          <span className="lm-donut-share">{percent.format(total > 0 ? p.value / total : 0)}</span>
                        </span>
                        <span className="lm-donut-meter" aria-hidden="true">
                          <span style={{ width: (total > 0 ? p.value / total * 100 : 0) + '%', backgroundImage: 'linear-gradient(90deg, ' + colors[index] + ', ' + ends[index] + ')' }} />
                        </span>
                      </button>
                    ) : <><span className="lm-chart-swatch" aria-hidden="true" style={{ backgroundColor: colors[index] }} />{p.label}</>}
                  </dt>
                  <dd data-chart-key={p.key}>{p.value}</dd>
                </div>
              ))}
            </dl>
            {kind === 'donut' && highlightHint && <p className="lm-donut-hint">{highlightHint}</p>}
            </div>
            </div>
          </>
        ) : <p className="lm-chart-empty muted">{empty}</p>}
      </section>
    </Card>
  );
}
