export type ArtKind='overview'|'receipt'|'approval'|'analysis'|'finance'|'admin'|'operations'|'security';
export type Bilingual=[string,string];
export type PageGuide={art:ArtKind;goal:Bilingual;steps:Bilingual[];note?:Bilingual};
export const pageGuides:Readonly<Record<string,PageGuide>>;
export function pageGuide(page:string):PageGuide|null;
