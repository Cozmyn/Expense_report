// UI-only matching of existing evidence. Never parse new values from raw OCR,
// change API indexes, round money, infer company-CUI absence or apply a value.
import { compare } from './decimal.mjs';
import { correctionIssue, ocrReceiptCui } from './ocrCorrection.mjs';

function moneyToken(value,currency){
  const text=String(value??'').trim();
  if(text.length>64)return null;
  // A single decimal separator with one/two digits, or unambiguous groups
  // separated by spaces. 1,234 / 1.234 and mixed separators are NOT guessed.
  const m=/^([+-]?(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d{1,2})?)(?:[ \u00a0\u202f]*([A-Z]{3}))?$/i.exec(text);
  if(!m||(m[2]&&(!/^[A-Z]{3}$/i.test(currency||'')||m[2].toUpperCase()!==currency.toUpperCase())))return null;
  return m[1].replace(/[ \u00a0\u202f]/g,'').replace(/^\+/,'').replace(',','.');
}
function dateToken(value){
  const text=String(value??'').trim().replace(/[ \u00a0\u202f]*([./-])[ \u00a0\u202f]*/g,'$1');
  let y,m,d;
  const iso=/^(\d{4})([./-])(\d{1,2})\2(\d{1,2})$/.exec(text);
  const local=/^(\d{1,2})([./-])(\d{1,2})\2(\d{4})$/.exec(text);
  if(iso){[,y,,m,d]=iso;}
  else if(local){
    [,d,,m,y]=local;
    // The existing Romanian dotted convention is day-month-year.
    // Slash/dash dates such as 02/03/2026 can mean two different dates.
    if(local[2]!=='.'&&Number(d)<=12&&Number(m)<=12&&Number(d)!==Number(m))return null;
  }else return null;
  const canonical=y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');
  return correctionIssue('date',canonical)===null?canonical:null;
}
export function equivalentOcrValue(field,left,right,currency=''){
  if(left==null||right==null)return false;
  const a=String(left).trim(),b=String(right).trim();
  if(!a||!b)return false;
  if(field==='amount'||field.startsWith('taxVat:')){
    const x=moneyToken(a,currency),y=moneyToken(b,currency);
    return x!==null&&y!==null&&compare(x,y)===0;
  }
  if(field==='date'){
    const x=dateToken(a),y=dateToken(b);
    return x!==null&&x===y;
  }
  if(field==='currency')return /^[A-Z]{3}$/i.test(a)&&/^[A-Z]{3}$/i.test(b)&&a.toUpperCase()===b.toUpperCase();
  // Preserve the VAT-significant RO prefix. Use only the existing OCR prefix
  // repair, never guess a digit, change a supplier ID or strip leading zeroes.
  if(field==='cui'){
    const x=ocrReceiptCui(a),y=ocrReceiptCui(b);
    return x!==null&&x===y;
  }
  return a===b;
}
export function reviewableOcrProposals(fields,hints,lines,choices,companyCui,currency=''){
  return fields.flatMap(field=>{
    const hint=hints?.[field];
    if(hint?.value==null||String(hint.value).trim()==='')return [];
    const value=String(hint.value);
    const companyField=field==='hasCompanyCui';
    const companyPresent=companyField&&!!companyCui&&
      (value==='true'||ocrReceiptCui(value)?.replace(/^RO/,'')===companyCui);
    const sources=lines.flatMap(line=>{
      if(hint.page!=null&&String(line.page)!==String(hint.page))return [];
      return choices(line,field).filter(option=>companyField
        ?companyPresent&&ocrReceiptCui(option.value)?.replace(/^RO/,'')===companyCui
        :equivalentOcrValue(field,option.value,value,currency))
        .map(option=>({line,index:option.index,value:option.value}));
    });
    const batchSafe=hint.state!=='Ambiguous'&&hint.state!=='Missing'&&
      sources.length===1&&choices(sources[0].line,field).length===1;
    return [{field,value,companyPresent,sources,batchSafe}];
  });
}
export function selectBatchProposals(proposals,mapped,allowed){
  return proposals.filter(p=>p.batchSafe&&!mapped(p.field)&&allowed(p));
}
