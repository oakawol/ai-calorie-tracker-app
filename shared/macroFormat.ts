/**
 * One formatter for macro gram values everywhere on Home, Nutrition and
 * Profile, so a value never shows as a raw decimal, without its unit, or
 * with the unit stuck to the number.
 */
export function formatMacroGrams(value: number): string {
  if (!Number.isFinite(value)) return 'Unknown';
  const rounded = Math.round(Math.max(0, value) * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${text} g`;
}

export function formatMacroPair(value: number, goal: number, partial = false): string {
  const prefix = partial ? '≥' : '';
  return `${prefix}${formatMacroGrams(value).replace(/ g$/, '')} / ${formatMacroGrams(goal)}`;
}
