import { canVisit } from './routes.mjs';
import { financeWorkspaceIds, administrationGroups } from './workspaceCatalog.mjs';

// Presentation only: never use this predicate to grant access to a page.
const administrationPages=new Set(administrationGroups.flatMap(group=>group.ids));
export function supportsTableDensity(page,roles) {
  return canVisit({page},roles) &&
    ((roles.includes('Finance')&&financeWorkspaceIds.includes(page))||
     (roles.includes('Admin')&&administrationPages.has(page))||
     (roles.includes('Auditor')&&['audit','finance-overview'].includes(page)));
}
export const tableDensityKey=userId=>'decont.table-density.'+encodeURIComponent(userId);
export function readTableDensity(storage,userId) {
  if(!userId)return 'comfort';
  try{return storage?.getItem(tableDensityKey(userId))==='compact'?'compact':'comfort';}
  catch{return 'comfort';}
}
export function writeTableDensity(storage,userId,density) {
  if(!userId||!['compact','comfort'].includes(density))return false;
  try{if(!storage)return false;storage.setItem(tableDensityKey(userId),density);return true;}
  catch{return false;}
}
