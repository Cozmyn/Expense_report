export function navigationMatches(id: string, label: string, query: string): boolean;
export function workspaceShortcutIds(availableIds: readonly string[]): string[];

import type { WorkspaceEntry } from '../../workspaceCatalog.mjs';
export type NavigationRoot={id:string;icon:string;label:[string,string]};
export type NavigationDestination=NavigationRoot&{searchLabel:string};
export type NavigationModel={
  roots:NavigationRoot[];
  groups:{title:[string,string];ids:string[]}[];
  children:WorkspaceEntry[];
  allEntries:NavigationDestination[];
  destinations:string[];
  legacyRootCount:number;
  searchEnabled:boolean;
};
export function buildNavigation(roles:readonly string[]):NavigationModel;
export function searchNavigation(model:NavigationModel,query:string):NavigationDestination[];
export function navigationActiveRoot(page:string,roles:readonly string[],workspace?:string):string;
export function navigationPageLabel(page:string):[string,string];
export function navigationTrail(page:string,roles:readonly string[],workspace?:string,reportNumber?:string):{id:string|null;label:[string,string]}[];
