import { Component, lazy, Suspense, useId, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { ApexOptions } from 'apexcharts';
import { Card } from '../ui/card';
import { Skeleton } from '../ui/skeleton';

import { resolveApexChartModule } from './resolveApexChartModule.mjs';

const ApexChart = lazy(() => import('react-apexcharts').then(resolveApexChartModule));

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

class ChartBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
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

export function ChartCard({ kind, title, description, seriesLabel, empty, unavailable, points, locale = 'ro-RO', highlightHint }: Props) {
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
  // Stable options prevent ApexCharts from restarting its animation on hover.
  const options = useMemo<ApexOptions>(() => ({
    chart: {
      type: kind,
      background: 'transparent',
      foreColor: foreground,
      fontFamily: 'inherit',
      toolbar: { show: false },
      zoom: { enabled: false },
      selection: { enabled: false },
      animations: {
        enabled: !appearanceKey.endsWith(':reduce'),
        speed: kind === 'donut' ? 450 : 250,
        dynamicAnimation: { enabled: false },
      },
      redrawOnParentResize: true,
      redrawOnWindowResize: true,
      parentHeightOffset: 0,
      ...(kind === 'donut' ? {
        // Pie.js supplies dataPointIndex for the slice; seriesIndex is always 0.
        events: {
          dataPointMouseEnter: (_event: unknown, _chart: unknown, detail?: { dataPointIndex?: number }) => {
            const index = detail?.dataPointIndex ?? -1;
            setHoverKey(points[index]?.key ?? null);
          },
          dataPointMouseLeave: () => setHoverKey(null),
        },
      } : {}),
    },
    theme: { mode },
    colors,
    legend: { show: false },
    dataLabels: { enabled: false },
    tooltip: { enabled: true, theme: mode },
    states: { active: { filter: { type: 'none' } } },
    ...(kind === 'donut' ? {
      labels: points.map(p => p.label),
      stroke: { width: 3, colors: [surface] },
      fill: {
        type: 'gradient',
        gradient: {
          type: 'vertical', shadeIntensity: 0, inverseColors: false,
          gradientToColors: ends, opacityFrom: 1, opacityTo: 1, stops: [0, 100],
        },
      },
      plotOptions: {
        pie: {
          expandOnClick: false,
          startAngle: -90,
          endAngle: 270,
          donut: {
            size: '65%',
            labels: {
              show: true,
              name: { show: true, fontSize: '16px', fontWeight: 600, color: muted, offsetY: 23,
                formatter: (label: string) => label.length > 18 ? label.slice(0, 17) + '…' : label },
              value: { show: true, fontSize: '32px', fontWeight: 700, color: foreground, offsetY: -10,
                formatter: (value: string | number) => number.format(Number(value)) },
              total: { show: true, showAlways: false, label: seriesLabel, color: muted,
                fontSize: '16px', fontWeight: 600, formatter: () => number.format(total) },
            },
          },
        },
      },
    } : {
      grid: { borderColor: border, strokeDashArray: 4 },
      plotOptions: { bar: { horizontal: true, distributed: true, borderRadius: 5, barHeight: '54%' } },
      stroke: { width: 0 },
      xaxis: {
        categories: points.map(p => p.label),
        min: 0,
        labels: { style: { fontSize: '16px' }, formatter: (v: string | number) => Number.isInteger(Number(v)) ? String(v) : '' },
      },
      yaxis: { labels: { style: { fontSize: '16px' }, maxWidth: 120 } },
    }),
  }), [kind, appearanceKey, mode, points, colors, ends, foreground, muted, surface, border, number, seriesLabel, total]);
  const series = useMemo(() => kind === 'donut' ? points.map(p => p.value) :
    [{ name: seriesLabel, data: points.map(p => p.value) }], [kind, points, seriesLabel]);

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
              <ChartBoundary key={mode + ':' + kind} fallback={<p className="muted">{unavailable}</p>}>
                <Suspense fallback={<Skeleton className="tw:h-60 tw:w-full" />}>
                  <ApexChart options={options} series={series} type={kind} height={kind === 'donut' ? 280 : Math.max(220, points.length * 38 + 50)} width="100%" />
                </Suspense>
              </ChartBoundary>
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
