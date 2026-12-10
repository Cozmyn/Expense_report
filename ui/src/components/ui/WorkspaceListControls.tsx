import { useId, useRef } from 'react';
import { Search, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { Input } from './input';
type T=(ro:string,en:string)=>string;
export type WindowInfo={page:number;pages:number;start:number;end:number;total:number};
export function WorkspaceSearch({t,label,value,onChange,disabled=false}:{
  t:T;label:string;value:string;onChange:(value:string)=>void;disabled?:boolean;
}){
  const id=useId(), ref=useRef<HTMLInputElement>(null);
  return <div className="lm-operation-search">
    <label htmlFor={id}>{label}</label>
    <div className="lm-operation-search-input">
      <Search size={18} aria-hidden="true"/>
      <Input id={id} ref={ref} type="search" value={value} onChange={event=>onChange(event.target.value)} disabled={disabled}/>
      {value&&<button type="button" className="icon" disabled={disabled} aria-label={t('Șterge căutarea','Clear search')} onClick={()=>{onChange('');ref.current?.focus();}}><X size={18} aria-hidden="true"/></button>}
    </div>
  </div>;
}
export function WorkspacePager({t,window:info,label,onPage,disabled=false}:{
  t:T;window:WindowInfo;label:string;onPage:(page:number)=>void;disabled?:boolean;
}){
  const status=useRef<HTMLSpanElement>(null);
  const go=(page:number)=>{onPage(page);status.current?.focus({preventScroll:true});};
  return <div className="lm-operation-pager">
    <span ref={status} role="status" tabIndex={-1}>{info.total?info.start+1:0}–{info.end} {t('din','of')} {info.total} · {label}</span>
    {info.pages>1&&<nav aria-label={label+' · '+t('Paginare','Pagination')} className="lm-operation-page-buttons">
      <button type="button" className="secondary" disabled={disabled||info.page===0} onClick={()=>go(info.page-1)} aria-label={t('Pagina anterioară','Previous page')}><ChevronLeft size={18} aria-hidden="true"/></button>
      <span>{info.page+1} / {info.pages}</span>
      <button type="button" className="secondary" disabled={disabled||info.page+1>=info.pages} onClick={()=>go(info.page+1)} aria-label={t('Pagina următoare','Next page')}><ChevronRight size={18} aria-hidden="true"/></button>
    </nav>}
  </div>;
}
