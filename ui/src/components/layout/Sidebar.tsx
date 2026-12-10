import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

// The existing mobile state and focus-restoration effect live in App.
export function Sidebar({ open, onClose, children }: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <>
      {open && <div className="lm-sidebar-scrim" aria-hidden="true" onClick={onClose} />}
      <aside className={cn('sidebar lm-sidebar tw:flex tw:flex-col', open && 'open')}>
        {children}
      </aside>
    </>
  );
}
