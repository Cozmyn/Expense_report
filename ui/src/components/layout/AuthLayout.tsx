import type { ReactNode } from 'react';
import { WorkspaceArtwork } from '../ui/WorkspaceArtwork';
import { FileCheck2, ClipboardCheck, WalletCards } from 'lucide-react';

export function AuthLayout({ children, t }: {
  children: ReactNode;
  t: (ro: string, en: string) => string;
}) {
  return (
    <div className="internal-login tw:bg-background lm-auth">
      <div className="lm-auth-story" aria-hidden="true">
        <svg className="lm-auth-landscape" viewBox="0 0 640 700" preserveAspectRatio="xMidYMid slice" focusable="false">
          <circle cx="487" cy="205" r="92" fill="var(--lm-green-spring)" opacity=".92" />
          <path d="M0 400 C140 314 307 294 640 386 V700 H0Z" fill="var(--lm-green-field)" />
          <path d="M0 435 C217 360 391 413 640 333 V700 H0Z" fill="var(--lm-green-meadow)" />
          <path d="M0 523 C190 402 413 444 640 415 V700 H0Z" fill="var(--lm-green-primary)" />
          <path d="M0 610 C240 433 442 491 640 467 V700 H0Z" fill="var(--lm-green-deep)" />
          <g fill="none" stroke="var(--lm-green-harvest)" strokeWidth="2" opacity=".8">
            <path d="M0 580 C185 459 378 471 640 443" />
            <path d="M0 626 C218 472 420 501 640 474" />
            <path d="M72 700 C264 533 456 531 640 510" />
            <path d="M178 700 C356 556 510 565 640 548" />
            <path d="M303 700 C455 590 559 598 640 583" />
          </g>
        </svg>
        <div className="lm-auth-story-content">
          <div className="lm-auth-mark"><span className="brand-symbol">d.</span><span>decont</span></div>
          <div className="lm-auth-story-label">{t('Spațiu de lucru', 'Workspace')}</div>
          <p>{t('Deconturi de cheltuieli', 'Expense reports')}</p>
          <div className="lm-auth-story-art"><WorkspaceArtwork kind="receipt"/></div>
          <div className="lm-auth-story-steps">
            <span><FileCheck2 size={20}/>{t('Documente verificate','Reviewed documents')}</span>
            <span><ClipboardCheck size={20}/>{t('Aprobări clare','Clear approvals')}</span>
            <span><WalletCards size={20}/>{t('Urmărire financiară','Financial tracking')}</span>
          </div>
        </div>
      </div>
      {children}
    </div>
  );
}
