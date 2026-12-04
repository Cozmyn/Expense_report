import { stateText } from '../../ReportDisplay';
import { reportChartData, type ChartSelection } from './reportChartData.mjs';
import { ChartCard, type ChartPoint } from './ChartCard';

// Palette tokens are the approved Lantmännen information-graphics colors.
// Start/end of the gradient in light mode, then start/end in dark mode.
const statusColors: Record<string, [string, string, string, string]> = {
  DRAFT: ['brown-2', 'brown-3', 'brown-3', 'brown-4'],
  MANAGER_REVIEW: ['orange-1', 'orange-2', 'orange-3', 'orange-4'],
  REJECTED: ['red-1', 'red-2', 'red-2', 'red-3'],
  EMPLOYEE_CORRECTION: ['red-2', 'red-3', 'red-3', 'red-4'],
  FINANCE_REVIEW: ['blue-1', 'blue-2', 'blue-2', 'blue-3'],
  FINANCE_CORRECTION: ['violet-2', 'violet-3', 'violet-3', 'violet-4'],
  REAPPROVAL_REQUIRED: ['violet-1', 'violet-2', 'violet-2', 'violet-3'],
  READY_FOR_ERP: ['green-1', 'green-2', 'green-2', 'green-3'],
  ERP_EXPORTED: ['blue-2', 'blue-3', 'blue-3', 'blue-4'],
  POSTED: ['green-2', 'green-3', 'green-3', 'green-4'],
  CLOSED: ['brown-1', 'brown-2', 'brown-2', 'brown-3'],
};

export function DashboardCharts({ reports, t, lang, onDrillDown }: {
  reports: readonly { state?: unknown; created?: unknown }[];
  t: (ro: string, en: string) => string;
  lang: string;
  onDrillDown?: (selection: ChartSelection) => void;
}) {
  const { states, months } = reportChartData(reports, Object.keys(stateText));
  const locale = lang === 'en' ? 'en-GB' : 'ro-RO';
  const monthFormatter = new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const statePoints: ChartPoint[] = states.map(({ key, count }) => {
    const [light, lightEnd, dark, darkEnd] = statusColors[key] || ['brown-3', 'brown-4', 'brown-3', 'brown-4'];
    return {
      key,
      value: count,
      label: key === '__other__' ? t('Alte stări', 'Other statuses') : t(...stateText[key]),
      light: '--lm-chart-' + light,
      dark: '--lm-chart-' + dark,
      lightEnd: '--lm-chart-' + lightEnd,
      darkEnd: '--lm-chart-' + darkEnd,
    };
  });
  const monthPoints: ChartPoint[] = months.map(({ key, count }) => ({
    key,
    value: count,
    label: monthFormatter.format(new Date(key + '-01T00:00:00Z')),
    light: '--lm-chart-green-2',
    dark: '--lm-chart-green-3',
    lightEnd: '--lm-chart-green-1',
    darkEnd: '--lm-chart-green-4',
  }));
  const common = {
    seriesLabel: t('Deconturi', 'Reports'),
    empty: t('Nu există date de afișat.', 'No data to display.'),
    locale,
  };
  return (
    <div className="lm-dashboard-charts">
      <ChartCard {...common} kind="donut"
        title={t('Deconturi pe stări', 'Reports by status')}
        description={t('Distribuția deconturilor din spațiul tău de lucru.', 'Distribution of reports in your workspace.')}
        highlightHint={t('Selectează o stare pentru detalii. Apasă din nou sau Escape pentru resetare.', 'Select a status for details. Select again or press Escape to reset.')}
        points={statePoints}
        onOpenPoint={onDrillDown ? point => onDrillDown({ kind: 'status', key: point.key }) : undefined} />
      <ChartCard {...common} kind="bar"
        title={t('Deconturi create pe lună', 'Reports created by month')}
        description={t('Ultimele 6 luni cu deconturi vizibile, după data creării (UTC).', 'Latest 6 months with visible reports, by creation date (UTC).')}
        points={monthPoints}
        onOpenPoint={onDrillDown ? point => onDrillDown({ kind: 'month', key: point.key }) : undefined} />
    </div>
  );
}
