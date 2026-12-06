import { canVisit } from '../../routes.mjs';
import { workspaceEntries } from '../../workspaceCatalog.mjs';

// Mechanical extraction of the old sidebar. This preparatory PR does not
// change any label, icon, order, group, search threshold or destination.
// A later reviewed UI PR can group roots differently without changing the
// complete authorized destination set.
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
const rootGroups = Object.freeze([
  {
    "title": [
      "Zilnic",
      "Everyday tasks"
    ],
    "ids": [
      "dashboard",
      "reports",
      "approvals",
      "finance",
      "finance-suppliers",
      "cards"
    ]
  },
  {
    "title": [
      "Analiză și control",
      "Insights & controls"
    ],
    "ids": [
      "finance-overview",
      "reporting",
      "posting",
      "audit"
    ]
  },
  {
    "title": [
      "Administrare",
      "Administration"
    ],
    "ids": [
      "administration",
      "settings",
      "imports",
      "users",
      "assignments",
      "delegations"
    ]
  },
  {
    "title": [
      "Reguli și sistem",
      "Rules & system"
    ],
    "ids": [
      "email-settings",
      "finance-settings",
      "erp-settings",
      "policy-settings",
      "jobs"
    ]
  },
  {
    "title": [
      "Contul meu",
      "My account"
    ],
    "ids": [
      "profile"
    ]
  }
]);
export function buildNavigation(roles) {
  const roots = rootEntries.filter(entry => canVisit({page:entry.id},roles));
  const children = workspaceEntries.filter(entry =>
    entry.parent!==entry.id && canVisit({page:entry.id},roles));
  return {
    roots,
    groups: rootGroups.map(group=>({title:group.title,ids:group.ids})),
    children,
    destinations: [...roots.map(entry=>entry.id),...children.map(entry=>entry.id)],
    searchEnabled: roots.length >= 7,
  };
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
