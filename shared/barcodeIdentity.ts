/**
 * A 13 digit EAN with a leading zero is the same product as the 12 digit
 * UPC inside it. One canonical form keeps cache, lookup and dedupe equal.
 */
export function canonicalBarcode(barcode: string | undefined | null): string {
  const clean = String(barcode ?? '').replace(/[\s-]/g, '').trim();
  return /^0\d{12}$/.test(clean) ? clean.slice(1) : clean;
}
