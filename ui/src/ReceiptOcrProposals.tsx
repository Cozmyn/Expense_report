import { useCallback } from 'react';
import { uiLabel } from './i18n.mjs';
import { ocrFieldLabel } from './OcrLabels';
import type { OcrProposal,OcrProposalLine } from './receiptOcrPresentation.mjs';
export function ReceiptOcrSlot({field,register}:{field:string;register:(field:string,node:HTMLElement|null)=>void}){
  const ref=useCallback((node:HTMLSpanElement|null)=>register(field,node),[register,field]);
  return <span className="lm-ocr-inline-slot" ref={ref}/>;
}
type Props={
  t:(ro:string,en:string)=>string;
  proposal:OcrProposal;
  mapped:boolean;
  batchAllowed:boolean;
  disabled:boolean;
  canConfirm:boolean;
  onConfirm:(field:string,line:OcrProposalLine,index:number)=>void;
  onPreview:(field:string)=>void;
};
export function ReceiptOcrProposal({t,proposal,mapped,batchAllowed,disabled,canConfirm,onConfirm,onPreview}:Props){
  const copy=(key:string)=>uiLabel('receiptReview',key,t);
  const {field,value,sources}=proposal;
  const shown=field==='hasCompanyCui'?(proposal.companyPresent?copy('yes'):value==='false'?copy('no'):value):value;
  return <span className="lm-ocr-inline-proposal" data-ocr-proposal={field} data-batch-safe={batchAllowed}
    onPointerEnter={()=>onPreview(field)} onFocusCapture={()=>onPreview(field)}>
    <span className="lm-ocr-proposal-heading">
      <small>{copy('proposedValue')}</small><strong>{shown}</strong>
      <span className="lm-ocr-proposal-state" data-mapped={mapped}>{copy(mapped?'mapped':'review')}</span>
    </span>
    {!mapped&&!batchAllowed&&<small className="muted">{copy(sources.length?'individualReview':'noMatchingSource')}</small>}
    <span className="lm-ocr-proposal-actions">
      {sources.map(({line,index,value:sourceValue})=><button type="button" className="secondary"
        key={line.page+':'+line.number+':'+index} data-ocr-confirm-field={field}
        data-ocr-source={line.page+':'+line.number+':'+index}
        disabled={disabled||!canConfirm}
        aria-label={copy(mapped?'reconfirm':'confirm')+': '+ocrFieldLabel(field,t)+' — '+shown+' ('+line.page+':'+line.number+')'}
        onClick={()=>onConfirm(field,line,index)}>
        {copy(mapped?'reconfirm':'confirm')} · {line.page}:{line.number}{sources.length>1?' · '+sourceValue:''}
      </button>)}
    </span>
  </span>;
}
export type BatchEntryStatus='pending'|'sending'|'confirmed'|'failed'|'manual'|'notProcessed'|'acceptedReview';
export type BatchProgress={done:number;total:number;stopped:boolean;message?:string;entries:{field:string;page:number;line:number;index:number;value:string;status:BatchEntryStatus}[]};
export function ReceiptOcrBatch({t,proposals,eligible,busy,disabled,progress,onConfirm}:{
  t:(ro:string,en:string)=>string;proposals:OcrProposal[];eligible:OcrProposal[];
  busy:boolean;disabled:boolean;progress:BatchProgress|null;onConfirm:()=>void;
}){
  const copy=(key:string)=>uiLabel('receiptReview',key,t);
  if(!proposals.length&&!progress)return null;
  return <section className="lm-ocr-proposals lm-ocr-batch" aria-label={copy('proposals')} aria-busy={busy}>
    <strong>{copy('batchHeading')}</strong>
    <p className="small muted">{copy('batchHint')}</p>
    <button type="button" className="primary" data-ocr-confirm-all
      disabled={disabled||busy||!eligible.length} onClick={onConfirm}>
      {copy('confirmAll')} ({eligible.length})
    </button>
    {!!eligible.length&&<small>{eligible.map(p=>ocrFieldLabel(p.field,t)).join(' · ')}</small>}
    {progress&&<div className="lm-ocr-batch-result" data-batch-stopped={progress.stopped}>
      <p role="status">{progress.done}/{progress.total} {copy(progress.stopped?'batchStopped':'batchProgress')}</p>
      <strong>{copy('batchResult')}</strong>
      {progress.message&&<p className="issue warning" role="alert">{progress.message}</p>}
      <ul className="lm-ocr-batch-entries" aria-label={copy('batchResult')}>
        {progress.entries.map(item=><li key={item.field} data-batch-field={item.field} data-batch-status={item.status}>
          <span>{ocrFieldLabel(item.field,t)} <small>({item.page}:{item.line})</small></span>
          <strong>{copy('batchStatus_'+item.status)}</strong>
        </li>)}
      </ul>
      <small className="muted">{copy('batchHistorical')}</small>
    </div>}
  </section>;
}
