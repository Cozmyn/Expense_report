import type { ComponentProps } from 'react';
import { X } from 'lucide-react';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from './select';
type Props = Omit<ComponentProps<typeof SelectTrigger>,'value'|'onChange'> & {
  value:string; codes:string[]; required?:boolean;
  t:(ro:string,en:string)=>string; onValueChange:(value:string)=>void;
};
export function CurrencyPicker({value,codes,required,t,onValueChange,disabled,...props}:Props){
  return <div className="lm-currency-picker">
    <Select value={value || ''} onValueChange={onValueChange} required={required} disabled={disabled}>
      <SelectTrigger {...props} disabled={disabled} className="lm-currency-trigger" data-value={value} aria-required={required}>
        <SelectValue placeholder={t('Alege moneda','Choose currency')}/>
      </SelectTrigger>
      <SelectContent className="lm-currency-popup" position="popper" align="start">
        {codes.map(code=><SelectItem key={code} value={code}>{code}</SelectItem>)}
      </SelectContent>
    </Select>
    {!!value && <button className="icon lm-currency-clear" type="button" disabled={disabled} title={t('Șterge moneda','Clear currency')} aria-label={t('Șterge moneda','Clear currency')} onClick={()=>onValueChange('')}><X size={15} aria-hidden="true"/></button>}
  </div>;
}
