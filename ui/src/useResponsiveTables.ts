import { useEffect } from 'react';
import { translate, uiLabel } from './i18n.mjs';

// Responsive enhancement shared by all authenticated role workspaces. Only
// non-semantic data attributes and equivalent native-table ARIA roles are added;
// no row data, handlers, permissions or financial values are modified.
export function useResponsiveTables(userId: string|undefined, loading:boolean, changePassword:boolean|undefined) {
  useEffect(()=>{
    if(!userId || loading || changePassword)return;
    const root=document.getElementById('lm-main-content');
    if(!root)return;
    let frame=0;
    const observed=new Set<Element>();
    const fineDesktop=window.matchMedia('(min-width: 761px) and (hover: hover) and (pointer: fine)');
    const managedRegions=new Map<HTMLElement,{tab:boolean;role:boolean;label:string|null}>();
    const releaseRegion=(wrapper:HTMLElement)=>{
      const owned=managedRegions.get(wrapper);
      if(!owned)return;
      if(owned.tab&&wrapper.getAttribute('tabindex')==='0')wrapper.removeAttribute('tabindex');
      if(owned.role&&wrapper.getAttribute('role')==='region')wrapper.removeAttribute('role');
      if(owned.label&&wrapper.getAttribute('aria-label')===owned.label)wrapper.removeAttribute('aria-label');
      delete wrapper.dataset.uiScrollRegion;
      managedRegions.delete(wrapper);
    };
    const makeRegion=(wrapper:HTMLElement)=>{
      let owned=managedRegions.get(wrapper);
      if(!owned){
        owned={tab:!wrapper.hasAttribute('tabindex'),role:!wrapper.hasAttribute('role'),label:null};
        if(owned.tab)wrapper.tabIndex=0;
        if(owned.role)wrapper.setAttribute('role','region');
        if(!wrapper.hasAttribute('aria-label')&&!wrapper.hasAttribute('aria-labelledby'))owned.label='';
        managedRegions.set(wrapper,owned);
      }
      if(owned.label!==null){
        const title=wrapper.closest('section')?.querySelector(':scope > h2, :scope > .section-heading h2')?.textContent?.trim();
        const label=uiLabel('tableDensity','scroll',translate)+(title?' — '+title:'');
        owned.label=label;wrapper.setAttribute('aria-label',label);
      }
      wrapper.dataset.uiScrollRegion='true';
    };
    const resize=new ResizeObserver(()=>schedule());
    const apply=()=>{
      frame=0;
      const parents=new Set<Element>();
      const scrollRegions=new Set<HTMLElement>();
      const operational=!!root.closest('[data-table-density]')&&fineDesktop.matches;
      root.querySelectorAll<HTMLTableElement>('table').forEach(table=>{
        const wrapper=table.parentElement;
        if(!wrapper)return;
        parents.add(wrapper);
        const headers=Array.from(table.tHead?.rows[table.tHead.rows.length-1]?.cells||[]);
        const columns=headers.reduce((n,cell)=>n+cell.colSpan,0);
        // Use the border-box width minus borders for operational scroll
        // regions: a scrollbar appearing must not oscillate the stack decision.
        const scrollCandidate=operational&&wrapper.matches('.table-wrap,[data-slot=table-container],.finance-ledger-scroll,.finance-focus-table');
        const style=scrollCandidate?getComputedStyle(wrapper):null;
        const width=style?wrapper.getBoundingClientRect().width-(parseFloat(style.borderLeftWidth)||0)-(parseFloat(style.borderRightWidth)||0):wrapper.clientWidth;
        const stacked=columns>=3 && width>0 && (width<520 || (columns>=6 && width/columns<86));
        table.dataset.fitLayout=stacked?'stacked':'table';
        if(scrollCandidate&&!stacked&&columns>=2)
          scrollRegions.add(wrapper);
        if(!table.hasAttribute('role'))table.setAttribute('role','table');
        const labels=headers.flatMap(cell=>Array(cell.colSpan).fill(cell.textContent?.trim()||cell.getAttribute('aria-label')||''));
        for(const group of Array.from(table.children).filter(el=>['THEAD','TBODY','TFOOT'].includes(el.tagName))){
          if(!group.hasAttribute('role'))group.setAttribute('role','rowgroup');
        }
        for(const row of Array.from(table.rows)){
          if(!row.hasAttribute('role'))row.setAttribute('role','row');
          let index=0;
          for(const cell of Array.from(row.cells)){
            if(!cell.hasAttribute('role'))cell.setAttribute('role',cell.tagName==='TH'?(cell.scope==='row'?'rowheader':'columnheader'):'cell');
            if(cell.tagName==='TD' && cell.colSpan===1 && labels[index])cell.dataset.columnLabel=labels[index];
            else delete cell.dataset.columnLabel;
            index+=cell.colSpan;
          }
        }
      });
      managedRegions.forEach((_,wrapper)=>{if(!scrollRegions.has(wrapper))releaseRegion(wrapper);});
      scrollRegions.forEach(makeRegion);
      observed.forEach(el=>{if(!parents.has(el)){resize.unobserve(el);observed.delete(el);}});
      parents.forEach(el=>{if(!observed.has(el)){observed.add(el);resize.observe(el);}});
    };
    function schedule(){if(!frame)frame=requestAnimationFrame(apply);}
    const mutations=new MutationObserver(schedule);
    mutations.observe(root,{childList:true,subtree:true,characterData:true});
    resize.observe(root);
    fineDesktop.addEventListener('change',schedule);
    schedule();
    return()=>{mutations.disconnect();resize.disconnect();fineDesktop.removeEventListener('change',schedule);if(frame)cancelAnimationFrame(frame);managedRegions.forEach((_,wrapper)=>releaseRegion(wrapper));};
  },[userId,loading,changePassword]);
}
