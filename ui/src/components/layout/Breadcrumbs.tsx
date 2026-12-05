import type { ReactNode } from 'react';

// Keep the original breadcrumb text and mobile menu button contract.
export function Breadcrumbs({ children }: { children: ReactNode }) {
  return <div className="breadcrumb lm-breadcrumb tw:min-w-0">{children}</div>;
}


import { routePath } from '../../routes.mjs';
import { uiLabel, type Translate } from '../../i18n.mjs';
type Crumb={id:string|null;label:[string,string]};

// Links preserve the existing P() navigation and modifier-click behavior.
// A breadcrumb's last item denotes the current page; never duplicate a
// sidebar destination with hidden or synthetic controls.
export function BreadcrumbTrail({items,t,onNavigate}:{
  items:Crumb[];t:Translate;onNavigate:(page:string)=>void;
}){
  return <nav className="lm-breadcrumb-trail" aria-label={uiLabel('navigation','breadcrumb',t)}>
    <ol>{items.map((item,index)=>{
      const current=index===items.length-1;
      const label=t(...item.label);
      return <li key={index}>
        {index>0&&<span className="lm-breadcrumb-divider" aria-hidden="true">/</span>}
        {current?<strong aria-current="page">{label}</strong>:
          item.id?<a href={routePath({page:item.id})} onClick={event=>{
            if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
            event.preventDefault();
            onNavigate(item.id!);
          }}>{label}</a>:<span>{label}</span>}
      </li>;
    })}</ol>
  </nav>;
}
