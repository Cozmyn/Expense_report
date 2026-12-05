import { BookOpen, ChevronDown, Info } from 'lucide-react';
import { pageGuide } from '../../pageGuides.mjs';
import { WorkspaceArtwork } from '../ui/WorkspaceArtwork';

type T=(ro:string,en:string)=>string;
export function WorkspaceGuide({page,t}:{page:string;t:T}){
  const guide=pageGuide(page);
  if(!guide)return null;
  return <details className="lm-page-guide" data-guide-page={page}>
    <summary><BookOpen size={18} aria-hidden="true"/><span>{t('Ghid pentru această pagină','Guide to this page')}</span><ChevronDown className="lm-page-guide-chevron" size={18} aria-hidden="true"/></summary>
    <div className="lm-page-guide-content">
      <WorkspaceArtwork kind={guide.art}/>
      <div className="lm-page-guide-copy">
        <p className="lm-page-guide-goal">{t(...guide.goal)}</p>
        <ol>{guide.steps.map((step,i)=><li key={i}><span>{t(...step)}</span></li>)}</ol>
        {guide.note&&<p className="lm-page-guide-note"><Info size={17} aria-hidden="true"/><span>{t(...guide.note)}</span></p>}
      </div>
    </div>
  </details>;
}
