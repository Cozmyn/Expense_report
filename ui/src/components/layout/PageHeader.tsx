import type { ReactNode } from 'react';

export function PageHeader({ children }: { children: ReactNode }) {
  return <div className="page-heading lm-page-heading tw:min-w-0">{children}</div>;
}
