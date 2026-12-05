import type { ArtKind } from '../../pageGuides.mjs';

// Original AI-assisted vector illustrations authored for Decont.
// Decorative only: abstract UI marks, no financial values, personal data,
// real receipts, company logos, generated claims or external assets.
export function WorkspaceArtwork({kind,className=''}:{kind:ArtKind;className?:string}){
  const tone=kind==='approval'?'review':kind==='finance'||kind==='analysis'?'info':kind==='operations'?'warning':'success';
  const ink='var(--lm-'+tone+')',wash='var(--lm-'+tone+'-surface)';
  const surface='var(--lm-surface)',border='var(--lm-control-border)',muted='var(--lm-muted)';
  const check=(x:number,y:number)=><g transform={'translate('+x+' '+y+')'}><circle r="13" fill={ink} stroke={surface} strokeWidth="2"/><path d="M-5 0l3.5 4 7.5-9" stroke={surface} strokeWidth="2.7" fill="none" strokeLinecap="round" strokeLinejoin="round"/></g>;
  const lines=(x:number,y:number,width=39)=><g transform={'translate('+x+' '+y+')'} stroke={muted} strokeWidth="2.2" strokeLinecap="round" opacity=".72"><path d={'M0 0h'+width}/><path d={'M0 9h'+(width-11)}/><path d={'M0 18h'+width}/></g>;
  const sparkles=<g fill="none" stroke={ink} strokeWidth="1.8" strokeLinecap="round" opacity=".7"><path d="M23 27v10M18 32h10M153 20v14M146 27h14M159 93v10M154 98h10"/></g>;
  return <svg className={'lm-workspace-art '+className} viewBox="0 0 180 120" fill="none" aria-hidden="true" focusable="false">
    <rect x="5" y="12" width="170" height="103" rx="28" fill={wash}/>
    <ellipse cx="93" cy="105" rx="58" ry="5" fill={ink} opacity=".10"/>
    {sparkles}
    {(kind==='receipt'||kind==='overview')&&<g>
      <rect x="42" y="17" width="70" height="80" rx="9" transform="rotate(-8 42 17)" fill={surface} stroke={border} strokeWidth="1.5"/>
      <path d="M64 11h44l16 16v70l-8-4-7 4-7-4-7 4-7-4-7 4-8-4-9 4z" fill={surface} stroke={ink} strokeWidth="1.6" strokeLinejoin="round"/>
      <path d="M108 11v16h16" stroke={ink} strokeWidth="1.6" strokeLinejoin="round"/>
      <rect x="76" y="35" width="34" height="7" rx="3" fill={wash}/>{lines(76,51,35)}
      {kind==='receipt'?<g stroke={ink} strokeWidth="2.4" strokeLinecap="round"><path d="M52 39V30h9m65 0h9v9m0 39v9h-9m-65 0h-9v-9M51 62h85"/></g>:<g fill={ink}><rect x="36" y="67" width="14" height="18" rx="3" opacity=".45"/><rect x="36" y="49" width="14" height="14" rx="3" opacity=".8"/></g>}
      {check(132,91)}
    </g>}
    {kind==='approval'&&<g>
      <rect x="34" y="28" width="80" height="69" rx="10" transform="rotate(-9 34 28)" fill={surface} stroke={border} strokeWidth="1.5"/>
      <rect x="53" y="15" width="76" height="83" rx="10" fill={surface} stroke={ink} strokeWidth="1.5"/>
      {[32,53,74].map(y=><g key={y}><rect x="64" y={y} width="12" height="12" rx="4" fill={wash}/><path d={'M67 '+(y+6)+'l2 2 4-5'} stroke={ink} strokeWidth="1.6" strokeLinecap="round"/><path d={'M84 '+(y+6)+'h30'} stroke={muted} strokeWidth="2.3" strokeLinecap="round"/></g>)}
      {check(130,92)}
    </g>}
    {(kind==='finance'||kind==='analysis')&&<g>
      <rect x="24" y="20" width="131" height="78" rx="11" fill={surface} stroke={border} strokeWidth="1.5"/>
      <path d="M24 39h131" stroke={border} strokeOpacity=".75"/>
      <circle cx="35" cy="29" r="2" fill={ink}/><circle cx="42" cy="29" r="2" fill={muted} opacity=".5"/>
      <path d="M37 85h57" stroke={border}/>
      <rect x="40" y="70" width="12" height="15" rx="3" fill={ink} opacity=".35"/>
      <rect x="58" y="57" width="12" height="28" rx="3" fill={ink} opacity=".66"/>
      <rect x="76" y="46" width="12" height="39" rx="3" fill={ink}/>
      <circle cx="123" cy="62" r="17" stroke={wash} strokeWidth="9"/><path d="M123 45a17 17 0 1 1-17 17" stroke={ink} strokeWidth="9" strokeLinecap="round"/>
      <path d="M104 89h38" stroke={muted} strokeWidth="2" strokeLinecap="round" opacity=".65"/>
      {kind==='finance'&&check(150,91)}
    </g>}
    {kind==='admin'&&<g>
      <rect x="28" y="17" width="122" height="85" rx="11" fill={surface} stroke={border} strokeWidth="1.5"/>
      <path d="M28 34h122M50 34v68" stroke={border}/>
      {[43,63,83].map(y=><path key={y} d={'M35 '+y+'h8'} stroke={muted} strokeWidth="2.5" strokeLinecap="round"/>)}
      {[0,1,2,3].map(i=><g key={i} transform={'translate('+(60+i%2*43)+' '+(43+Math.floor(i/2)*27)+')'}><rect width="34" height="21" rx="5" fill={i%2===0?wash:'var(--lm-info-surface)'}/><path d="M7 10h20" stroke={i%2===0?ink:'var(--lm-info)'} strokeWidth="2" strokeLinecap="round"/></g>)}
      {check(151,94)}
    </g>}
    {kind==='operations'&&<g>
      {[0,1,2].map(i=><g key={i} transform={'translate(37 '+(17+i*27)+')'}><rect width="104" height="22" rx="7" fill={surface} stroke={border} strokeWidth="1.3"/><circle cx="12" cy="11" r="4" fill={i===2?ink:'var(--lm-success)'}/><path d="M24 11h45m7 0h15" stroke={muted} strokeWidth="2" strokeLinecap="round"/></g>)}
      <circle cx="140" cy="88" r="22" fill={wash} stroke={ink} strokeWidth="1.5"/>
      <path d="M124 89h7l4-9 6 16 6-10h9" stroke={ink} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
    </g>}
    {kind==='security'&&<g>
      <rect x="28" y="23" width="123" height="75" rx="13" fill={surface} stroke={border} strokeWidth="1.5"/>
      <circle cx="54" cy="49" r="12" fill={wash}/><circle cx="54" cy="46" r="4.5" fill={ink}/><path d="M45 56c0-7 18-7 18 0" fill={ink}/>{lines(76,42,49)}
      <path d="M39 79h84" stroke={border} strokeWidth="2" strokeLinecap="round"/>
      <path d="M134 61l20 7v15c0 12-10 20-20 25-10-5-20-13-20-25V68z" fill={ink} stroke={surface} strokeWidth="2"/>
      <path d="M127 83v-4a7 7 0 0 1 14 0v4" stroke={surface} strokeWidth="2.2"/><rect x="125" y="82" width="18" height="13" rx="3" fill={surface}/>
      <circle cx="134" cy="88" r="2" fill={ink}/>
    </g>}
  </svg>;
}
