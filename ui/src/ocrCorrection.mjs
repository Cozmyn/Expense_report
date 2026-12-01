// Client-side checks are a convenience, never a replacement for server validation.
function cui(value) {
  return value.trim().toUpperCase().replace(/ /g, '').replace(/^RO/, '');
}
function validCui(value) {
  const s = cui(value);
  if (!/^[0-9]{2,10}$/.test(s)) return false;
  const p = s.padStart(10, '0');
  const checksum = Array.from('753217532').reduce((sum, weight, i) => sum + Number(p[i]) * Number(weight), 0) * 10 % 11;
  return (checksum === 10 ? 0 : checksum) === Number(p[9]);
}
function validDate(value) {
  const text = value.replace(/\s*([./-])\s*/g, '$1');
  let year, month, day;
  const iso = /^(\d{4})([./-])(\d{1,2})\2(\d{1,2})$/.exec(text);
  const local = /^(\d{1,2})([./-])(\d{1,2})\2(\d{2}|\d{4})$/.exec(text);
  if (iso) [, year, , month, day] = iso;
  else if (local) {
    [, day, , month, year] = local;
    if (year.length === 2) year = '20' + year;
  } else return false;
  const y = Number(year), m = Number(month), d = Number(day);
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return y >= 1 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= days[m - 1];
}
export function correctionIssue(field, input, companyCui = '') {
  const value = input.trim();
  if (!value || value.length > 1000 || /[\u0000-\u001f\u007f-\u009f]/.test(value)) return 'invalid';
  if (field === 'amount' || field.startsWith('taxVat:')) {
    return /^[+-]?(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d{1,2})?$/.test(value) ? null : 'amount';
  }
  if (field === 'date') return validDate(value) ? null : 'date';
  if (field === 'currency') return /^[A-Z]{3}$/i.test(value) ? null : 'currency';
  if (field === 'cui') {
    if (!validCui(value)) return 'cui';
    return companyCui && cui(value) === cui(companyCui) ? 'company' : null;
  }
  if (field === 'supplier' || field === 'invoice') return value.length <= 240 ? null : 'invalid';
  return 'invalid';
}
