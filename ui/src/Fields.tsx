import React from 'react';
import { Label } from './components/ui/label';
import { translate } from './i18n.mjs';
import { readRoute } from './routes.mjs';
import { nativeFieldMessage } from './formValidation.mjs';

export type FieldIssue={key:string;message:string};
// Scope errors to the active editor, never another matching field in a list.
export function validateFields(root:HTMLElement|null,issues:FieldIssue[]):boolean {
  const errors=issues.filter(issue=>!!issue.message);
  if(!errors.length)return true;
  if(!root)return false;
  let first:HTMLElement|null=null;
  for(const issue of errors){
    const wrapper=Array.from(root.querySelectorAll<HTMLElement>('[data-validation-key]')).find(el=>el.dataset.validationKey===issue.key);
    if(!wrapper)continue;
    wrapper.dispatchEvent(new CustomEvent('decont:field-error',{detail:issue.message}));
    first??=wrapper.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)');
  }
  first?.focus({preventScroll:true});first?.scrollIntoView({block:'center',behavior:'instant'});
  return false;
}
type Control=HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;
export function Field({name,children,note,action,validationKey}:{
  name:string;children:React.ReactNode;note?:string;action?:React.ReactNode;validationKey?:string;
}){
  const id=React.useId(),wrapper=React.useRef<HTMLDivElement>(null);
  const [message,Message]=React.useState('');
  // Preserve the receipt/report editor's existing validation and OCR controls.
  const standard=readRoute(window.location.pathname).page!=='detail';
  React.useEffect(()=>{
    const node=wrapper.current;
    const receive=(event:Event)=>Message(String((event as CustomEvent).detail||''));
    node?.addEventListener('decont:field-error',receive);
    return()=>node?.removeEventListener('decont:field-error',receive);
  },[]);
  const control=React.isValidElement(children)?children as React.ReactElement<any>:null;
  const described=[control?.props['aria-describedby'],note?id+'-note':null,message?id+'-error':null].filter(Boolean).join(' ')||undefined;
  const clear=()=>{if(message)Message('');};
  return <div ref={wrapper} className={'field'+(message?' lm-field-invalid':'')} data-ui-field="" data-validation-key={validationKey}
    onInvalidCapture={event=>{
      if(!standard)return;
      const target=event.target as Control;
      if(!target.validity)return;
      event.preventDefault();
      Message(nativeFieldMessage(target.validity,target as HTMLInputElement,name,translate));
      const first=target.form?.querySelector(':invalid:not(fieldset)');
      if(!first||first===target){target.focus({preventScroll:true});target.scrollIntoView({block:'center',behavior:'instant'});}
    }}
    onInputCapture={clear} onChangeCapture={clear}>
    <div className="field-label-row"><Label htmlFor={id}>{name}</Label>{action}</div>
    {control?React.cloneElement(control,{id,'aria-describedby':described,'aria-invalid':message?true:control.props['aria-invalid']}):children}
    {note&&<small id={id+'-note'}>{note}</small>}
    {message&&<small className="lm-field-error" id={id+'-error'} role="alert">{message}</small>}
  </div>;
}
