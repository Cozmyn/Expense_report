import type { ReactNode } from 'react';

// Presentational slots only. App continues to own all routing, state, and requests.
export function AppLayout({ sidebar, topbar, notifications, children }: {
  sidebar: ReactNode;
  topbar: ReactNode;
  notifications: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="shell lm-shell tw:min-h-screen">
      {sidebar}
      <div className="workspace lm-workspace tw:min-w-0">
        {topbar}
        {notifications}
        <main className="lm-main tw:min-w-0">{children}</main>
      </div>
    </div>
  );
}
