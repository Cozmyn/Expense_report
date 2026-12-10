import { canVisit } from './routes.mjs';
import { vocabulary } from './i18n.mjs';

// Each destination corresponds to an existing operation, not a new
// permission. Only canVisit decides who can see or enter a route.
// Static task descriptions contain no employee, account or receipt data.
const item = (id, icon, ro, en, descriptionRo, descriptionEn, parent = id) =>
  Object.freeze({id,icon,label:[ro,en],description:[descriptionRo,descriptionEn],parent});
export const workspaceEntries = Object.freeze([
  item('finance','ledger','Activități zilnice','Daily worklists','Revizuire, ERP, rambursări, finalizare și arhivă.','Review, ERP, reimbursement, closure and archive.'),
  item('finance-suppliers','supplier','Furnizori și conturi ERP','Suppliers & ERP accounts','Rezolvă solicitările și consultă istoricul conturilor.','Resolve requests and inspect account history.'),
  item('posting','posting','Situație contabilă','Accounting overview','Verifică postările și documentele contabile.','Inspect postings and accounting documents.'),
  item('cards','card','Carduri și tranzacții','Cards & transactions','Extrase bancare, asocieri și reconciliere.','Bank statements, matching and reconciliation.'),
  item('card-exceptions','card','Excepții: comisioane, adaos FX și reversări','Exceptions: fees, FX markup and reversals','Clasificări bancare, dovezi și istoricul reversărilor.','Bank classifications, evidence and reversal history.','cards'),
  item('finance-overview','chart','Status live global','Global live status','Monitorizează deconturile organizației în limita accesului.','Monitor organization reports within your access scope.'),
  item('audit','audit','Jurnal de audit','Audit log','Caută evenimente și detalii de audit.','Search events and audit details.'),
  item('administration','admin','Centru de administrare','Administration centre','Alege aria de administrare potrivită sarcinii.','Choose the administration area for the task.'),
  item('users','users','Utilizatori și acces','Users & access','Conturi, roluri, securitate și acces.','Accounts, roles, security and access.'),
  item('employee-import','import','Import angajați și manageri','Import employees and managers','Previzualizează și confirmă importul de personal.','Preview and confirm employee imports.','users'),
  item('assignments','organization','Structură organizațională','Organization structure','Administrează alocările și perioadele organizaționale.','Manage organizational assignments and periods.'),
  item('cost-centre-owners','owner','Responsabili de aprobare','Approval owners','Atribuie managerii centrelor de cost și importă responsabilități.','Assign cost-centre managers and import ownership.','assignments'),
  item('delegations','clock','Delegări','Delegations','Gestionează delegările de aprobare cu perioade de valabilitate.','Manage effective-dated approval delegations.'),
  item('settings','database','Master Data','Master data','Nomenclatoare și versiuni cu valabilitate.','Master records and effective-dated versions.'),
  item('imports','import','Importuri și istoric','Imports & history','Import CSV/XLSX, previzualizare și istoric.','CSV/XLSX imports, preview and history.'),
  item('policy-settings','rules','Politici și reguli','Policies & rules','Reguli de câmpuri și politici operaționale.','Field rules and operational policies.'),
  item('finance-settings','settings','Configurare financiară','Finance settings','Monede, cursuri, auto și TVA în pagini dedicate.','Currencies, rates, vehicle and VAT on dedicated pages.'),
  item('finance-currency','currency','Monede și cursuri','Currencies & rates','Politici valutare, cursuri și rotunjire.','Currency policies, rates and rounding.','finance-settings'),
  item('finance-vehicles','vehicle','Deductibilitate auto','Vehicle deductibility','Configurație și perioade de deductibilitate.','Deductibility configuration and effective periods.','finance-settings'),
  item('finance-tax','tax','Politici TVA și aprobare','VAT policies & approval','Ciorne, aprobare independentă și închidere politici.','Drafts, independent approval and policy retirement.','finance-settings'),
  item('erp-settings','posting','Configurare ERP','ERP settings','Parametri ERP versionați.','Versioned ERP parameters.'),
  item('erp-acceptance','audit','Acceptanță Finance și ERP','Finance & ERP acceptance','Dovezi, controale și acceptanță formală.','Evidence, controls and formal acceptance.','erp-settings'),
  item('email-settings','mail','E-mail și notificări','Email & notifications','SMTP, test de livrare și istoricul livrărilor.','SMTP, test delivery and delivery history.'),
  item('notification-rules','bell','Reguli de notificare','Notification rules','Reguli versionate de notificare.','Versioned notification rules.','email-settings'),
  item('jobs','activity','Stare sistem și OCR','System & OCR status','Dependențe, coadă de procesare și metrici reale.','Dependencies, processing queue and measured metrics.'),
  item('ocr-templates','scan','Șabloane OCR furnizori','Supplier OCR layouts','Versiuni de șabloane și documente verificate.','Layout revisions and verified evidence.','jobs'),
]);
const byId = new Map(workspaceEntries.map(entry=>[entry.id,entry]));
export const financeWorkspaceIds = Object.freeze(['finance','finance-suppliers','posting','cards','card-exceptions','finance-overview','audit']);
export const financeSettingsIds = Object.freeze(['finance-currency','finance-vehicles','finance-tax']);
export const administrationGroups = Object.freeze([
  {id:'people',title:['Persoane și aprobare','People & approval'],description:['Accesul angajaților și responsabilitățile de aprobare.','Employee access and approval responsibilities.'],ids:['users','employee-import','assignments','cost-centre-owners','delegations']},
  {id:'configuration',title:['Nomenclatoare și reguli','Master data & rules'],description:['Date de referință, importuri și reguli de completare.','Reference data, imports and entry rules.'],ids:['settings','imports','policy-settings']},
  {id:'finance',title:['Configurare financiară și ERP','Finance & ERP configuration'],description:['Politici fiscale și contabile; separat de operațiunile Finance.','Tax and accounting policy; separate from Finance operations.'],ids:['finance-settings',...financeSettingsIds,'erp-settings','erp-acceptance']},
  {id:'communication',title:['Comunicare și sistem','Communication & system'],description:['Notificări, sănătate sistem și șabloane OCR.','Notifications, system health and OCR layouts.'],ids:['email-settings','notification-rules','jobs','ocr-templates']},
  {id:'controls',title:['Monitorizare și control','Monitoring & control'],description:['Monitorizare organizațională și audit.','Organizational monitoring and audit.'],ids:['finance-overview','audit']},
]);
// Sidebar hubs reuse real routes. These are presentation groups, never
// permission rules. A shared destination has one preferred sidebar hub,
// but can remain linked from another authorized directory.
const navLabel = key => vocabulary.navigation[key];
export const financeHubGroups = Object.freeze([
  {id:'activities',title:navLabel('finance-activities'),ids:['finance']},
  {id:'suppliers',title:navLabel('finance-suppliers'),ids:['finance-suppliers']},
  {id:'cards',title:navLabel('finance-cards'),ids:['cards','card-exceptions']},
  {id:'accounting',title:navLabel('finance-accounting'),ids:['posting']},
  {id:'status',title:navLabel('finance-status'),ids:['finance-overview','audit']},
]);
export const auditorHubGroups = Object.freeze([
  {id:'status',title:navLabel('finance-status'),ids:['finance-overview','audit']},
]);

export function workspaceHub(page,roles) {
  if(!canVisit({page},roles))return null;
  if(financeWorkspaceIds.includes(page)){
    if(canVisit({page:'finance'},roles))return 'finance';
    if(canVisit({page:'administration'},roles))return 'administration';
    if(canVisit({page:'finance-overview'},roles))return 'finance-overview';
  }
  if((page==='administration'||administrationGroups.some(group=>group.ids.includes(page)))&&
     canVisit({page:'administration'},roles))return 'administration';
  return null;
}
export function workspaceHubSections(hub,roles) {
  if(!canVisit({page:hub},roles))return [];
  const groups=hub==='finance'?financeHubGroups:
    hub==='finance-overview'?auditorHubGroups:
    hub==='administration'?administrationGroups.map(group=>({...group,title:navLabel('admin-'+group.id)})):[];
  return groups.map(group=>({...group,entries:accessibleWorkspaceEntries(group.ids,roles)}))
    .filter(group=>group.entries.length>0);
}
// Keep the legacy catalog labels/descriptions for search compatibility.
export function workspaceDestinationLabel(entry) {
  return entry.id==='card-exceptions'?navLabel('card-exceptions'):entry.label;
}

const related = [
  financeWorkspaceIds,
  ['users','employee-import','assignments','cost-centre-owners','delegations'],
  ['settings','imports','policy-settings'],
  ['finance-settings',...financeSettingsIds],
  ['erp-settings','erp-acceptance'],
  ['email-settings','notification-rules'],
  ['jobs','ocr-templates'],
];
export function workspaceEntry(id) { return byId.get(id) || null; }
export function workspaceParent(id) { return byId.get(id)?.parent || id; }
export function accessibleWorkspaceEntries(ids, roles) {
  return ids.flatMap(id=>byId.has(id)&&canVisit({page:id},roles)?[byId.get(id)]:[]);
}
export function relatedWorkspaceEntries(page,roles) {
  // Audit and live status serve multiple roles. Do not present an operational
  // Finance strip to Admin-only or Auditor-only users on those shared routes.
  const group=related.find(ids=>ids.includes(page));
  if(!group || (group===financeWorkspaceIds && !roles.includes('Finance')))return [];
  return accessibleWorkspaceEntries(group,roles);
}
const normalize = value => String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
export function workspaceMatches(entry,query) {
  const searchable=normalize([entry.id,...entry.label,...entry.description].join(' '));
  return normalize(query).split(/\s+/).every(term=>searchable.includes(term));
}
export function workspacePageWindow(rows,requestedPage,size=25) {
  const pageSize=Number.isSafeInteger(size)&&size>0?size:25;
  const pages=Math.max(1,Math.ceil(rows.length/pageSize));
  const page=Math.min(pages-1,Math.max(0,Number.isSafeInteger(requestedPage)?requestedPage:0));
  const start=page*pageSize,end=Math.min(start+pageSize,rows.length);
  return {page,pages,start,end,rows:rows.slice(start,end),total:rows.length};
}
export function workspaceTextMatches(values,query) {
  const searchable=normalize(values.map(value=>String(value??'')).join(' '));
  return normalize(query).split(/\s+/).every(term=>searchable.includes(term));
}
