import { useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ArrowUpRight, ArrowLeft, ArrowLeftRight, Building2, FileText, WalletCards, ChartNoAxesCombined, ShieldCheck, Settings, Users, Upload, Network, Clock, Database, ListChecks, Mail, Bell, Activity, ScanLine, Car, Percent, Store, Search, X, type LucideIcon } from 'lucide-react';
import { Input } from '../ui/input';
import { routePath } from '../../routes.mjs';
import { accessibleWorkspaceEntries, administrationGroups, financeSettingsIds, relatedWorkspaceEntries, workspaceMatches, type WorkspaceEntry } from '../../workspaceCatalog.mjs';
type Translate=(ro:string,en:string)=>string;
type Navigation={t:Translate;roles:string[];page:string;onNavigate:(page:string)=>void};
const icons:Record<string,LucideIcon>={ledger:Building2,supplier:Store,posting:FileText,card:WalletCards,chart:ChartNoAxesCombined,audit:ShieldCheck,admin:Settings,users:Users,import:Upload,organization:Network,owner:Building2,clock:Clock,database:Database,rules:ListChecks,settings:Settings,currency:ArrowLeftRight,vehicle:Car,tax:Percent,mail:Mail,bell:Bell,activity:Activity,scan:ScanLine};
export function WorkspaceLink({id,onNavigate,children,className, current}:{
  id:string;onNavigate:(page:string)=>void;children:ReactNode;className?:string;current?:boolean;
}){
  const activate=(event:MouseEvent<HTMLAnchorElement>)=>{
    if(event.defaultPrevented || event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
    event.preventDefault();
    if(!current)onNavigate(id);
  };
  return <a href={routePath({page:id})} className={className} aria-current={current?'page':undefined} onClick={activate}>{children}</a>;
}
function Destination({entry,t,onNavigate}: {entry:WorkspaceEntry;t:Translate;onNavigate:(page:string)=>void}){
  const Icon=icons[entry.icon]||FileText;
  return <WorkspaceLink id={entry.id} onNavigate={onNavigate} className="lm-workspace-destination">
    <span className="lm-workspace-destination-icon"><Icon size={22} aria-hidden="true"/></span>
    <span className="lm-workspace-destination-copy"><strong>{t(...entry.label)}</strong><small>{t(...entry.description)}</small></span>
    <ArrowUpRight size={17} aria-hidden="true" className="lm-workspace-destination-arrow"/>
  </WorkspaceLink>;
}
export function WorkspaceContextNav({t,roles,page,onNavigate}:Navigation){
  const related=relatedWorkspaceEntries(page,roles);
  const admin=roles.includes('Admin')&&(page==='administration'||administrationGroups.some(group=>group.id!=='controls'&&group.ids.includes(page)));
  if(!related.length&&!admin)return null;
  if(page==='administration')return null;
  return <nav className="lm-workspace-context" aria-label={t('Navigare în spațiul de lucru','Workspace navigation')}>
    {admin&&<WorkspaceLink id="administration" onNavigate={onNavigate} className="lm-workspace-context-home">
      <ArrowLeft size={17} aria-hidden="true"/>{t('Centru de administrare','Administration centre')}
    </WorkspaceLink>}
    {related.length>1&&page!=='finance-settings'&&<div className="lm-workspace-context-links">
      {related.map(entry=>{const Icon=icons[entry.icon]||FileText;return <WorkspaceLink key={entry.id} id={entry.id}
        current={page===entry.id} onNavigate={onNavigate} className="lm-workspace-context-link">
        <Icon size={17} aria-hidden="true"/><span>{t(...entry.label)}</span>
      </WorkspaceLink>;})}
    </div>}
  </nav>;
}
export function AdministrationDirectory({t,roles,onNavigate}:Omit<Navigation,'page'>){
  const [query,Query]=useState('');
  const inputRef=useRef<HTMLInputElement>(null);
  const id=useId();
  const groups=administrationGroups.map(group=>({...group,entries:accessibleWorkspaceEntries(group.ids,roles).filter(entry=>workspaceMatches(entry,query))})).filter(group=>group.entries.length>0);
  const count=groups.reduce((sum,group)=>sum+group.entries.length,0);
  return <section className="lm-admin-directory">
    <div className="lm-admin-directory-hero">
      <div>
        <span className="eyebrow">{t('ADMINISTRARE · CENTRU DE LUCRU','ADMINISTRATION · WORK CENTRE')}</span>
        <h1>{t('Centru de administrare','Administration centre')}</h1>
        <p>{t('Alege activitatea pe care vrei să o gestionezi. Configurația, accesul și monitorizarea au pagini distincte.','Choose the task you want to manage. Configuration, access and monitoring have separate pages.')}</p>
      </div>
      <svg className="lm-admin-directory-illustration" aria-hidden="true" focusable="false" viewBox="0 0 180 130" fill="none">
        <rect x="3" y="12" width="174" height="110" rx="25" fill="var(--lm-info-surface)"/>
        <rect x="26" y="20" width="114" height="88" rx="12" fill="var(--lm-surface)" stroke="var(--lm-control-border)" strokeWidth="1.5"/>
        <path d="M26 40h114M48 40v68" stroke="var(--lm-control-border)" strokeWidth="1.5"/>
        <circle cx="36" cy="30" r="2" fill="var(--lm-muted)"/><circle cx="43" cy="30" r="2" fill="var(--lm-muted)"/>
        <rect x="57" y="49" width="32" height="20" rx="5" fill="var(--lm-info-surface)" stroke="var(--lm-info)" strokeOpacity=".6"/>
        <rect x="98" y="49" width="32" height="20" rx="5" fill="var(--lm-accent-surface)" stroke="var(--lm-brand-ink)" strokeOpacity=".6"/>
        <rect x="57" y="78" width="32" height="20" rx="5" fill="var(--lm-accent-surface)" stroke="var(--lm-brand-ink)" strokeOpacity=".6"/>
        <rect x="98" y="78" width="32" height="20" rx="5" fill="var(--lm-surface-subtle)" stroke="var(--lm-control-border)"/>
        <path d="M33 53h8M33 64h8M33 75h8M33 86h8M64 59h18M105 59h18M64 88h18M105 88h18" stroke="var(--lm-muted)" strokeWidth="2" strokeLinecap="round"/>
        <path d="M145 70l21 8v17c0 12-10 20-21 25-11-5-21-13-21-25V78Z" fill="var(--lm-brand-ink)" stroke="var(--lm-surface)" strokeWidth="3" strokeLinejoin="round"/>
        <path d="M136 94l6 6 13-14" stroke="var(--lm-surface)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </div>
    <div className="lm-directory-search">
      <label htmlFor={id}>{t('Caută o activitate de administrare','Find an administration task')}</label>
      <div className="lm-directory-search-row"><Search size={20} aria-hidden="true"/>
        <Input ref={inputRef} id={id} type="search" value={query} placeholder={t('Ex. TVA, utilizatori, notificări…','E.g. VAT, users, notifications…')} onChange={event=>Query(event.target.value)}/>
        {query&&<button className="icon" type="button" aria-label={t('Șterge căutarea','Clear search')} onClick={()=>{Query('');inputRef.current?.focus();}}><X size={20} aria-hidden="true"/></button>}
      </div>
      <p className="small muted" role="status">{count} {t('destinații disponibile','available destinations')}</p>
    </div>
    {groups.length===0&&<div className="panel lm-directory-empty"><Search size={28} aria-hidden="true"/><h2>{t('Nicio activitate găsită','No matching tasks')}</h2><p>{t('Schimbă termenul de căutare sau șterge filtrul.','Change your search or clear the filter.')}</p></div>}
    {groups.map(group=><section className="lm-directory-group" key={group.id} aria-label={t(...group.title)}>
      <div className="lm-directory-group-heading"><h2>{t(...group.title)}</h2><p>{t(...group.description)}</p></div>
      <div className="lm-directory-grid">{group.entries.map(entry=><Destination key={entry.id} entry={entry} t={t} onNavigate={onNavigate}/>)}</div>
    </section>)}
  </section>;
}
export function FinanceSettingsDirectory({t,roles,onNavigate}:Omit<Navigation,'page'>){
  return <section className="lm-finance-settings-directory">
    <div className="page-heading"><div><span className="eyebrow">{t('ADMINISTRARE · FINANCE','ADMINISTRATION · FINANCE')}</span>
      <h1>{t('Configurare financiară','Finance settings')}</h1>
      <p>{t('Alege un domeniu. Reguli globale, versiuni și aprobări independente; acces doar administratorilor.','Choose a domain. Global rules, revisions and independent approvals; administrator access only.')}</p></div></div>
    <div className="lm-directory-grid">{accessibleWorkspaceEntries(financeSettingsIds,roles).map(entry=><Destination key={entry.id} entry={entry} t={t} onNavigate={onNavigate}/>)}</div>
  </section>;
}
