import { useEffect, useRef, useState } from 'react';

// Read-only polling. Never run a mutation, toggle the global busy indicator,
// start overlapping requests, or continue polling an inactive page.
export function useStatusRead<T>(
  key: string, read: (signal: AbortSignal) => Promise<T>,
  intervalMs: number, enabled = true, immediate = true,
) {
  const latest = useRef(read);
  latest.current = read;
  const [snapshot, Snapshot] = useState<{ key:string; value:T } | null>(null);
  const [failure, Failure] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const signal = controller.signal;
    let timer: number | undefined;
    let pending = false;
    const schedule = () => {
      if (signal.aborted) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { void tick(); }, intervalMs);
    };
    const tick = async () => {
      if (signal.aborted || pending) return;
      if (document.hidden) { schedule(); return; }
      pending = true;
      window.clearTimeout(timer);
      try {
        const value = await latest.current(signal);
        if (!signal.aborted) { Snapshot({ key, value }); Failure(null); }
      } catch {
        if (!signal.aborted) Failure(key);
      } finally {
        pending = false;
        schedule();
      }
    };
    const visible = () => { if (!document.hidden) void tick(); };
    document.addEventListener('visibilitychange', visible);
    if (immediate) void tick();
    else schedule();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [key, intervalMs, enabled, immediate]);
  return { data: snapshot?.key === key ? snapshot.value : null, failed: failure === key };
}
