import { canVisit } from '../../routes.mjs';
import { workspaceEntries, workspaceEntry, workspaceHub, workspaceDestinationLabel } from '../../workspaceCatalog.mjs';
import { vocabulary } from '../../i18n.mjs';

// Original sidebar registry retained as the complete destination and search
// reference. Only the displayed root list is grouped into real-route hubs.
const rootEntries = Object.freeze([
  {
    "id": "dashboard",
    "icon": "LayoutDashboard",
    "label": [
      "Privire de ansamblu",
      "Overview"
    ]
  },
  {
    "id": "reports",
    "icon": "Receipt",
    "label": [
      "Deconturi",
      "Expense reports"
    ]
  },
  {
    "id": "reporting",
    "icon": "FileText",
    "label": [
      "Raportare",
      "Reporting"
    ]
  },
  {
    "id": "profile",
    "icon": "Users",
    "label": [
      "Profilul meu",
      "My profile"
    ]
  },
  {
    "id": "approvals",
    "icon": "CheckCheck",
    "label": [
      "Aprobări",
      "Approvals"
    ]
  },
  {
    "id": "finance-overview",
    "icon": "LayoutDashboard",
    "label": [
      "Finance · Status live",
      "Finance · Live status"
    ]
  },
  {
    "id": "finance",
    "icon": "Building2",
    "label": [
      "Finance",
      "Finance"
    ]
  },
  {
    "id": "finance-suppliers",
    "icon": "Database",
    "label": [
      "Furnizori și conturi ERP",
      "Suppliers & ERP accounts"
    ]
  },
  {
    "id": "posting",
    "icon": "FileText",
    "label": [
      "Situație contabilă",
      "Accounting overview"
    ]
  },
  {
    "id": "cards",
    "icon": "WalletCards",
    "label": [
      "Carduri și tranzacții",
      "Cards & transactions"
    ]
  },
  {
    "id": "administration",
    "icon": "Settings",
    "label": [
      "Centru de administrare",
      "Administration centre"
    ]
  },
  {
    "id": "settings",
    "icon": "Database",
    "label": [
      "Master Data",
      "Master data"
    ]
  },
  {
    "id": "imports",
    "icon": "FileUp",
    "label": [
      "Importuri și istoric",
      "Imports & history"
    ]
  },
  {
    "id": "users",
    "icon": "Users",
    "label": [
      "Utilizatori și acces",
      "Users & access"
    ]
  },
  {
    "id": "assignments",
    "icon": "Network",
    "label": [
      "Structură organizațională",
      "Organization structure"
    ]
  },
  {
    "id": "delegations",
    "icon": "Clock",
    "label": [
      "Delegări",
      "Delegations"
    ]
  },
  {
    "id": "email-settings",
    "icon": "Mail",
    "label": [
      "E-mail și notificări",
      "Email & notifications"
    ]
  },
  {
    "id": "finance-settings",
    "icon": "Settings",
    "label": [
      "Configurare financiară",
      "Finance settings"
    ]
  },
  {
    "id": "erp-settings",
    "icon": "FileCog",
    "label": [
      "Configurare ERP",
      "ERP settings"
    ]
  },
  {
    "id": "policy-settings",
    "icon": "SlidersHorizontal",
    "label": [
      "Politici și reguli",
      "Policies & rules"
    ]
  },
  {
    "id": "jobs",
    "icon": "Activity",
    "label": [
      "Stare sistem și OCR",
      "System & OCR status"
    ]
  },
  {
    "id": "audit",
    "icon": "ShieldCheck",
    "label": [
      "Jurnal de audit",
      "Audit log"
    ]
  }
]);
const navLabel=key=>vocabulary.navigation[key];
const rootGroups = Object.freeze([
  {title:navLabel('group-everyday'),ids:['dashboard','reports','approvals']},
  {title:navLabel('group-insights'),ids:['reporting']},
  {title:navLabel('group-workspaces'),ids:['finance','administration','finance-overview']},
  {title:navLabel('group-account'),ids:['profile']},
]);
function hubLabel(entry) {
  return ['administration','finance-overview'].includes(entry.id)?navLabel(entry.id):entry.label;
}
export function buildNavigation(roles) {
  // Retain every original permitted route and its previous label in the
  // searchable registry. Reducing the rail must not reduce quick access.
  const legacyRoots = rootEntries.filter(entry => canVisit({page:entry.id},roles));
  const dedicated = workspaceEntries.filter(entry =>
    entry.parent!==entry.id && canVisit({page:entry.id},roles));
  const allEntries = [
    ...legacyRoots.map(entry=>({...entry,searchLabel:[...entry.label,...hubLabel(entry)].join(' ')})),
    ...dedicated.map(entry=>({id:entry.id,icon:'ArrowUpRight',
      label:workspaceDestinationLabel(entry),searchLabel:[...entry.label,...workspaceDestinationLabel(entry),...(vocabulary.navigationSearchAliases[entry.id]||[])].join(' ')})),
  ];
  const roots = legacyRoots.filter(entry=>{
    const hub=workspaceHub(entry.id,roles);
    return !hub||hub===entry.id;
  }).map(entry=>({...entry,label:hubLabel(entry)}));
  const rootIds=new Set(roots.map(entry=>entry.id));
  const children=workspaceEntries.filter(entry=>
    !rootIds.has(entry.id)&&canVisit({page:entry.id},roles));
  return {
    roots,
    groups:rootGroups.map(group=>({title:group.title,ids:group.ids})),
    children,
    allEntries,
    destinations:allEntries.map(entry=>entry.id),
    legacyRootCount:legacyRoots.length,
    // Preserve the previous availability of search even when the sidebar
    // becomes shorter. Search still returns a single real destination.
    searchEnabled:legacyRoots.length>=7,
  };
}
export function searchNavigation(model,query) {
  if(!String(query??'').trim())return [];
  return model.allEntries.filter(entry=>
    navigationMatches(entry.id,entry.searchLabel+' '+entry.label.join(' '),query));
}
export function navigationActiveRoot(page,roles,workspace) {
  if(page==='detail')return workspace==='finance'&&canVisit({page:'finance'},roles)?'finance':'reports';
  return workspaceHub(page,roles)||page;
}
export function navigationPageLabel(page) {
  const special=navLabel('page-'+page);
  if(special)return special;
  const entry=workspaceEntry(page);
  return entry?workspaceDestinationLabel(entry):rootEntries.find(entry=>entry.id===page)?.label||navLabel('workspace');
}
export function navigationTrail(page,roles,workspace,reportNumber) {
  const active=navigationActiveRoot(page,roles,workspace);
  const title=page==='detail'&&reportNumber?[reportNumber,reportNumber]:navigationPageLabel(page);
  const root=buildNavigation(roles).roots.find(entry=>entry.id===active);
  const parts=[{id:null,label:navLabel('workspace')}];
  if(root&&active!==page)parts.push({id:root.id,label:root.label});
  parts.push({id:null,label:title});
  return parts;
}

// Presentation only. Callers must supply the already authorized navigation.
// Search never queries an API, changes routes, or adds permissions.
function normalize(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}
export function navigationMatches(id, label, query) {
  const searchable = normalize(id + ' ' + label);
  return normalize(query).split(/\s+/).every(term => searchable.includes(term));
}
// Cap quick access at four destinations, while retaining every authorized
// destination in the sidebar. Combined roles use the same available ID set.
const priority = Object.freeze(['finance', 'finance-overview', 'jobs', 'audit', 'users', 'posting', 'settings']);
export function workspaceShortcutIds(availableIds) {
  const available = new Set(availableIds);
  return priority.filter(id => available.has(id)).slice(0, 4);
}
