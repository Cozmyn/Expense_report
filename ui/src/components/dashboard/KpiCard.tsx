import type { ReactNode } from 'react';
import { Card } from '../ui/card';

export type KpiTone = 'green' | 'blue' | 'orange' | 'violet' | 'brown';
export type KpiProps = {
  title: ReactNode;
  value: ReactNode;
  note?: ReactNode;
  icon?: ReactNode;
  tone?: KpiTone;
};

export function KpiCard({ title, value, note, icon, tone = 'green' }: KpiProps) {
  return (
    <Card asChild className="tw:block tw:gap-0">
      <section className="stat panel lm-kpi" data-tone={tone}>
        <div className="stat-top">
          <span>{title}</span>
          <span className="stat-icon" aria-hidden="true">{icon}</span>
        </div>
        <strong>{value}</strong>
        {note && <small>{note}</small>}
      </section>
    </Card>
  );
}
