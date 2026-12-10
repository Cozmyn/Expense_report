import { Receipt, Tag, WalletCards, Building2, ShieldCheck, ScanText, FileText, Save } from 'lucide-react';
import type { ReceiptZone } from '../../receiptWorkbench.mjs';

type Translate = (ro:string,en:string)=>string;
const icons = {details:Receipt, category:Tag, description:WalletCards, allocation:Building2,
  finance:ShieldCheck, ocr:ScanText, original:FileText, save:Save};
const names: Record<ReceiptZone,[string,string]> = {
  details:['Date','Details'],
  category:['Cheltuială','Expense'],
  description:['Justificare / TVA','Description / VAT'],
  allocation:['Alocare','Allocation'],
  finance:['Finance','Finance'],
  ocr:['Text OCR','OCR text'],
  original:['Original','Original'],
  save:['Salvare','Save'],
};

// A jump menu, not a wizard or a new form. It never unmounts inputs and
// doesn't mark any stage completed. Error counts come from the existing
// validation only after a failed save.
export function ReceiptWorkbenchNavigator({ t, zones, current, issues, onJump }: {
  t:Translate; zones:readonly ReceiptZone[]; current:ReceiptZone;
  issues:Record<ReceiptZone,number> | null; onJump:(zone:ReceiptZone)=>void;
}) {
  return <nav className="lm-receipt-navigator" aria-label={t('Navigare în bon','Receipt navigation')} tabIndex={-1}>
    <div className="lm-receipt-nav-label"><strong>{t('Navigare rapidă','Quick navigation')}</strong><small>{t('Toate câmpurile rămân disponibile.','All fields remain available.')}</small></div>
    <div className="lm-receipt-nav-links">
      {zones.map(zone=>{
        const Icon=icons[zone]; const count=issues?.[zone]??0;
        return <button key={zone} type="button" className="lm-receipt-nav-link"
          data-receipt-nav={zone} aria-current={current===zone?'location':undefined}
          aria-label={t('Mergi la','Go to')+': '+t(...names[zone])+(count?' · '+count+' '+t('câmpuri de verificat','fields to check'):'')}
          onClick={()=>onJump(zone)}>
          <Icon size={18} aria-hidden="true"/>
          <span>{t(...names[zone])}</span>
          {count>0&&<span className="lm-receipt-nav-issue" aria-hidden="true">{count}</span>}
        </button>;
      })}
    </div>
  </nav>;
}
