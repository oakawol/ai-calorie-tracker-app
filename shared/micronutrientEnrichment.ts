import type { FoodLog, Micronutrients } from './types';

/** Provider output is always a food-composition estimate, never a lab measurement.
 * Use explicit units; the UI labels approximate values separately from data coverage. */
export const ENRICHMENT_VERSION = 1;
export const ENRICHMENT_KEYS = [
  'vitamin_a_mcg', 'vitamin_c_mg', 'vitamin_d_mcg', 'vitamin_e_mg', 'vitamin_k_mcg',
  'vitamin_b1_mg', 'vitamin_b2_mg', 'vitamin_b3_mg', 'vitamin_b6_mg', 'vitamin_b12_mcg', 'folate_mcg',
  'iron_mg', 'calcium_mg', 'potassium_mg', 'magnesium_mg', 'zinc_mg', 'sodium_mg',
] as const satisfies readonly (keyof Micronutrients)[];
export type EnrichmentKey = typeof ENRICHMENT_KEYS[number];
export type EnrichmentValues = Partial<Record<EnrichmentKey, number>>;
export interface FoodCompositionIdentity {
  name: string;
  brand?: string;
  barcode?: string;
  branded?: true;
  basis: '100g' | '100ml';
  // Recipe identity is normalized ingredient weights, not the logged portion.
  ingredients?: readonly { name: string; share: number }[];
}
export interface EnrichmentProfile {
  basis: FoodCompositionIdentity['basis'];
  values: EnrichmentValues;
  source: 'luna' | 'exa_luna';
}
export interface FoodMicronutrientEnrichment {
  version: number;
  fingerprint: string;
  values: EnrichmentValues;
  source: EnrichmentProfile['source'];
  checkedAt: number;
}
const POSITIVE_AGE_MS = 180 * 86400000;
const EMPTY_AGE_MS = 7 * 86400000;
const MAX_PORTION = 20000;
// Generous per-100g/ml physical bounds, still reject impossible or obvious
// mg/mcg unit slippage. Unknown stays absent, including model zeros.
const PER_100_MAX: Record<EnrichmentKey, number> = {
  vitamin_a_mcg: 50000, vitamin_c_mg: 3000, vitamin_d_mcg: 250,
  vitamin_e_mg: 300, vitamin_k_mcg: 5000, vitamin_b1_mg: 100,
  vitamin_b2_mg: 100, vitamin_b3_mg: 250, vitamin_b6_mg: 100,
  vitamin_b12_mcg: 500, folate_mcg: 10000, iron_mg: 200,
  calcium_mg: 5000, potassium_mg: 10000, magnesium_mg: 3000,
  zinc_mg: 200, sodium_mg: 40000,
};
function normalize(value: unknown, max = 160): string {
  return typeof value === 'string'
    ? value.normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, max) : '';
}
function amount(text: unknown): { value: number; basis: FoodCompositionIdentity['basis'] } | null {
  if (typeof text !== 'string') return null;
  // Never use transcript: it can contain multiple foods or private notes.
  // Only one explicit weight/volume in the final serving/quantity.
  const matches = [...text.matchAll(/(?:^|[^\d.])([0-9]+(?:\.[0-9]+)?)\s*(kg|kilograms?|grams?|gm|g|ml|millilit(?:er|re)s?|lit(?:er|re)s?|l)(?=\b|$)/gi)];
  if (matches.length !== 1) return null;
  const unit = matches[0]![2]!.toLowerCase();
  const isVolume = /^(?:ml|millilit|lit|l$)/.test(unit);
  const value = Number(matches[0]![1]) * (/^(?:kg|kilogram|lit|l$)/.test(unit) ? 1000 : 1);
  return Number.isFinite(value) && value > 0 && value <= MAX_PORTION ? { value, basis: isVolume ? '100ml' : '100g' } : null;
}
function safeName(text: unknown): string {
  const result = normalize(text);
  // Log names may be arbitrary. Never send contact details to providers.
  if (result.length < 2 || /@|https?:\/\/|www\.|\b\d{10,}\b/.test(result)) return '';
  return result;
}
function oldSinglePortion(log: FoodLog, normalizedName: string): ReturnType<typeof amount> {
  // Old scanner rows stored an explicit typed amount only in the transcript
  // alongside "1 pack"/"1 serving". Only recover a matching, unscaled
  // single-food portion. The raw transcript NEVER leaves the device.
  const serving = normalize(log.serving);
  if (!/^1(?:\.0+)?\s+(?:pack|packet|serving|portion|glass|cup)s?$/.test(serving)) return null;
  if (log.quantity && !/^1(?:\.0+)?\s*(?:pack|packet|serving|portion|glass|cup)?s?$/.test(normalize(log.quantity))) return null;
  const transcript = normalize(log.transcript, 300);
  if (!transcript || /[,;+#]|\band\b|\baur\b|@|https?:\/\//i.test(transcript)) return null;
  const tokens = normalizedName.match(/[\p{L}\p{N}]+/gu) ?? [];
  const spoken = new Set(transcript.match(/[\p{L}\p{N}]+/gu) ?? []);
  if (tokens.length < 1 || !tokens.every(token => spoken.has(token))) return null;
  return amount(transcript);
}
export function enrichmentRequest(log: FoodLog): { identity: FoodCompositionIdentity; portion: number; fingerprint: string } | null {
  if (log.scanFoodType === 'unclear' || log.scanFoodType === 'not_food') return null;
  const name = safeName(log.name);
  if (!name || /^(?:nutritional? (?:information|facts|label)|nutrition facts|back label|front label|unknown|unknown food|unknown meal|unidentified food|food label|food|meal|packet|pack|label)(?:[ -]*(?:back|front|label|photo|photo scan|image))*$/i.test(name)) return null;
  const explicitQuantity = amount(log.quantity);
  const explicitServing = /^\s*(?!1(?:\.0+)?\s*[×x])\d+(?:\.\d+)?\s*[×x]\s*/i.test(log.serving) ? null : amount(log.serving);
  const oldPortion = oldSinglePortion(log, name);
  const explicit = explicitQuantity ?? explicitServing ?? oldPortion;
  if (log.needsPackWeight && !oldPortion && !explicitQuantity) return null;
  // A saved servingGrams is the authoritative weight after edits/scaling.
  // Only trust volume when there is no stored weight or an explicit volume
  // without a contradictory known weight. Existing volume-only logs use ml.
  const grams = log.servingGrams;
  const hasGrams = !log.needsPackWeight && typeof grams === 'number' && Number.isFinite(grams) && grams > 0 && grams <= MAX_PORTION;
  const portion = hasGrams ? grams! : explicit?.value;
  if (!portion) return null;
  const basis = hasGrams ? '100g' : explicit!.basis;
  const brand = safeName(log.brand);
  const barcode = typeof log.barcode === 'string' && /^\d{8,14}$/.test(log.barcode) ? log.barcode : undefined;
  let ingredients: { name: string; share: number }[] | undefined;
  if (log.ingredients && log.ingredients.length > 1) {
    // No generic cache reuse between different mixed recipes. Require
    // each ingredient's actual gram weight and a reliable portion basis.
    if (basis !== '100g' || log.ingredients.length > 12) return null;
    const parts = log.ingredients.map(i => ({ name: safeName(i.name), weight: amount(i.quantity) }));
    if (parts.some(i => !i.name || i.weight?.basis !== '100g')) return null;
    const total = parts.reduce((sum, i) => sum + i.weight!.value, 0);
    if (Math.abs(total - portion) > Math.max(5, portion * .15)) return null;
    ingredients = parts.map(i => ({ name: i.name, share: Math.round(i.weight!.value / total * 10000) / 10000 }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.share - b.share);
  } else if (log.scanFoodType === 'mixed') return null;
  const branded = Boolean(brand || barcode || log.scanFoodType === 'packet' || log.scanFoodType === 'back_label' || log.source === 'barcode');
  const identity: FoodCompositionIdentity = { name, ...(brand ? { brand } : {}), ...(barcode ? { barcode } : {}), ...(branded ? { branded: true as const } : {}), basis,
    ...(ingredients ? { ingredients } : {}) };
  // Never include dates, account IDs, macro values, transcript, photos, or diary metadata in request.
  const fingerprint = JSON.stringify([identity, portion]);
  return { identity, portion, fingerprint };
}
export function validateEnrichmentProfile(raw: unknown, basis: FoodCompositionIdentity['basis']): EnrichmentProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<EnrichmentProfile>;
  if (r.basis !== basis || (r.source !== 'luna' && r.source !== 'exa_luna') || !r.values || typeof r.values !== 'object' || Array.isArray(r.values)) return null;
  const values: EnrichmentValues = {};
  for (const key of ENRICHMENT_KEYS) {
    const v = r.values[key];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= PER_100_MAX[key]) values[key] = v;
  }
  return { basis, values, source: r.source };
}
export function materializeEnrichment(log: FoodLog, profile: EnrichmentProfile, now = Date.now()): FoodMicronutrientEnrichment | null {
  const request = enrichmentRequest(log);
  if (!request) return null;
  const valid = validateEnrichmentProfile(profile, request.identity.basis);
  if (!valid) return null;
  const values: EnrichmentValues = {};
  for (const key of ENRICHMENT_KEYS) {
    // No household salt inference without packaged composition evidence.
    if (key === 'sodium_mg' && !request.identity.branded && (log.scanFoodType === 'home_meal' || log.scanFoodType === 'mixed')) continue;
    const amount = valid.values[key];
    if (amount !== undefined) {
      const value = Math.round(amount * request.portion / 100 * 1e6) / 1e6;
      if (value > 0) values[key] = value;
    }
  }
  return { version: ENRICHMENT_VERSION, fingerprint: request.fingerprint, source: valid.source, values, checkedAt: now };
}
export function validLogEnrichment(log: FoodLog): FoodMicronutrientEnrichment | undefined {
  const result = log.micronutrientEnrichment;
  if (!result || typeof result !== 'object' || result.version !== ENRICHMENT_VERSION
    || (result.source !== 'luna' && result.source !== 'exa_luna') || !Number.isFinite(result.checkedAt)
    || !result.values || typeof result.values !== 'object' || Array.isArray(result.values)) return undefined;
  const request = enrichmentRequest(log);
  if (!request || request.fingerprint !== result.fingerprint) return undefined;
  for (const [key, value] of Object.entries(result.values)) {
    if (!ENRICHMENT_KEYS.includes(key as EnrichmentKey) || typeof value !== 'number' || !Number.isFinite(value)
      || value <= 0 || value > PER_100_MAX[key as EnrichmentKey] * request.portion / 100 + 1e-6) return undefined;
  }
  return result;
}
export function enrichmentIsFresh(log: FoodLog, now = Date.now()): boolean {
  const result = validLogEnrichment(log);
  if (!result) return false;
  const age = Math.max(0, now - result.checkedAt);
  return age < (Object.keys(result.values).length ? POSITIVE_AGE_MS : EMPTY_AGE_MS);
}
export function withoutLogEnrichment(log: FoodLog): FoodLog {
  if (!log.micronutrientEnrichment) return log;
  const { micronutrientEnrichment: _enrichment, ...rest } = log;
  return rest;
}
