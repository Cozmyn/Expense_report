import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';

type Entry = { id: string; label: string; icon: ReactNode };
type Translate = (ro: string, en: string) => string;

// This compact navigation block has no data reads, mutations or role logic.
// The caller supplies links selected from the existing authorized sidebar.
export function WorkspaceShortcuts({ entries, t, onNavigate }: {
  entries: readonly Entry[];
  t: Translate;
  onNavigate: (id: string) => void;
}) {
  if (!entries.length) return null;
  return (
    <section className="lm-workspace-shortcuts" aria-labelledby="workspace-shortcuts-heading">
      <h2 id="workspace-shortcuts-heading">{t('Acces rapid', 'Quick access')}</h2>
      <div className="lm-workspace-shortcut-grid">
        {entries.map(entry => (
          <button type="button" className="lm-workspace-shortcut" key={entry.id}
            data-shortcut-id={entry.id}
            aria-label={t('Deschide pagina', 'Open page') + ': ' + entry.label}
            onClick={() => onNavigate(entry.id)}>
            <span className="lm-workspace-shortcut-icon" aria-hidden="true">{entry.icon}</span>
            <span>{entry.label}</span>
            <ArrowUpRight size={18} aria-hidden="true" />
          </button>
        ))}
      </div>
    </section>
  );
}
