export type Language = 'ro' | 'en';
export type Translate = (ro: string, en: string) => string;
export const languageKey: string;
export function normalizeLanguage(value: unknown): Language;
export function getLanguage(): Language;
export function localeFor(language: unknown): string;
export function translate(ro: string, en: string, language?: unknown): string;
export function displayDateTime(value: unknown,t?:Translate): string;
export function displayDate(value: unknown,t?:Translate): string;
export const auditActions: string[];
export function eventTitle(code: unknown,t:Translate): string;
export const vocabulary: Record<string,Record<string,[string,string]>>;
export function uiLabel(group: string,key: unknown,t:Translate): string;
export function importErrorMessage(issue:unknown,t?:Translate): string;
export function requestErrorMessage(problem:unknown,status:number,t?:Translate): string;

export function rememberLanguage(value: unknown): void;
