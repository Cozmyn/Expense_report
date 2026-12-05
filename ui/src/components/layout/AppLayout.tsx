import type { ReactNode } from 'react';

// Presentational slots only. App continues to own all routing, state, and requests.
export function AppLayout({ sidebar, topbar, notifications, children, skipLabel, footer, compactSidebar = false }: {
  sidebar: ReactNode;
  topbar: ReactNode;
  notifications: ReactNode;
  children: ReactNode;
  skipLabel: string;
  footer?: ReactNode;
  compactSidebar?: boolean;
}) {
  return (
    <div className="shell lm-shell tw:min-h-screen" data-sidebar-compact={compactSidebar ? 'true' : undefined}>
      <a className="lm-skip-link" href="#lm-main-content" onClick={event => {
        event.preventDefault();
        document.getElementById('lm-main-content')?.focus();
      }}>{skipLabel}</a>
      {sidebar}
      <div className="workspace lm-workspace tw:min-w-0">
        {topbar}
        {notifications}
        <main id="lm-main-content" tabIndex={-1} className="lm-main tw:min-w-0">{children}</main>
        {footer}
      </div>
    </div>
  );
}
