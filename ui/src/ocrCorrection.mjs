// Client-side checks are a convenience, never a replacement for server validation.
// Receipt syntax deliberately does not enforce a checksum or digit count.
export function receiptCui(value) {
  const match = /^(RO[ \u00a0\u202f]*)?([0-9]+)$/i.exec(String(value ?? '').trim());
  return match ? (match[1] ? 'RO' : '') + match[2] : null;
}
// OCR-only prefix repair. Do not repair characters in the digit sequence.
export function ocrReceiptCui(value) {
  return receiptCui(String(value ?? '').trim().replace(/^R0/i, 'RO'));
}
function cui(value) {
  return ocrReceiptCui(value)?.replace(/^RO/, '') ?? '';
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
  if (field === 'cui') {
    if (!ocrReceiptCui(value)) return 'cui';
    return companyCui && cui(value) === cui(companyCui) ? 'company' : null;
  }
  if (!value || value.length > 1000 || /[\u0000-\u001f\u007f-\u009f]/.test(value)) return 'invalid';
  if (field === 'amount' || field.startsWith('taxVat:')) {
    return /^[+-]?(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d{1,2})?$/.test(value) ? null : 'amount';
  }
  if (field === 'date') return validDate(value) ? null : 'date';
  if (field === 'currency') return /^[A-Z]{3}$/i.test(value) ? null : 'currency';
  if (field === 'supplier' || field === 'invoice') return value.length <= 240 ? null : 'invalid';
  return 'invalid';
}
