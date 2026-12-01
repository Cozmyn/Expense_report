/** A draft is evidence, not an accounting posting. Keep the printed rate when
 * a mapping is unavailable and never send an empty string to a Guid property. */
export const UNMAPPED_VAT_ID = '00000000-0000-0000-0000-000000000000';
export function draftVatRows(rows, baseFor) {
  return rows.map(({ pct, rateId, vat, state }) => ({
    rateId: rateId || UNMAPPED_VAT_ID,
    ...(!rateId || rateId === UNMAPPED_VAT_ID ? { printedRate: pct } : {}),
    base: String(baseFor({pct, rateId}) ?? '0'),
    vat: String(vat || '0'),
    state,
  }));
}
export function draftVatRate(tax, masters) {
  return tax.printedRate != null ? Number(tax.printedRate) :
    Number(JSON.parse(masters.find(m => m.id === tax.rateId)?.json || '{}').rate ?? -1);
}
