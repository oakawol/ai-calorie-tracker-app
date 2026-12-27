const VULGAR_FRACTIONS: Record<string, number> = {
  '¼': 1 / 4, '½': 1 / 2, '¾': 3 / 4, '⅐': 1 / 7, '⅑': 1 / 9, '⅒': 1 / 10,
  '⅓': 1 / 3, '⅔': 2 / 3, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5,
  '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8,
};
export const VULGAR = Object.keys(VULGAR_FRACTIONS).join('');
/**
 * One quantity token: decimal, fraction, mixed fraction, or a vulgar
 * fraction alone or after a whole number. Fraction forms come first so
 * "1/2 plate" reads as a half, never as the denominator 2.
 */
export const QUANTITY = `(?:\\d+\\s+\\d+(?:\\.\\d+)?\\s*\\/\\s*\\d+(?:\\.\\d+)?|\\d+\\s*[${VULGAR}]|\\d+(?:\\.\\d+)?\\s*\\/\\s*\\d+(?:\\.\\d+)?|[${VULGAR}]|\\d+(?:\\.\\d+)?|\\.\\d+)`;

export function quantityValue(token: string): number | null {
  const text = token.trim();
  const vulgar = VULGAR_FRACTIONS[text[text.length - 1]!];
  if (vulgar !== undefined) {
    const whole = text.slice(0, -1).trim();
    const value = (whole ? Number(whole) : 0) + vulgar;
    return Number.isFinite(value) ? value : null;
  }
  const mixed = text.match(/^(\d+)\s+(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (mixed) {
    const denominator = Number(mixed[3]);
    return denominator > 0 ? Number(mixed[1]) + Number(mixed[2]) / denominator : null;
  }
  const fraction = text.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (fraction) {
    const denominator = Number(fraction[2]);
    return denominator > 0 ? Number(fraction[1]) / denominator : null;
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}
