/**
 * Draft text helpers for profile and settings fields. A unit
 * switch converts the typed draft. It never resets it to the
 * saved value and never changes the saved height by rounding.
 */
export type HeightDraftUnit = 'cm' | 'in';

export function formatHeightDraft(cm: number, unit: HeightDraftUnit): string {
  if (!Number.isFinite(cm)) return '';
  return unit === 'in'
    ? String(Number((cm / 2.54).toFixed(2)))
    : String(Number(cm.toFixed(1)));
}

export function heightDraftCm(input: string, unit: HeightDraftUnit): number {
  const value = Number(input);
  return unit === 'in' ? value * 2.54 : value;
}

/** Convert one typed number draft. Blank and partial text stays as typed. */
export function convertNumberDraft(
  value: string,
  factor: number,
  decimals = 2,
): string {
  if (!value.trim()) return value;
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  return String(Number((number * factor).toFixed(decimals)));
}

const KG_TO_LB = 2.2046226218;

/** Convert a Profile raw field draft between metric and imperial. */
export function convertProfileRawDraft(
  key: string,
  value: string,
  fromImperial: boolean,
  toImperial: boolean,
): string {
  if (fromImperial === toImperial) return value;
  if (key === 'height') {
    const cm = heightDraftCm(value, fromImperial ? 'in' : 'cm');
    return Number.isFinite(cm) && value.trim()
      ? formatHeightDraft(cm, toImperial ? 'in' : 'cm')
      : value;
  }
  if (key === 'weight' || key === 'targetWeight') {
    return convertNumberDraft(value, toImperial ? KG_TO_LB : 1 / KG_TO_LB, 1);
  }
  if (key === 'weeklyRateKg') {
    return convertNumberDraft(value, toImperial ? KG_TO_LB : 1 / KG_TO_LB, 2);
  }
  return value;
}

/** Late loaded local field merge. A typed draft always wins. */
export function mergeLateLoadedField(
  current: string,
  loaded: string,
  dirty: boolean,
): string {
  return dirty ? current : loaded;
}

/** Distinguish a missing record from a malformed or unreadable local record.
 * A failed read must never authorize saving empty fields over stored PII. */
export function parseLocalPersonalInfo(raw: string | null): { phone: string; dob: string } {
  if (raw === null) return { phone: '', dob: '' };
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Personal info could not be read.');
  const record = parsed as Record<string, unknown>;
  if (record.phone != null && typeof record.phone !== 'string' || record.dob != null && typeof record.dob !== 'string') {
    throw new Error('Personal info could not be read.');
  }
  return { phone: typeof record.phone === 'string' ? record.phone : '', dob: typeof record.dob === 'string' ? record.dob : '' };
}
