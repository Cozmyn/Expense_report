import type { ReactNode } from 'react';

// The locally bundled AI-generated photograph is decorative and has no data or tracking dependency.
export function AuthLayout({ children, t }: {
  children: ReactNode;
  t: (ro: string, en: string) => string;
}) {
  return (
    <div className="internal-login tw:bg-background lm-auth">
      <div className="lm-auth-story" aria-hidden="true">
        <img className="lm-auth-photo" src="/login-workspace.avif" alt="" width={800} height={1200} fetchPriority="high"/>
        <div className="lm-auth-story-content">
          <div className="lm-auth-mark"><span className="brand-symbol">d.</span><span>decont</span></div>
          <div className="lm-auth-photo-caption">
            <div className="lm-auth-story-label">{t('Spațiu de lucru','Workspace')}</div>
            <p>{t('Deconturi de cheltuieli','Expense reports')}</p>
            <span>{t('Documente. Aprobări. Evidență financiară.','Documents. Approvals. Financial records.')}</span>
          </div>
        </div>
      </div>
      {children}
    </div>
  );
}
