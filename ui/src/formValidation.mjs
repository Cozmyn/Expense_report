// Explicit field labels, independent of browser locale and API column names.
export function nativeFieldMessage(validity, control, label, t) {
  const name=label ? label+': ' : '';
  const say=(ro,en)=>name+t(ro,en);
  if(validity.customError && control.validationMessage)return control.validationMessage;
  if(validity.valueMissing)return say('completează acest câmp.','complete this field.');
  if(validity.typeMismatch)return say('introdu o adresă sau o valoare validă.','enter a valid address or value.');
  if(validity.tooShort)return say('minimum '+control.minLength+' caractere.','at least '+control.minLength+' characters.');
  if(validity.tooLong)return say('maximum '+control.maxLength+' caractere.','at most '+control.maxLength+' characters.');
  if(validity.rangeUnderflow)return say('valoarea trebuie să fie cel puțin '+control.min+'.','the value must be at least '+control.min+'.');
  if(validity.rangeOverflow)return say('valoarea nu poate depăși '+control.max+'.','the value must not exceed '+control.max+'.');
  if(validity.stepMismatch||validity.badInput)return say('introdu o valoare numerică validă.','enter a valid numeric value.');
  if(validity.patternMismatch)return say('verifică formatul indicat pentru acest câmp.','check the required format for this field.');
  return say('verifică valoarea introdusă.','check the entered value.');
}
export function passwordProblems(value,t){
  const ro=[],en=[];
  if(value.length<8){ro.push('minimum 8 caractere');en.push('at least 8 characters');}
  // ASP.NET Identity checks ASCII upper/lower/digit and non-alphanumeric.
  if(!/[A-Z]/.test(value)){ro.push('o literă mare');en.push('an uppercase letter');}
  if(!/[a-z]/.test(value)){ro.push('o literă mică');en.push('a lowercase letter');}
  if(!/[0-9]/.test(value)){ro.push('o cifră');en.push('a digit');}
  if(!/[^a-zA-Z0-9]/.test(value)){ro.push('un simbol');en.push('a symbol');}
  return ro.length?t('Parolă: lipsește '+ro.join(', ')+'.','Password: missing '+en.join(', ')+'.'):'';
}
