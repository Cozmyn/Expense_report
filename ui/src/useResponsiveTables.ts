import { useEffect } from 'react';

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
    const resize=new ResizeObserver(()=>schedule());
    const apply=()=>{
      frame=0;
      const parents=new Set<Element>();
      root.querySelectorAll<HTMLTableElement>('table').forEach(table=>{
        const wrapper=table.parentElement;
        if(!wrapper)return;
        parents.add(wrapper);
        const headers=Array.from(table.tHead?.rows[table.tHead.rows.length-1]?.cells||[]);
        const columns=headers.reduce((n,cell)=>n+cell.colSpan,0);
        const width=wrapper.clientWidth;
        const stacked=columns>=3 && width>0 && (width<520 || (columns>=6 && width/columns<86));
        table.dataset.fitLayout=stacked?'stacked':'table';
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
      observed.forEach(el=>{if(!parents.has(el)){resize.unobserve(el);observed.delete(el);}});
      parents.forEach(el=>{if(!observed.has(el)){observed.add(el);resize.observe(el);}});
    };
    function schedule(){if(!frame)frame=requestAnimationFrame(apply);}
    const mutations=new MutationObserver(schedule);
    mutations.observe(root,{childList:true,subtree:true,characterData:true});
    resize.observe(root);
    schedule();
    return()=>{mutations.disconnect();resize.disconnect();if(frame)cancelAnimationFrame(frame);};
  },[userId,loading,changePassword]);
}
