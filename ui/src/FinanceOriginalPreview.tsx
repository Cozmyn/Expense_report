import { NativeSelect } from './components/ui/select';
import { useState } from 'react';
import { Field } from './Fields';
import DocumentViewer from './DocumentViewer';
import { normalizeRegions } from './documentGeometry.mjs';
type Any=Record<string,any>;

export default function FinanceOriginalPreview({line,report,detail,t}:Any){
  const [sourceId,SourceId]=useState(line.originals[0]?.id || '');
  const source=line.originals.find((o:Any)=>o.id===sourceId) || line.originals[0];
  if(!source) return null;
  const group=detail.sourceGroups?.find((g:Any)=>g.expenseId===line.id && g.bundleId===source.id);
  let regions:any[]=[];
  try{regions=normalizeRegions(JSON.parse(group?.regions || '[]'));}catch{}
  const isAttachment=report.attachments?.some((a:Any)=>a.id===source.id);
  const url=source.url.split('#')[0];
  return <div data-ui-workflow="finance-original">
    {line.originals.length>1 && <Field name={t('Document justificativ','Supporting document')}>
      <NativeSelect value={source.id} onChange={e=>SourceId(e.target.value)}>
        {line.originals.map((o:Any)=><option key={o.id} value={o.id}>{o.name}</option>)}
      </NativeSelect>
    </Field>}
    <DocumentViewer key={source.id} document={{...source,url,id:source.id,reportId:isAttachment?report.id:undefined,
      initialPage:regions[0]?.page || 1,
      previewUrl:isAttachment && source.mime==='image/heic'?'/api/reports/'+report.id+'/documents/'+source.id+'/preview':null}}
      t={t} regions={regions} isolateReceipt={regions.length>0} compact/>
  </div>;
}
