export function navigationMatches(id: string, label: string, query: string): boolean;
export function workspaceShortcutIds(availableIds: readonly string[]): string[];

import type { WorkspaceEntry } from '../../workspaceCatalog.mjs';
export type NavigationRoot={id:string;icon:string;label:[string,string]};
export function buildNavigation(roles:readonly string[]):{
  roots:NavigationRoot[];
  groups:{title:[string,string];ids:string[]}[];
  children:WorkspaceEntry[];
  destinations:string[];
  searchEnabled:boolean;
};
