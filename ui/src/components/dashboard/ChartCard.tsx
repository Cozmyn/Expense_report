import { Component, lazy, Suspense, useId, useSyncExternalStore, type ReactNode } from 'react';
import type { ApexOptions } from 'apexcharts';
import { Card } from '../ui/card';
import { Skeleton } from '../ui/skeleton';

const ApexChart = lazy(() => import('react-apexcharts'));

export type ChartPoint = {
  key: string;
  label: string;
  value: number;
  light: string;
  dark: string;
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
};

export function ChartCard({ kind, title, description, seriesLabel, empty, unavailable, points }: Props) {
  const titleId = useId();
  const appearanceKey = useSyncExternalStore(subscribeAppearance, appearance, () => 'light:reduce');
  const mode = appearanceKey.startsWith('dark') ? 'dark' : 'light';
  const tokens = getComputedStyle(document.documentElement);
  const color = (name: string, fallback: string) => tokens.getPropertyValue(name).trim() || fallback;
  const colors = points.map(p => color(mode === 'dark' ? p.dark : p.light, '#418C41'));
  const foreground = color('--lm-text', mode === 'dark' ? '#EDF1E8' : '#201E1A');
  const surface = color('--lm-surface', mode === 'dark' ? '#202B23' : '#FFFFFF');
  const border = color('--lm-border', '#D6D6D6');
  const options: ApexOptions = {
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
        speed: 250,
        dynamicAnimation: { enabled: false },
      },
      redrawOnParentResize: true,
      redrawOnWindowResize: true,
      parentHeightOffset: 0,
    },
    theme: { mode },
    colors,
    legend: { show: false },
    dataLabels: { enabled: false },
    tooltip: { enabled: true, theme: mode },
    states: { active: { filter: { type: 'none' } } },
    ...(kind === 'donut' ? {
      labels: points.map(p => p.label),
      stroke: { width: 2, colors: [surface] },
      plotOptions: { pie: { expandOnClick: false, donut: { size: '72%' } } },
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
  };
  const series = kind === 'donut' ? points.map(p => p.value) :
    [{ name: seriesLabel, data: points.map(p => p.value) }];

  return (
    <Card asChild className="tw:min-w-0 tw:gap-3">
      <section className="panel lm-chart-card" aria-labelledby={titleId} data-chart-kind={kind}>
        <div>
          <h2 id={titleId}>{title}</h2>
          <p className="muted">{description}</p>
        </div>
        {points.length ? (
          <>
            <div className="lm-chart-plot" aria-hidden="true">
              <ChartBoundary key={mode + ':' + kind} fallback={<p className="muted">{unavailable}</p>}>
                <Suspense fallback={<Skeleton className="tw:h-60 tw:w-full" />}>
                  <ApexChart options={options} series={series} type={kind} height={kind === 'donut' ? 250 : Math.max(220, points.length * 38 + 50)} width="100%" />
                </Suspense>
              </ChartBoundary>
            </div>
            <dl className="lm-chart-values">
              {points.map((p, index) => (
                <div key={p.key}>
                  <dt><span className="lm-chart-swatch" aria-hidden="true" style={{ backgroundColor: colors[index] }} />{p.label}</dt>
                  <dd data-chart-key={p.key}>{p.value}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : <p className="lm-chart-empty muted">{empty}</p>}
      </section>
    </Card>
  );
}
