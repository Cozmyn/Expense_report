import type { ReactNode } from 'react';

export function Topbar({ children }: { children: ReactNode }) {
  return <header className="lm-topbar tw:flex tw:items-center tw:justify-between">{children}</header>;
}
