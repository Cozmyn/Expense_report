import * as React from 'react';
import { Input } from './input';
import { numericTextError, decimalTextPattern, integerTextPattern } from '../../numericText.mjs';
import { translate } from '../../i18n.mjs';

type Props = Omit<React.ComponentPropsWithoutRef<'input'>, 'type' | 'inputMode' | 'pattern'> & { numeric?: boolean; commitOnBlur?: boolean };
export const NumericInput = React.forwardRef<HTMLInputElement, Props>(
  ({ numeric = true, commitOnBlur=false, min, max, step = 1, required, value, defaultValue, onChange, onBlur, ...props }, forwarded) => {
    const node = React.useRef<HTMLInputElement | null>(null);
    const [draft,setDraft] = React.useState<string|null>(null);
    React.useEffect(()=>{setDraft(null);},[value]);
    const setRef = React.useCallback((el: HTMLInputElement | null) => {
      node.current = el;
      if (typeof forwarded === 'function') forwarded(el);
      else if (forwarded) forwarded.current = el;
    }, [forwarded]);
    const integer = String(step) === '1' && (min == null || /^-?\d+$/.test(String(min)));
    const validate = (el: HTMLInputElement) => {
      const error = numeric ? numericTextError(el.value,{min,max,step,required}) : null;
      const message = error === 'format' || error === 'step'
        ? integer ? translate('Introdu un număr întreg.','Enter a whole number.')
          : translate('Introdu un număr valid, folosind punctul pentru zecimale.','Enter a valid number using a decimal point.')
        : error === 'min' ? translate('Valoarea minimă este '+min+'.','Minimum value is '+min+'.')
        : error === 'max' ? translate('Valoarea maximă este '+max+'.','Maximum value is '+max+'.') : '';
      el.setCustomValidity(message);
    };
    React.useLayoutEffect(() => { if(node.current)validate(node.current); },[numeric,value,defaultValue,min,max,step,required,draft]);
    return <Input {...props} ref={setRef} type="text" value={commitOnBlur && draft!==null ? draft : value} defaultValue={defaultValue} required={required}
      inputMode={numeric?(integer?'numeric':'decimal'):undefined}
      pattern={numeric?(integer?integerTextPattern:decimalTextPattern):undefined}
      data-numeric-text={numeric?'true':undefined}
      onChange={event=>{validate(event.currentTarget);if(commitOnBlur)setDraft(event.currentTarget.value);else onChange?.(event);}}
      onBlur={event=>{if(commitOnBlur && draft!==null && event.currentTarget.checkValidity()){
        // Preserve the existing ChangeEvent contract; consumers read the current value synchronously.
        onChange?.(event as unknown as React.ChangeEvent<HTMLInputElement>);setDraft(null);
      }onBlur?.(event);}} />;
  }
);
NumericInput.displayName = 'NumericInput';
