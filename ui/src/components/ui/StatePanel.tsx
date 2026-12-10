import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

type StatePanelProps = {
  title: ReactNode;
  description?: ReactNode;
  icon: ReactNode;
  tone?: 'neutral' | 'info' | 'warning' | 'success' | 'danger';
  action?: ReactNode;
  className?: string;
};

// Presentational only. Existing Alert and Skeleton own live error/loading UI.
// Callers own actions, announcements and focus.
export function StatePanel({ title, description, icon, tone = 'neutral', action, className }: StatePanelProps) {
  return (
    <div data-slot="state-panel" data-tone={tone} className={cn('empty lm-state-panel', className)}>
      <span className="lm-state-icon" aria-hidden="true">{icon}</span>
      <h3>{title}</h3>
      {description != null && <p>{description}</p>}
      {action != null && <div className="lm-state-action">{action}</div>}
    </div>
  );
}
