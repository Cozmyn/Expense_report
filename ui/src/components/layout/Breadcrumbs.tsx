import type { ReactNode } from 'react';

// Keep the original breadcrumb text and mobile menu button contract.
export function Breadcrumbs({ children }: { children: ReactNode }) {
  return <div className="breadcrumb lm-breadcrumb tw:min-w-0">{children}</div>;
}
