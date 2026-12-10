// Present the same list to every receipt editor, independently of OCR tools.
const frequent = ['RON', 'EUR', 'DKK', 'SEK', 'MDL', 'TRY', 'USD', 'GBP', 'CHF', 'HUF', 'PLN', 'CZK', 'BGN', 'NOK', 'CAD', 'AUD', 'JPY'];
const valid = code => typeof code === 'string' && /^[A-Z]{3}$/.test(code);
const standard = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : [];

// Selecting a currency is not a declaration that its FX rate is configured.
// The existing server-side FX validation is unchanged. Preserve historical
// and OCR-proposed codes even if they are no longer in the active FX master.
export function receiptCurrencyOptions(masters = [], current = '', known = standard) {
  const configured = masters.filter(m => m.kind === 'fx' && m.active && valid(m.code)).map(m => m.code);
  const preferred = [...new Set([...frequent, ...configured.sort()])];
  const rest = [...new Set([...known, current].filter(valid))].filter(code => !preferred.includes(code)).sort();
  return [...preferred, ...rest];
}
