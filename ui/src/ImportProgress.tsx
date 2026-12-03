import { Download, FileCheck2, CheckCircle2 } from 'lucide-react';
type T=(ro:string,en:string)=>string;
export function ImportProgress({step,t}:{step:number,t:T}){
  const steps=[{icon:Download,label:t('Șablon','Template')},{icon:FileCheck2,label:t('Verificare','Review')},{icon:CheckCircle2,label:t('Confirmare','Confirm')}];
  return <ol className="import-progress" aria-label={t('Etapele importului','Import stages')}>
    {steps.map(({icon:Icon,label},i)=><li key={i} data-progress={i<step?'done':i===step?'current':'pending'} aria-current={i===step?'step':undefined}><span className="workflow-icon"><Icon size={18} aria-hidden="true"/></span><span>{i+1}. {label}</span>{i<step&&<CheckCircle2 size={16} aria-hidden="true"/>}</li>)}
  </ol>;
}
