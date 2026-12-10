export type ReportStatusAppearance = Readonly<{
  icon: 'draft' | 'clock' | 'alert' | 'send' | 'check' | 'receipt';
  tone: 'neutral' | 'warning' | 'danger' | 'info' | 'review' | 'success';
}>;
export function reportStatusAppearance(state: unknown): ReportStatusAppearance;
