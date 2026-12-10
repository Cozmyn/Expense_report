import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/cn';

export type ThemePreference = 'system' | 'light' | 'dark';
const storageKey = 'decont.theme';
type ThemeContextValue = { preference: ThemePreference; setPreference: (value: ThemePreference) => void };
const ThemeContext = createContext<ThemeContextValue | null>(null);

function initialPreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(storageKey);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch { return 'system'; }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<ThemePreference>(initialPreference);
  useLayoutEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const mode = preference === 'system' ? (query.matches ? 'dark' : 'light') : preference;
      document.documentElement.dataset.theme = mode;
      document.documentElement.dataset.themePreference = preference;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', mode === 'dark' ? '#141D17' : '#1E6E37');
    };
    apply();
    query.addEventListener('change', apply);
    try { localStorage.setItem(storageKey, preference); } catch { /* appearance only */ }
    return () => query.removeEventListener('change', apply);
  }, [preference]);
  return <ThemeContext.Provider value={{ preference, setPreference }}>{children}</ThemeContext.Provider>;
}

const themeButton = cva(
  'tw:inline-flex tw:items-center tw:justify-center tw:gap-2 tw:rounded-md tw:border tw:border-input tw:bg-card tw:text-foreground tw:min-h-11 tw:hover:bg-accent tw:transition-colors tw:motion-reduce:transition-none',
  { variants: { compact: { true: 'tw:size-11 tw:shrink-0', false: 'tw:px-3 tw:py-2 tw:self-start' } } }
);

export function ThemeModeButton({ t, compact = false }: { t: (ro: string, en: string) => string; compact?: boolean }) {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('ThemeModeButton requires ThemeProvider');
  const { preference, setPreference } = theme;
  const labels = { system: t('Sistem', 'System'), light: t('Luminos', 'Light'), dark: t('Întunecat', 'Dark') };
  const next = preference === 'system' ? 'light' : preference === 'light' ? 'dark' : 'system';
  const Icon = preference === 'system' ? Monitor : preference === 'light' ? Sun : Moon;
  const label = t('Temă', 'Theme') + ': ' + labels[preference] + ' — ' + t('schimbă la', 'switch to') + ' ' + labels[next];
  return <button type="button" className={cn(themeButton({ compact }))} aria-label={label} title={label}
    data-testid="theme-mode" onClick={() => setPreference(next)}>
    <Icon key={preference} size={19} aria-hidden="true" className="tw:animate-in tw:fade-in tw:duration-200 tw:motion-reduce:animate-none" />
    {!compact && <span>{t('Temă', 'Theme')}: {labels[preference]}</span>}
  </button>;
}
