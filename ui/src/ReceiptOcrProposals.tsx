import { uiLabel } from './i18n.mjs';
import { ocrFieldLabel } from './OcrLabels';
import type { OcrProposal, OcrProposalLine } from './receiptOcrPresentation.mjs';
type Props={
  t:(ro:string,en:string)=>string;
  proposals:OcrProposal[];
  mapped:(field:string)=>boolean;
  disabled:boolean;
  canConfirm:boolean;
  busy:boolean;
  onConfirm:(field:string,line:OcrProposalLine,index:number)=>void;
  onCorrect:(field:string)=>void;
  onOpenSource:(field:string)=>void;
};
export function ReceiptOcrProposals({t,proposals,mapped,disabled,canConfirm,busy,onConfirm,onCorrect,onOpenSource}:Props){
  const copy=(key:string)=>uiLabel('receiptReview',key,t);
  if(!proposals.length)return null;
  return <section className="lm-ocr-proposals" aria-label={copy('proposals')} aria-busy={busy}>
    <h3>{copy('proposals')}</h3>
    <p className="small muted">{copy('proposalHint')}</p>
    <ul className="lm-ocr-proposal-list">
      {proposals.map(proposal=>{
        const {field,value,sources}=proposal;
        const confirmed=mapped(field);
        const shown=field==='hasCompanyCui'
          ?(proposal.companyPresent?copy('yes'):value==='false'?copy('no'):value):value;
        return <li key={field} data-ocr-proposal={field}>
          <div className="lm-ocr-proposal-heading">
            <span>{ocrFieldLabel(field,t)}</span>
            <strong>{shown}</strong>
            <span className="lm-ocr-proposal-state" data-mapped={confirmed}>{copy(confirmed?'mapped':'review')}</span>
          </div>
          <div className="lm-ocr-proposal-actions">
            {sources.map(({line,index})=><button type="button" className="secondary"
              key={line.page+':'+line.number+':'+index} data-ocr-confirm-field={field}
              data-ocr-source={line.page+':'+line.number+':'+index}
              disabled={disabled||!canConfirm}
              aria-label={copy(confirmed?'reconfirm':'confirm')+': '+ocrFieldLabel(field,t)+' — '+shown+' ('+line.page+':'+line.number+')'}
              onClick={()=>onConfirm(field,line,index)}>
              {copy(confirmed?'reconfirm':'confirm')}{sources.length>1?' · '+line.page+':'+line.number:''}
            </button>)}
            <button type="button" className="text-button" disabled={disabled}
              onClick={()=>onCorrect(field)}>{copy('correct')}</button>
            <button type="button" className="text-button" disabled={disabled}
              onClick={()=>onOpenSource(field)}>{copy('source')}</button>
          </div>
        </li>;
      })}
    </ul>
  </section>;
}
