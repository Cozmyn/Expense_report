// Presentation-only association of an existing OCR suggestion with its
// original server-provided line/value index. No inferred values, rounding,
// validation, requests or application of suggestions.
export function reviewableOcrProposals(fields,hints,lines,choices,companyCui){
  return fields.flatMap(field=>{
    const hint=hints?.[field];
    if(hint?.value==null||String(hint.value).trim()==='')return [];
    const value=String(hint.value);
    const companyField=field==='hasCompanyCui';
    const companyPresent=companyField&&!!companyCui&&
      (value==='true'||value.replace(/\D/g,'')===companyCui);
    const sources=lines.flatMap(line=>{
      if(hint.page!=null&&String(line.page)!==String(hint.page))return [];
      return choices(line,field).filter(option=>companyField
        ?companyPresent&&option.value.replace(/\D/g,'')===companyCui
        :String(option.value).trim()===value.trim())
        .map(option=>({line,index:option.index,value:option.value}));
    });
    return [{field,value,companyPresent,sources}];
  });
}
