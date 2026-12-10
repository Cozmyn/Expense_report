import { useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ArrowUpRight, ArrowLeft, ArrowLeftRight, Building2, FileText, WalletCards, ChartNoAxesCombined, ShieldCheck, Settings, Users, Upload, Network, Clock, Database, ListChecks, Mail, Bell, Activity, ScanLine, Car, Percent, Store, Search, X, type LucideIcon } from 'lucide-react';
import { Input } from '../ui/input';
import { routePath } from '../../routes.mjs';
import { navigationMatches } from './workspaceNavigation.mjs';
import { accessibleWorkspaceEntries, financeSettingsIds, relatedWorkspaceEntries, workspaceMatches, workspaceHub, workspaceHubSections, workspaceDestinationLabel, type WorkspaceEntry } from '../../workspaceCatalog.mjs';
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
  return <a href={routePath({page:id})} data-nav-id={id} className={className} aria-current={current?'page':undefined} onClick={activate}>{children}</a>;
}
function Destination({entry,t,onNavigate}: {entry:WorkspaceEntry;t:Translate;onNavigate:(page:string)=>void}){
  const Icon=icons[entry.icon]||FileText;
  return <WorkspaceLink id={entry.id} onNavigate={onNavigate} className="lm-workspace-destination">
    <span className="lm-workspace-destination-icon"><Icon size={22} aria-hidden="true"/></span>
    <span className="lm-workspace-destination-copy"><strong>{t(...workspaceDestinationLabel(entry))}</strong><small>{t(...entry.description)}</small></span>
    <ArrowUpRight size={17} aria-hidden="true" className="lm-workspace-destination-arrow"/>
  </WorkspaceLink>;
}
export function WorkspaceContextNav({t,roles,page,onNavigate}:Navigation){
  if(page==='administration')return null;
  const hub=workspaceHub(page,roles);
  // Finance and Auditor use grouped links on their existing home routes.
  // Keep all destinations visible in page content, with no third click.
  const fullHub=hub==='finance'||hub==='finance-overview';
  const sections=fullHub?workspaceHubSections(hub,roles):[];
  const admin=hub==='administration';
  const related=admin?relatedWorkspaceEntries(page,roles):[];
  const links=(entries:WorkspaceEntry[])=>entries.map(entry=>{
    const Icon=icons[entry.icon]||FileText;
    return <WorkspaceLink key={entry.id} id={entry.id} current={page===entry.id}
      onNavigate={onNavigate} className="lm-workspace-context-link">
      <Icon size={17} aria-hidden="true"/><span>{t(...workspaceDestinationLabel(entry))}</span>
    </WorkspaceLink>;
  });
  if(!fullHub&&!admin)return null;
  return <nav className="lm-workspace-context" aria-label={t('Navigare în spațiul de lucru','Workspace navigation')} data-workspace-hub={hub}>
    {admin&&<WorkspaceLink id="administration" onNavigate={onNavigate} className="lm-workspace-context-home">
      <ArrowLeft size={17} aria-hidden="true"/>{t('Centru de administrare','Administration centre')}
    </WorkspaceLink>}
    {fullHub&&<div className="lm-hub-sections">
      {sections.map(section=><div className="lm-hub-section" key={section.id} role="group" aria-label={t(...section.title)}>
        <span className="lm-hub-section-title" aria-hidden="true">{t(...section.title)}</span>
        <div className="lm-hub-section-links">{links(section.entries)}</div>
      </div>)}
    </div>}
    {admin&&related.length>1&&page!=='finance-settings'&&<div className="lm-workspace-context-links">{links(related)}</div>}
  </nav>;
}

export function AdministrationDirectory({t,roles,onNavigate}:Omit<Navigation,'page'>){
  const [query,Query]=useState('');
  const inputRef=useRef<HTMLInputElement>(null);
  const id=useId();
  const groups=workspaceHubSections('administration',roles).map(group=>({...group,entries:group.entries.filter(entry=>
    workspaceMatches(entry,query)||navigationMatches(entry.id,workspaceDestinationLabel(entry).join(' '),query))})).filter(group=>group.entries.length>0);
  const count=groups.reduce((sum,group)=>sum+group.entries.length,0);
  return <section className="lm-admin-directory">
    <div className="lm-admin-directory-hero">
      <div>
        <span className="eyebrow">{t('ADMINISTRARE · CENTRU DE LUCRU','ADMINISTRATION · WORK CENTRE')}</span>
        <h1>{t('Centru de administrare','Administration centre')}</h1>
        
      </div>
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
      <div className="lm-directory-group-heading"><h2>{t(...group.title)}</h2>{group.description&&<p>{t(...group.description)}</p>}</div>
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
