import { useLayoutEffect, useState } from 'react';
import { getLanguage, languageKey, normalizeLanguage, rememberLanguage, type Language } from './i18n.mjs';

// Keep the selected language across the workspace, legal tabs and reloads.
// Do not remount editors or clear unsaved drafts when changing language.
export function useLanguage() {
  const [language, set] = useState<Language>(getLanguage);
  const setLanguage = (value: string) => {
    const next=normalizeLanguage(value);
    rememberLanguage(next);
    try { localStorage.setItem(languageKey,next); } catch { /* browser storage may be disabled */ }
    set(next);
  };
  useLayoutEffect(()=>{
    document.documentElement.lang=language;
  },[language]);
  useLayoutEffect(()=>{
    const update=(event:StorageEvent)=>{
      if(event.key===languageKey || event.key===null) set(getLanguage());
    };
    window.addEventListener('storage',update);
    return()=>window.removeEventListener('storage',update);
  },[]);
  return [language,setLanguage] as const;
}
