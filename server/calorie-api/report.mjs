// Weekly report aggregation and a dependency free vector PDF writer.
// Design: Oakawol wooden board and parchment Stardew premium theme.
// Every number comes from the synced diary. Missing data is labelled
// as not recorded instead of being invented.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { isValidDateString } from './server-guards.mjs';
import { APP_LOGO_PDF } from './app-logo.mjs';
import { reportFiberGoalG, signedJourneyPercent } from './server-round22.mjs';
import { pdfNameFit } from './server-round24.mjs';

let cachedMicroCatalogue;
function reportMicroCatalogue() {
  // Chat, scanner requests and empty reports need no food index. Keep the
  // catalogue readable synchronously by this renderer but load it once,
  // only when an estimate actually requires a catalogue fallback.
  if (!cachedMicroCatalogue) {
    try { cachedMicroCatalogue = JSON.parse(fs.readFileSync(new URL('./micro-catalogue.json', import.meta.url), 'utf8')); }
    catch { return { keys: [], foods: {} }; }
  }
  return cachedMicroCatalogue;
}

export const MICRO_TARGETS = [
  { key: 'vitamin_a_mcg', label: 'Vitamin A', unit: 'mcg', rda: 900, group: 'vitamins' },
  { key: 'vitamin_c_mg', label: 'Vitamin C', unit: 'mg', rda: 90, group: 'vitamins' },
  { key: 'vitamin_d_mcg', label: 'Vitamin D', unit: 'mcg', rda: 15, group: 'vitamins' },
  { key: 'vitamin_e_mg', label: 'Vitamin E', unit: 'mg', rda: 15, group: 'vitamins' },
  { key: 'vitamin_k_mcg', label: 'Vitamin K', unit: 'mcg', rda: 120, group: 'vitamins' },
  { key: 'vitamin_b1_mg', label: 'Vitamin B1', unit: 'mg', rda: 1.2, group: 'vitamins' },
  { key: 'vitamin_b2_mg', label: 'Vitamin B2', unit: 'mg', rda: 1.3, group: 'vitamins' },
  { key: 'vitamin_b3_mg', label: 'Vitamin B3', unit: 'mg', rda: 16, group: 'vitamins' },
  { key: 'vitamin_b6_mg', label: 'Vitamin B6', unit: 'mg', rda: 1.3, group: 'vitamins' },
  { key: 'vitamin_b12_mcg', label: 'Vitamin B12', unit: 'mcg', rda: 2.4, group: 'vitamins' },
  { key: 'folate_mcg', label: 'Folate (B9)', unit: 'mcg', rda: 400, group: 'vitamins' },
  { key: 'iron_mg', label: 'Iron', unit: 'mg', rda: 18, group: 'minerals' },
  { key: 'calcium_mg', label: 'Calcium', unit: 'mg', rda: 1000, group: 'minerals' },
  { key: 'potassium_mg', label: 'Potassium', unit: 'mg', rda: 3500, group: 'minerals' },
  { key: 'magnesium_mg', label: 'Magnesium', unit: 'mg', rda: 400, group: 'minerals' },
  { key: 'zinc_mg', label: 'Zinc', unit: 'mg', rda: 11, group: 'minerals' },
  { key: 'fiber_g', label: 'Fiber', unit: 'g', rda: 30, group: 'other' },
  { key: 'sugar_g', label: 'Sugar', unit: 'g', rda: 50, group: 'other' },
  { key: 'sodium_mg', label: 'Sodium', unit: 'mg', rda: 2300, group: 'other' },
  { key: 'saturated_fat_g', label: 'Saturated fat', unit: 'g', rda: 20, group: 'other' },
  { key: 'trans_fat_g', label: 'Trans fat', unit: 'g', rda: 2, group: 'other' },
  { key: 'added_sugar_g', label: 'Added sugar', unit: 'g', rda: 25, group: 'other' },
];

const reportWeekFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
});
export function weekRange(end = new Date()) {
  const parts = reportWeekFormatter.formatToParts(end);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const today = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day));
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(values.weekday);
  const thisMonday = today - Math.max(0, weekday) * 86400000;
  const start = new Date(thisMonday - 7 * 86400000);
  const finish = new Date(thisMonday - 86400000);
  const fmt = d => d.toISOString().slice(0, 10);
  return { start: fmt(start), end: fmt(finish), key: fmt(start) };
}
export function unsubscribeToken(secret, userId, version = 0, expiresAt = Date.now() + 90 * 86400000) {
  const expiry = Math.floor(expiresAt);
  const body = `v2.${expiry}.${Math.max(0, Math.floor(Number(version) || 0))}`;
  const signature = crypto.createHmac('sha256', secret)
    .update(`unsubscribe:${userId}:${body}`).digest('hex');
  return `${body}.${signature}`;
}

const num = v => (typeof v === 'number' || typeof v === 'string') && Number.isFinite(Number(v)) ? Number(v) : 0;
const pos = v => Math.max(0, num(v));
const isObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const objectRows = v => (Array.isArray(v) ? v.filter(isObject) : []);
const inRange = (date, range) => isValidDateString(date) && date >= range.start && date <= range.end;
function servingMultiplier(log) {
  const match = String(log?.serving || '').match(/^\s*([\d.]+)\s*[×x]/i);
  const value = match ? Number(match[1]) : 1;
  return Number.isFinite(value) && value > 0 && value <= 100 ? value : 1;
}

const INGREDIENT_PROFILES = {
  banana: { gramsPerPiece: 100, values: { fiber_g: 2.6, sugar_g: 12.2, sodium_mg: 1, saturated_fat_g: 0.11, vitamin_a_mcg: 3, vitamin_c_mg: 8.7, vitamin_d_mcg: 0, vitamin_e_mg: 0.1, vitamin_k_mcg: 1, vitamin_b1_mg: 0.03, vitamin_b2_mg: 0.07, vitamin_b3_mg: 0.67, vitamin_b6_mg: 0.37, vitamin_b12_mcg: 0, folate_mcg: 20, iron_mg: 0.26, calcium_mg: 5, potassium_mg: 358, magnesium_mg: 27, zinc_mg: 0.15 } },
  oats: { gramsPerTablespoon: 5, values: { fiber_g: 10.1, sugar_g: 0.99, sodium_mg: 6, saturated_fat_g: 1.11, vitamin_a_mcg: 0, vitamin_c_mg: 0, vitamin_d_mcg: 0, vitamin_e_mg: 0.42, vitamin_k_mcg: 2, vitamin_b1_mg: 0.46, vitamin_b2_mg: 0.155, vitamin_b3_mg: 1.125, vitamin_b6_mg: 0.1, vitamin_b12_mcg: 0, folate_mcg: 32, iron_mg: 4.25, calcium_mg: 52, potassium_mg: 362, magnesium_mg: 138, zinc_mg: 3.64 } },
  milk: { values: { fiber_g: 0, sugar_g: 4.8, sodium_mg: 38, saturated_fat_g: 1.9, vitamin_a_mcg: 32, vitamin_c_mg: 0, vitamin_d_mcg: 1.1, vitamin_e_mg: 0.05, vitamin_k_mcg: 0.3, vitamin_b1_mg: 0.056, vitamin_b2_mg: 0.138, vitamin_b3_mg: 0.105, vitamin_b6_mg: 0.061, vitamin_b12_mcg: 0.54, folate_mcg: 0, iron_mg: 0, calcium_mg: 123, potassium_mg: 150, magnesium_mg: 12, zinc_mg: 0.42 } },
  cashew: { gramsPerPiece: 1.5, values: { fiber_g: 3.3, sugar_g: 5.91, sodium_mg: 12, saturated_fat_g: 7.78, vitamin_a_mcg: 0, vitamin_c_mg: 0.5, vitamin_d_mcg: 0, vitamin_e_mg: 0.9, vitamin_k_mcg: 34.1, vitamin_b1_mg: 0.423, vitamin_b2_mg: 0.058, vitamin_b3_mg: 1.062, vitamin_b6_mg: 0.417, vitamin_b12_mcg: 0, folate_mcg: 25, iron_mg: 6.68, calcium_mg: 37, potassium_mg: 660, magnesium_mg: 292, zinc_mg: 5.78 } },
  almond: { gramsPerPiece: 1.2, values: { fiber_g: 12.5, sugar_g: 4.35, sodium_mg: 1, saturated_fat_g: 3.8, vitamin_a_mcg: 0, vitamin_c_mg: 0, vitamin_d_mcg: 0, vitamin_e_mg: 25.63, vitamin_k_mcg: 7, vitamin_b1_mg: 0.205, vitamin_b2_mg: 1.138, vitamin_b3_mg: 3.618, vitamin_b6_mg: 0.137, vitamin_b12_mcg: 0, folate_mcg: 44, iron_mg: 3.71, calcium_mg: 269, potassium_mg: 733, magnesium_mg: 270, zinc_mg: 3.12 } },
  chia: { gramsPerTablespoon: 12, values: { fiber_g: 34.4, sugar_g: 0, sodium_mg: 16, saturated_fat_g: 3.33, vitamin_c_mg: 1.6, vitamin_d_mcg: 0, vitamin_e_mg: 0.5, vitamin_b1_mg: 0.62, vitamin_b2_mg: 0.17, vitamin_b3_mg: 8.83, vitamin_b12_mcg: 0, folate_mcg: 49, iron_mg: 7.72, calcium_mg: 631, potassium_mg: 407, magnesium_mg: 335, zinc_mg: 4.58 } },
};
const INGREDIENT_ALIASES = { banana: 'banana', bananas: 'banana', kela: 'banana', kelas: 'banana', oats: 'oats', oat: 'oats', oatmeal: 'oats', milk: 'milk', doodh: 'milk', cashew: 'cashew', cashews: 'cashew', kaju: 'cashew', almond: 'almond', almonds: 'almond', badam: 'almond', chia: 'chia' };
const INGREDIENT_ALIAS_KEYS = Object.keys(INGREDIENT_ALIASES).sort((a, b) => b.length - a.length);
const INGREDIENT_DISH_WORDS = new Set([
  'bread', 'cake', 'milkshake', 'shake', 'smoothie', 'butter',
  'chocolate', 'cookie', 'cookies', 'bar', 'flour', 'powder',
  'pudding', 'muffin', 'pancake', 'pancakes', 'pie', 'jam', 'chips',
  // Milk coffee, banana curry and milk tea are composites
  // with an unknown split, exactly like banana bread. The
  // whole cup or bowl never lands on the milk or banana
  // profile at full coverage.
  'coffee', 'curry', 'tea', 'chai', 'soup', 'salad', 'sabzi', 'juice',
]);
// Keep the weekly PDF renderer in step with mobile quantity parsing. Only
// the leading quantity is normalized; numbers inside a food name stay put.
function normalizeIngredientQuantity(text) {
  return String(text || '').trim()
    .replace(/^(?:(\d+)\s*)?([¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/, (_match, whole, glyph) => {
      const [top, bottom] = glyph.normalize('NFKC').split('⁄').map(Number);
      return String(Number(whole || 0) + top / bottom);
    })
    .replace(/^(\d+)\s+(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/, (_match, whole, top, bottom) =>
      Number(bottom) > 0 ? String(Number(whole) + Number(top) / Number(bottom)) : '?')
    .replace(/^\.(?=\d)/, '0.');
}
function parseIngredientClauses(text, log) {
  // A composite serving joins its parts with and, with or &
  // as often as with a comma: 2 bananas and 1 glass milk is
  // two known parts, and 1 bowl oats with banana is a known
  // part plus an unmeasured part, never full coverage.
  const clauses = String(text || '')
    .split(/\s*(?:,|;|\+)\s*|\s+(?:and|with)\s+|\s*&\s*/i)
    .filter(clause => clause.trim());
  const parsed = [];
  let unknownWeight = false;
  let unmatchedClause = false;
  let compositeBlocked = false;
  for (const clause of clauses) {
    const match = normalizeIngredientQuantity(clause).match(/^(?:(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?|half|quarter|one|two|three|four|five|six|seven|eight|nine|ten|ek|do|teen|char|chaar|paanch|chhe|saat|aath|nau|das))\s*(kg|g|gm|gms|grams?|ml|litres?|liters?|l|tablespoons?|tbsp|teaspoons?|tsp|cups?|glass(?:es)?|bowls?|katori|handfuls?|pieces?|pcs?|servings?|portions?)?\s+(.+)$/i);
    if (!match) { unmatchedClause = true; continue; }
    // A fraction amount is a fraction, never its denominator:
    // 1/2 banana is half a banana. Plural bananas and kelas
    // match the same profile as the singular.
    const quantity = match[1] && match[2]
      ? Number(match[1]) / Number(match[2])
      : Number(match[3]) || { half: 0.5, quarter: 0.25, one: 1, ek: 1, two: 2, do: 2, three: 3, teen: 3, four: 4, char: 4, chaar: 4, five: 5, paanch: 5, six: 6, chhe: 6, seven: 7, saat: 7, eight: 8, aath: 8, nine: 9, nau: 9, ten: 10, das: 10 }[String(match[3]).toLowerCase()];
    const unit = String(match[4] || '').toLowerCase();
    const phrase = match[5].toLowerCase().replace(/[^a-z]+/g, ' ').trim();
    if (!Number.isFinite(quantity) || quantity <= 0) { unmatchedClause = true; continue; }
    const paddedPhrase = ' ' + phrase + ' ';
    // Match each static alias once. Multiple aliases for one profile
    // are fine; a different profile in the same clause is composite.
    let matchedProfile = null;
    let multipleProfiles = false;
    for (const key of INGREDIENT_ALIAS_KEYS) {
      if (!paddedPhrase.includes(' ' + key + ' ')) continue;
      const profileKey = INGREDIENT_ALIASES[key];
      if (matchedProfile !== null && matchedProfile !== profileKey) {
        multipleProfiles = true;
        break;
      }
      matchedProfile = profileKey;
    }
    if (matchedProfile === null) { unmatchedClause = true; continue; }
    const dish = phrase.split(' ').some(word => INGREDIENT_DISH_WORDS.has(word))
      || phrase.includes('ice cream');
    if (multipleProfiles || dish) {
      compositeBlocked = true;
      unmatchedClause = true;
      continue;
    }
    const profile = INGREDIENT_PROFILES[matchedProfile];
    let grams = null;
    if (['g', 'gm', 'gms', 'gram', 'grams', 'ml'].includes(unit)) grams = quantity;
    else if (['kg', 'l', 'litre', 'litres', 'liter', 'liters'].includes(unit)) grams = quantity * 1000;
    else if (['tablespoon', 'tablespoons', 'tbsp'].includes(unit)) grams = quantity * (profile.gramsPerTablespoon || 15);
    else if (['teaspoon', 'teaspoons', 'tsp'].includes(unit)) grams = quantity * (profile.gramsPerTablespoon || 15) / 3;
    else if (['cup', 'cups', 'glass', 'glasses', 'bowl', 'bowls', 'katori'].includes(unit)) grams = quantity * 240;
    else if (['handful', 'handfuls'].includes(unit)) grams = quantity * 25;
    // The six explicit ingredient profiles above mirror the USDA rows
    // whose catalogue serving is 100 g. A labelled portion is not one nut.
    else if (['serving', 'servings', 'portion', 'portions'].includes(unit)) grams = quantity * 100;
    else if (profile.gramsPerPiece) grams = quantity * profile.gramsPerPiece;
    if (grams) parsed.push({ profile, grams: grams * servingMultiplier(log) });
    // Only an explicit piece count with no known piece weight is
    // unknown weight. A serving phrase keeps the catalogue serving
    // fallback, exactly like the app catalogue estimate.
    else if (['piece', 'pieces', 'pc', 'pcs'].includes(unit)) unknownWeight = true;
    else unmatchedClause = true;
  }
  return { parsed, unknownWeight, unmatchedClause, compositeBlocked };
}

function ingredientMicroFor(log) {
  const serving = String(log?.serving || '').replace(/^\s*[\d.]+\s*[×x]\s*/i, '').replace(/\s*\([^)]*serving[^)]*\)\s*$/i, '');
  // Serving first, then the transcript, then the ingredient
  // list. A generic serving, 1 bowl, must not hide a composite
  // transcript or ingredient list that names measured parts.
  const ingredientText = Array.isArray(log?.ingredients)
    ? log.ingredients.filter(isObject)
      .map(item => `${item.quantity ?? ''} ${item.name ?? ''}`.trim())
      .filter(Boolean).join(', ')
    : '';
  const sources = [serving, String(log?.transcript || ''), ingredientText]
    .filter((text, index, list) => text.trim() && list.indexOf(text) === index);
  let result = { parsed: [], unknownWeight: false, unmatchedClause: false, compositeBlocked: false };
  for (const source of sources) {
    result = parseIngredientClauses(source, log);
    if (result.parsed.length || result.unknownWeight || result.compositeBlocked) break;
  }
  const { parsed, unknownWeight, unmatchedClause } = result;
  if (!parsed.length) {
    // A matched food with unknown piece weight, or a composite
    // clause with an unknown split, must not fall back to a
    // full catalogue serving in the weekly report. The empty
    // estimate blocks that fallback, so coverage stays at zero
    // and the nutrient stays unknown. Stored exact values
    // still count in microFor below.
    return unknownWeight || result.compositeBlocked ? { values: {}, coverage: {} } : null;
  }
  const totalGrams = parsed.reduce((sum, item) => sum + item.grams, 0);
  const values = {};
  const coverage = {};
  for (const target of MICRO_TARGETS) {
    let value = 0;
    let knownGrams = 0;
    let known = false;
    for (const item of parsed) {
      const raw = item.profile.values[target.key];
      if (!Number.isFinite(Number(raw)) || raw === undefined) continue;
      known = true;
      knownGrams += item.grams;
      value += Number(raw) * item.grams / 100;
    }
    if (known) {
      values[target.key] = value;
      // An unknown weight or unmatched part means the known part is
      // only a floor, never full coverage.
      coverage[target.key] = unknownWeight || unmatchedClause
        ? Math.min(0.99, knownGrams / totalGrams)
        : Math.min(1, knownGrams / totalGrams);
    }
  }
  return { values, coverage };
}

function microFor(log, getCatalogue) {
  if (!isObject(log)) return null;
  const ingredient = ingredientMicroFor(log);
  const catalogue = ingredient ? null : getCatalogue();
  const values = catalogue?.foods?.[log.foodId] || catalogue?.foods?.[String(log.name || '').toLowerCase()];
  const scale = servingMultiplier(log);
  const out = { ...(ingredient?.values || {}) };
  const coverage = { ...(ingredient?.coverage || {}) };
  // Missing stays missing. A null, an empty string or an absent
  // catalogue value is unknown, never a known zero.
  const knownNumber = value => (typeof value === 'number' && Number.isFinite(value) && value >= 0)
    || (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) && Number(value) >= 0)
    ? Number(value) : undefined;
  if (values) catalogue.keys.forEach((key, i) => {
    const amount = knownNumber(values[i]);
    if (amount !== undefined) { out[key] = amount * scale; coverage[key] = 1; }
  });
  for (const [key, value] of Object.entries(isObject(log.micronutrients) ? log.micronutrients : {})) {
    const amount = knownNumber(value);
    if (amount !== undefined) { out[key] = amount; coverage[key] = 1; }
  }
  const per100 = (key) => {
    const value = knownNumber(isObject(log.nutritionPer100g) ? log.nutritionPer100g[key] : undefined);
    const grams = knownNumber(log.servingGrams);
    return value !== undefined && grams !== undefined && grams > 0
      ? value * grams / 100 : undefined;
  };
  const direct = [
    ['fiber_g', log.fiber, 'fiber'], ['sugar_g', log.sugar, 'sugar'],
    ['sodium_mg', log.sodiumMg, 'sodiumMg'], ['saturated_fat_g', log.saturatedFat, 'saturatedFat'],
    ['trans_fat_g', log.transFat, 'transFat'], ['added_sugar_g', log.addedSugar, 'addedSugar'],
  ];
  for (const [key, value, per100Key] of direct) {
    const exact = knownNumber(value) ?? per100(per100Key);
    if (exact !== undefined) { out[key] = exact; coverage[key] = 1; }
  }
  // Home meals carry their parts in the ingredient list, and the
  // whole meal name often matches no catalogue food. Stored
  // ingredient values fill the gaps first. A value only some
  // ingredients report is a floor with partial coverage, never a
  // full total, and a missing value stays unknown.
  const ingredients = Array.isArray(log.ingredients) ? log.ingredients.filter(isObject) : [];
  if (ingredients.length) {
    const storedKeys = new Set(['fiber_g', 'sugar_g']);
    for (const item of ingredients) {
      if (isObject(item.micronutrients)) {
        for (const key of Object.keys(item.micronutrients)) storedKeys.add(key);
      }
    }
    for (const key of storedKeys) {
      if (out[key] !== undefined) continue;
      let sum = 0;
      let reporting = 0;
      for (const item of ingredients) {
        const amount = knownNumber(item[key])
          ?? knownNumber(isObject(item.micronutrients) ? item.micronutrients[key] : undefined);
        if (amount === undefined) continue;
        sum += amount;
        reporting += 1;
      }
      if (reporting) {
        out[key] = sum * scale;
        coverage[key] = reporting === ingredients.length
          ? 1 : Math.min(0.99, reporting / ingredients.length);
      }
    }
  }
  // Exact catalogue matches for named ingredients fill the rest.
  // Only a plain count scales a catalogue serving. A gram quantity
  // cannot scale a serving whose gram weight the catalogue does not
  // store, so it stays unknown instead of guessed. A blocked
  // composite estimate is never bypassed here.
  if (ingredients.length && !ingredient) {
    const countWords = { half: 0.5, quarter: 0.25, one: 1, ek: 1, two: 2, do: 2, three: 3, teen: 3, four: 4, char: 4, chaar: 4, five: 5, paanch: 5, six: 6, chhe: 6, seven: 7, saat: 7, eight: 8, aath: 8, nine: 9, nau: 9, ten: 10, das: 10 };
    const matched = [];
    let totalWeight = 0;
    for (const item of ingredients) {
      const calories = knownNumber(item.estimated_calories);
      const weight = calories && calories > 0 ? calories : 1;
      totalWeight += weight;
      const name = String(item.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const values = catalogue.foods?.[name]
        || catalogue.foods?.[name.replace(/s$/, '')];
      if (!values) continue;
      const quantity = normalizeIngredientQuantity(item.quantity).toLowerCase();
      const amount = quantity.match(/^(?:(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?|half|quarter|one|two|three|four|five|six|seven|eight|nine|ten|ek|do|teen|char|chaar|paanch|chhe|saat|aath|nau|das))\s*([a-z]+)?/);
      if (!amount) continue;
      const count = amount[1] && amount[2]
        ? Number(amount[1]) / Number(amount[2])
        : Number(amount[3]) || countWords[amount[3]];
      const unit = amount[4] || '';
      if (!Number.isFinite(count) || count <= 0 || count > 20) continue;
      if (['g', 'gm', 'gms', 'gram', 'grams', 'kg', 'ml', 'l', 'litre', 'litres', 'liter', 'liters'].includes(unit)) continue;
      matched.push({ values, count, weight });
    }
    if (matched.length && totalWeight > 0) {
      catalogue.keys.forEach((key, index) => {
        if (out[key] !== undefined) return;
        let sum = 0;
        let knownWeight = 0;
        for (const item of matched) {
          const amount = knownNumber(item.values[index]);
          if (amount === undefined) continue;
          sum += amount * item.count * scale;
          knownWeight += item.weight;
        }
        if (knownWeight > 0) {
          out[key] = sum;
          const share = knownWeight / totalWeight;
          coverage[key] = share >= 1 ? 1 : Math.min(0.99, share);
        }
      });
    }
  }
  return Object.keys(out).length ? { values: out, coverage } : null;
}

export function buildWeeklyReport(diaryInput, rangeInput = weekRange()) {
  // A malformed diary section must never crash the report or the
  // weekly mail run for every other user. Bad sections read as empty.
  const diary = isObject(diaryInput) ? diaryInput : {};
  const range = isObject(rangeInput) && isValidDateString(rangeInput.start) && isValidDateString(rangeInput.end)
    ? rangeInput : weekRange();
  const rawProfile = isObject(diary.profile) ? diary.profile : {};
  const profile = {
    ...rawProfile,
    age: pos(rawProfile.age) || undefined,
    weight: pos(rawProfile.weight) || undefined,
    height: pos(rawProfile.height) || undefined,
    waterGoalMl: pos(rawProfile.waterGoalMl) || undefined,
    dailyStepsGoal: pos(rawProfile.dailyStepsGoal) || undefined,
  };
  const rawGoals = isObject(diary.goals) ? diary.goals : {};
  const goals = {
    ...rawGoals,
    calories: pos(rawGoals.calories), protein: pos(rawGoals.protein),
    carbs: pos(rawGoals.carbs), fat: pos(rawGoals.fat),
    // Profile fiber goal wins over a stale saved default, then
    // the age and basis formula. Never a flat invented 30.
    fiber: reportFiberGoalG(rawProfile, rawGoals),
    waterMl: pos(rawGoals.waterMl) || undefined,
  };
  let mealCount = 0;
  const dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${range.start}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
  // Future weigh ins never enter this report: latest, journey
  // and the trend chart all stop at the report week end.
  const allWeights = objectRows(diary.weights)
    .filter(w => isValidDateString(w.date) && w.date <= range.end && num(w.weight) > 0)
    .map(w => ({ ...w, weight: num(w.weight) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const weekWeights = allWeights.filter(w => inRange(w.date, range));

  const micros = {};
  const microCoverageTotals = {};
  let microMatched = 0;
  const foods = new Map();
  const days = dates.map(date => ({
    date, calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, fiberCoverage: 0, meals: 0,
    waterMl: 0, waterLogCount: 0,
    foodWaterMl: 0,
    foodWaterKnownMeals: 0,
    sleepHours: null,
  }));
  const byDate = new Map(days.map(d => [d.date, d]));
  for (const water of objectRows(diary.waterLogs)) {
    const date = water.date;
    if (!inRange(date, range)) continue;
    const day = byDate.get(date);
    if (!day) continue;
    const amount = water.amountMl;
    day.waterMl += pos(amount);
    if ((typeof amount === 'number' || typeof amount === 'string')
      && String(amount).trim() !== '' && Number.isFinite(Number(amount))
      && Number(amount) >= 0) day.waterLogCount++;
  }
  const sleepLogs = [];
  let sleepTotal = 0;
  for (const sleep of objectRows(diary.sleepLogs)) {
    const date = sleep.date;
    if (!inRange(date, range)) continue;
    sleepLogs.push(sleep);
    const hours = pos(sleep.hours);
    sleepTotal += hours;
    const day = byDate.get(date);
    if (day) day.sleepHours = ((day.sleepHours || 0) + hours) || null;
  }
  // Cache a failed read only within this report. A later report
  // can retry a transient file error, but each report reads at most once.
  let reportCatalogue;
  const getCatalogue = () => reportCatalogue ??= reportMicroCatalogue();
  for (const log of Array.isArray(diary.logs) ? diary.logs : []) {
    if (!isObject(log)) continue;
    const date = log.date;
    if (!inRange(date, range)) continue;
    mealCount++;
    const macros = log.macros;
    const m = isObject(macros) ? macros : {};
    const day = byDate.get(date);
    if (day) {
      day.calories += pos(m.calories); day.protein += pos(m.protein);
      day.carbs += pos(m.carbs); day.fat += pos(m.fat); day.meals += 1;
      // Food water counts toward hydration exactly like the app.
      // An absent value is unknown, never a known zero, so coverage
      // is tracked beside the sum.
      const water = log.waterMl;
      const amount = (typeof water === 'number' || typeof water === 'string')
        && String(water).trim() !== '' ? Number(water) : NaN;
      if (Number.isFinite(amount) && amount >= 0) {
        day.foodWaterMl += amount;
        day.foodWaterKnownMeals += 1;
      }
    }
    const foodName = typeof log.name === 'string' && log.name.trim() ? log.name.trim().slice(0, 120) : 'Food';
    foods.set(foodName, (foods.get(foodName) || 0) + 1);
    const micro = microFor(log, getCatalogue);
    if (micro) {
      microMatched += 1;
      for (const [key, value] of Object.entries(micro.values)) micros[key] = (micros[key] || 0) + value;
      for (const [key, value] of Object.entries(micro.coverage)) microCoverageTotals[key] = (microCoverageTotals[key] || 0) + value;
      if (day) {
        day.fiber += micro.values.fiber_g || 0;
        day.fiberCoverage += micro.coverage.fiber_g || 0;
      }
    }
  }
  const logged = days.filter(d => d.meals > 0);
  const sum = key => days.reduce((s, d) => s + d[key], 0);
  const avgLogged = key => logged.length ? sum(key) / logged.length : 0;
  const weight = num(profile.weight) || (allWeights.at(-1)?.weight ?? null);
  const height = num(profile.height) || null;
  const bmi = weight && height ? weight / ((height / 100) ** 2) : null;
  const rawBodyFat = profile.bodyFatPct;
  const hasValidBodyFat = typeof rawBodyFat === 'number' && Number.isFinite(rawBodyFat) && rawBodyFat >= 5 && rawBodyFat <= 60;
  let bmr = null;
  if (weight && hasValidBodyFat) {
    bmr = Math.round(370 + 21.6 * weight * (1 - rawBodyFat / 100));
  } else if (weight && height && num(profile.age)) {
    bmr = Math.round(10 * weight + 6.25 * height - 5 * num(profile.age) + (profile.sex === 'male' ? 5 : profile.sex === 'female' ? -161 : profile.sex === 'transgender' && profile.calculationBasis === 'male' ? 5 : profile.sex === 'transgender' && profile.calculationBasis === 'female' ? -161 : -78));
  }
  const rawActivity = num(profile.activity) || 1.375;
  const normalizedActivity = rawActivity === 1.55 ? 1.45 : rawActivity === 1.725 ? 1.625 : rawActivity === 1.9 ? 1.8 : rawActivity;
  const maintenance = bmr ? Math.round(bmr * normalizedActivity) : null;
  // Coverage never rounds a partial week to full or a tiny
  // known part to zero: 199 of 200 logs is 99.5 percent, one
  // known log in a thousand is 0.1 percent, and both stay
  // partial floors instead of exact totals.
  const coverageRawFor = key => mealCount
    ? Math.min(1, Math.max(0, (microCoverageTotals[key] || 0) / mealCount)) : 0;
  const coveragePctFor = key => {
    const raw = coverageRawFor(key);
    if (raw <= 0) return 0;
    if (raw >= 1) return 100;
    return Math.min(99.9, Math.max(0.1, Math.round(raw * 1000) / 10));
  };
  for (const day of days) {
    day.fiberCoveragePct = day.meals
      ? Math.min(100, Math.round((day.fiberCoverage / day.meals) * 1000) / 10) : 0;
    if (day.meals && day.fiberCoverage > 0 && day.fiberCoverage < day.meals) {
      day.fiberCoveragePct = Math.min(99.9, Math.max(0.1, day.fiberCoveragePct));
    }
    day.fiberPartial = day.meals > 0 && day.fiberCoverage > 0 && day.fiberCoverage < day.meals;
    delete day.fiberCoverage;
    day.hydrationMl = Math.round(day.waterMl + day.foodWaterMl);
    day.foodWaterCoveragePct = day.meals
      ? Math.round((day.foodWaterKnownMeals / day.meals) * 1000) / 10 : 0;
    if (day.meals && day.foodWaterKnownMeals > 0 && day.foodWaterKnownMeals < day.meals) {
      day.foodWaterCoveragePct = Math.min(99.9, Math.max(0.1, day.foodWaterCoveragePct));
    }
    // Same floor rule as the app. Hydration is only a floor when a
    // logged food has unknown water, or a day has neither a water
    // log nor fully known food water. Unknown never reads as zero.
    day.hydrationIsFloor = day.foodWaterKnownMeals < day.meals
      || (!day.waterLogCount && !(day.meals > 0 && day.foodWaterKnownMeals === day.meals));
  }
  const fiberCoveragePct = coveragePctFor('fiber_g');
  const fiberPartial = coverageRawFor('fiber_g') > 0 && coverageRawFor('fiber_g') < 1;
  const foodWaterKnownMeals = sum('foodWaterKnownMeals');
  const foodWaterCoveragePct = mealCount
    ? Math.min(99.9, Math.max(foodWaterKnownMeals ? 0.1 : 0,
      Math.round((foodWaterKnownMeals / mealCount) * 1000) / 10))
    : 0;
  const totals = {
    calories: Math.round(sum('calories')), protein: Math.round(sum('protein')),
    carbs: Math.round(sum('carbs')), fat: Math.round(sum('fat')),
    fiber: micros.fiber_g === undefined ? null : Math.round(micros.fiber_g * 10) / 10,
    fiberCoveragePct, fiberPartial,
    waterMl: Math.round(sum('waterMl')), foodWaterMl: Math.round(sum('foodWaterMl')),
    hydrationMl: Math.round(sum('waterMl') + sum('foodWaterMl')),
    hydrationIsFloor: days.some(day => day.hydrationIsFloor),
    foodWaterCoveragePct: foodWaterKnownMeals === mealCount && mealCount
      ? 100 : foodWaterCoveragePct,
    foodWaterKnownMeals,
  };
  const deficitKcal = maintenance && logged.length ? Math.round(maintenance * logged.length - totals.calories) : null;
  const microRows = MICRO_TARGETS.map(t => {
    const value = micros[t.key] === undefined ? null : Math.round(micros[t.key] * 10) / 10;
    const dailyTarget = t.key === 'fiber_g' ? goals.fiber : t.rda;
    const weeklyTarget = Math.round(dailyTarget * 7 * 10) / 10;
    const coveragePct = coveragePctFor(t.key);
    const known = coverageRawFor(t.key) > 0 && value !== null;
    return {
      ...t, value, weeklyTarget, coveragePct, known,
      partial: known && coverageRawFor(t.key) < 1,
      pct: known ? Math.min(100, Math.round(value / weeklyTarget * 100)) : 0,
    };
  });
  const microCoveragePct = microRows.length ? Math.round(microRows.reduce((sum, row) => sum + row.coveragePct, 0) / microRows.length) : 0;
  const category = keys => {
    const rows = microRows.filter(r => keys.includes(r.key));
    const knownRows = rows.filter(r => r.known);
    return {
      rows,
      pct: knownRows.length ? Math.round(knownRows.reduce((s, r) => s + r.pct, 0) / knownRows.length) : 0,
      partial: knownRows.some(row => row.partial),
    };
  };
  return {
    range, profile, goals,
    name: typeof profile.displayName === 'string' && profile.displayName.trim() ? profile.displayName.trim().slice(0, 80) : 'Friend',
    loggedDays: logged.length, meals: mealCount, days, totals,
    average: {
      calories: Math.round(avgLogged('calories')), protein: Math.round(avgLogged('protein')),
      carbs: Math.round(avgLogged('carbs')), fat: Math.round(avgLogged('fat')),
      fiber: micros.fiber_g === undefined ? null : Math.round(avgLogged('fiber') * 10) / 10,
    },
    topFoods: [...foods.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, count]) => ({ name, count })),
    waterAverageMl: Math.round(totals.hydrationMl / 7),
    weight, height, bmi: bmi ? Math.round(bmi * 10) / 10 : null,
    bmr: bmr ? Math.round(bmr) : null, maintenance, deficitKcal,
    estimatedKg: deficitKcal !== null ? Math.round(deficitKcal / 7700 * 100) / 100 : null,
    startWeight: num(profile.startWeight) || allWeights[0]?.weight || weight,
    latestWeight: allWeights.at(-1)?.weight || weight,
    goalWeight: num(profile.targetWeight) || null,
    allWeights, weekWeights,
    weightChangeKg: weekWeights.length >= 2
      ? Math.round((weekWeights.at(-1).weight - weekWeights[0].weight) * 10) / 10 : null,
    micros, microRows, microMatched, microTotalEntries: mealCount, microCoveragePct,
    fiberCoveragePct, fiberPartial,
    categories: {
      bone: category(['vitamin_d_mcg', 'vitamin_k_mcg', 'magnesium_mg', 'calcium_mg', 'zinc_mg']),
      blood: category(['iron_mg', 'zinc_mg', 'vitamin_k_mcg', 'vitamin_b12_mcg', 'folate_mcg']),
      cognitive: category(['magnesium_mg', 'vitamin_a_mcg', 'vitamin_b6_mg', 'vitamin_b1_mg', 'vitamin_b12_mcg']),
    },
    sleepLogs,
    sleepTotal: Math.round(sleepTotal * 10) / 10,
    sleepAverage: sleepLogs.length ? Math.round(sleepTotal / sleepLogs.length * 10) / 10 : null,
    routines: objectRows(diary.routines),
    bodyLogs: objectRows(diary.bodyLogs).filter(w => inRange(w.date, range)),
    biomarkers: objectRows(diary.biomarkers).filter(w => inRange(w.date, range)),
    completedDays: Array.isArray(diary.completedDays) ? diary.completedDays.filter(d => inRange(d, range)).length : 0,
  };
}

export function reportLines(report) {
  const lines = [
    'Oakawol Calorie Tracker', 'Your weekly report',
    `${report.range.start} to ${report.range.end}`, '',
    `Hello ${report.name},`,
    `You logged ${report.meals} meals on ${report.loggedDays} of 7 days.`, '',
    'Daily averages on logged days',
    `Calories: ${report.average.calories} kcal${report.goals.calories ? ` (goal ${report.goals.calories})` : ''}`,
    `Protein: ${report.average.protein} g${report.goals.protein ? ` (goal ${report.goals.protein} g)` : ''}`,
    `Carbs: ${report.average.carbs} g`, `Fat: ${report.average.fat} g`,
    `Fiber estimate: ${report.average.fiber === null ? 'unknown' : report.fiberPartial ? `at least ${report.average.fiber} g a day, partial ${report.fiberCoveragePct} percent coverage` : `${report.average.fiber} g`}`,
    `Water logged: ${report.totals.waterMl} ml this week`,
    `Water in food: ${report.meals && report.totals.foodWaterKnownMeals ? `${report.totals.foodWaterCoveragePct < 100 ? 'at least ' : ''}${report.totals.foodWaterMl} ml, ${report.totals.foodWaterCoveragePct} percent coverage` : 'unknown'}`,
    `Hydration: ${report.totals.hydrationIsFloor ? 'at least ' : ''}${report.totals.hydrationMl} ml this week${report.totals.hydrationIsFloor ? ', some water is unknown' : ''}`,
  ];
  if (report.weightChangeKg !== null) lines.push(`Weight change this week: ${report.weightChangeKg > 0 ? '+' : ''}${report.weightChangeKg} kg`);
  lines.push('', 'Day by day');
  for (const day of report.days) {
    lines.push(day.meals
      ? `${day.date}: ${Math.round(day.calories)} kcal, protein ${Math.round(day.protein)} g, ${day.meals} meals`
      : `${day.date}: not recorded`);
  }
  lines.push('', 'Foods you enjoyed most');
  if (!report.topFoods.length) lines.push('Nothing logged yet.');
  for (const food of report.topFoods) lines.push(`${food.name}: ${food.count} times`);
  lines.push('', 'Small steps still move you forward. Keep going at your pace.', '', 'Oakawol Calorie Tracker');
  return lines;
}

// ---- Vector canvas -------------------------------------------------------
const C = {
  parchment: [1, 0.965, 0.886], card: [1, 0.992, 0.961], ink: [0.231, 0.141, 0.075],
  muted: [0.45, 0.34, 0.23], wood: [0.541, 0.353, 0.169], woodDark: [0.35, 0.21, 0.09],
  border: [0.851, 0.725, 0.541], coral: [0.78, 0.318, 0.173], green: [0.243, 0.486, 0.31],
  yellow: [0.89, 0.627, 0.031], blue: [0.18, 0.431, 0.553], cream: [1, 0.941, 0.808],
  track: [0.91, 0.85, 0.72], white: [1, 1, 1], red: [0.75, 0.16, 0.12],
};
const esc = text => String(text ?? '')
  .replace(/[×]/g, 'x').replace(/[·•]/g, ' ').replace(/[–—]/g, ' ')
  .replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  .replace(/[^\x20-\x7E]/g, '');
// Lazily reuse the five fixed PDF formatters rather than reconstruct
// locale formatters for every label on every PDF. No work at server start.
let pdfIntegerFormatter;
let pdfDecimalFormatter;
let pdfTwoDecimalFormatter;
let pdfDateFormatter;
let pdfDayFormatter;
const fmt = (v, digits = 0) => {
  const amount = Number(v || 0);
  if (digits === 0) return (pdfIntegerFormatter ??= new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 })).format(amount);
  if (digits === 1) return (pdfDecimalFormatter ??= new Intl.NumberFormat('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })).format(amount);
  if (digits === 2) return (pdfTwoDecimalFormatter ??= new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })).format(amount);
  return amount.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};
const prettyDate = iso => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? 'Invalid Date' : (pdfDateFormatter ??= new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })).format(d);
};
const dayLabel = iso => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? 'Invalid Date' : (pdfDayFormatter ??= new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' })).format(d);
};

class Canvas {
  constructor() { this.ops = []; }
  color(c, stroke = false) { this.ops.push(`${c.join(' ')} ${stroke ? 'RG' : 'rg'}`); return this; }
  rect(x, y, w, h, fill, stroke, lw = 1) {
    if (fill) this.color(fill);
    if (stroke) { this.color(stroke, true); this.ops.push(`${lw} w`); }
    this.ops.push(`${x} ${y} ${w} ${h} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`);
    return this;
  }
  rrect(x, y, w, h, r, fill, stroke, lw = 1.2) {
    if (fill) this.color(fill);
    if (stroke) { this.color(stroke, true); this.ops.push(`${lw} w`); }
    const k = 0.5523 * r;
    this.ops.push([
      `${x + r} ${y} m`, `${x + w - r} ${y} l`,
      `${x + w - r + k} ${y} ${x + w} ${y + r - k} ${x + w} ${y + r} c`,
      `${x + w} ${y + h - r} l`,
      `${x + w} ${y + h - r + k} ${x + w - r + k} ${y + h} ${x + w - r} ${y + h} c`,
      `${x + r} ${y + h} l`,
      `${x + r - k} ${y + h} ${x} ${y + h - r + k} ${x} ${y + h - r} c`,
      `${x} ${y + r} l`,
      `${x} ${y + r - k} ${x + r - k} ${y} ${x + r} ${y} c`,
      fill && stroke ? 'B' : fill ? 'f' : 'S',
    ].join('\n'));
    return this;
  }
  circle(cx, cy, r, fill, stroke, lw = 1.2) {
    if (fill) this.color(fill);
    if (stroke) { this.color(stroke, true); this.ops.push(`${lw} w`); }
    const k = 0.5523 * r;
    this.ops.push([
      `${cx + r} ${cy} m`,
      `${cx + r} ${cy + k} ${cx + k} ${cy + r} ${cx} ${cy + r} c`,
      `${cx - k} ${cy + r} ${cx - r} ${cy + k} ${cx - r} ${cy} c`,
      `${cx - r} ${cy - k} ${cx - k} ${cy - r} ${cx} ${cy - r} c`,
      `${cx + k} ${cy - r} ${cx + r} ${cy - k} ${cx + r} ${cy} c`,
      fill && stroke ? 'B' : fill ? 'f' : 'S',
    ].join('\n'));
    return this;
  }
  line(x1, y1, x2, y2, stroke, lw = 1, dash = null) {
    this.color(stroke, true);
    this.ops.push(`${lw} w ${dash ? `[${dash}] 0 d` : '[] 0 d'} ${x1} ${y1} m ${x2} ${y2} l S [] 0 d`);
    return this;
  }
  text(str, x, y, size = 11, bold = false, color = C.ink, align = 'left') {
    const s = esc(str);
    const width = s.length * size * (bold ? 0.56 : 0.5);
    const tx = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
    this.color(color);
    this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${tx.toFixed(1)} ${y} Td (${s}) Tj ET`);
    return this;
  }
  wrap(str, x, y, maxWidth, size = 11, bold = false, color = C.ink, leading = null, align = 'left') {
    const charW = size * (bold ? 0.56 : 0.5);
    const maxChars = Math.max(8, Math.floor(maxWidth / charW));
    const words = String(str).split(/\s+/);
    const lines = [];
    let current = '';
    for (const word of words) {
      if ((current + ' ' + word).trim().length > maxChars && current) { lines.push(current); current = word; }
      else current = (current + ' ' + word).trim();
    }
    if (current) lines.push(current);
    lines.forEach((line, i) => this.text(line, align === 'center' ? x + maxWidth / 2 : x, y - i * (leading || size * 1.45), size, bold, color, align));
    return y - lines.length * (leading || size * 1.45);
  }
  bar(x, y, w, h, ratio, fill) {
    this.rrect(x, y, w, h, h / 2, C.track);
    const fw = Math.max(0, Math.min(1, ratio || 0)) * w;
    if (fw > 2) this.rrect(x, y, Math.max(fw, h), h, h / 2, fill);
    return this;
  }
  ring(cx, cy, r, ratio, color, label, sub) {
    this.circle(cx, cy, r, null, C.track, 7);
    const steps = Math.max(2, Math.round(48 * Math.min(1, Math.max(0, ratio))));
    this.color(color, true);
    this.ops.push('7 w 1 J');
    let path = '';
    for (let i = 0; i <= steps; i++) {
      const a = Math.PI / 2 - (i / 48) * Math.PI * 2;
      path += `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)} ${i === 0 ? 'm' : 'l'} `;
    }
    this.ops.push(`${path} S`);
    this.text(label, cx, cy + 2, 15, true, C.ink, 'center');
    this.text(sub, cx, cy - 13, 8.5, false, C.muted, 'center');
    return this;
  }
  // The current app logo only, embedded as an image XObject from
  // the assets/icon.png derivative in app-logo.mjs. No vector
  // stand in logo is drawn anywhere in the report.
  logo(x, y, size) {
    this.ops.push(`q ${size} 0 0 ${size} ${x} ${y} cm /Logo Do Q`);
    return this;
  }
  stream() { return this.ops.join('\n'); }
}

function pageShell(report, title, pageNo, totalPages) {
  const p = new Canvas();
  p.rect(0, 0, 595, 842, C.parchment);
  // faint pixel garden dots
  for (let x = 24; x < 580; x += 56) for (let y = 36; y < 740; y += 56) p.rect(x, y, 2.4, 2.4, [0.93, 0.85, 0.68]);
  // wooden board header
  p.rect(0, 766, 595, 76, C.wood);
  p.rect(0, 766, 595, 5, C.woodDark);
  for (let x = 0; x < 595; x += 74) p.line(x, 771, x, 842, [0.47, 0.3, 0.14], 1.4);
  p.rrect(34, 780, 48, 48, 10, C.cream, C.woodDark, 2);
  p.logo(37, 783, 42);
  p.text('Oakawol Calorie Tracker', 96, 808, 19, true, C.white);
  p.text(`Weekly Report  |  ${prettyDate(report.range.start)} to ${prettyDate(report.range.end)}`, 96, 786, 11, false, C.cream);
  p.text(title.toUpperCase(), 561, 800, 13, true, C.cream, 'right');
  p.text(`Page ${pageNo} of ${totalPages}`, 561, 34, 9, false, C.muted, 'right');
  p.text('Made from your synced diary. Estimates are labelled.', 34, 34, 9, false, C.muted);
  return p;
}
function card(p, x, y, w, h) { p.rrect(x, y, w, h, 14, C.card, C.border, 1.4); }
function sectionTitle(p, text, y) {
  p.text(text, 297.5, y, 19, true, C.woodDark, 'center');
  p.rect(257, y - 10, 81, 4, C.coral);
}
function chartCard(p, x, y, w, h, title, totalText, values, goal, color, unit) {
  card(p, x, y, w, h);
  p.circle(x + 20, y + h - 24, 7, color);
  p.text(title, x + 34, y + h - 29, 12.5, true);
  p.text(totalText, x + w - 14, y + h - 29, 10.5, true, C.muted, 'right');
  const plotX = x + 36, plotW = w - 54, base = y + 34, plotH = h - 92;
  const max = Math.max(goal || 0, ...values, 1) * 1.12;
  for (let i = 0; i <= 3; i++) {
    const gy = base + plotH * i / 3;
    p.line(plotX, gy, plotX + plotW, gy, [0.9, 0.83, 0.7], 0.7);
    p.text(fmt(max * i / 3), plotX - 3, gy - 3, 7, false, C.muted, 'right');
  }
  if (goal) {
    const gy = base + plotH * Math.min(1, goal / max);
    p.line(plotX, gy, plotX + plotW, gy, C.woodDark, 1.1, '5 4');
    p.text(`goal ${fmt(goal)}${unit}`, plotX + plotW, gy + 4, 7.5, false, C.woodDark, 'right');
  }
  const slot = plotW / 7;
  values.forEach((value, i) => {
    const bh = Math.max(value > 0 ? 4 : 0, plotH * value / max);
    if (bh) p.rrect(plotX + i * slot + slot * 0.24, base, slot * 0.52, bh, 3, color);
    else p.rect(plotX + i * slot + slot * 0.24, base, slot * 0.52, 2, C.track);
  });
  return p;
}
function dayLabels(p, report, x, y, w) {
  const slot = (w - 54) / 7;
  report.days.forEach((day, i) => {
    p.text(dayLabel(day.date).slice(0, 2), x + 36 + i * slot + slot / 2, y, 8, false, C.muted, 'center');
  });
}

function summaryPage(report, pageNo, total) {
  const p = pageShell(report, 'Summary', pageNo, total);
  const profile = report.profile;
  card(p, 34, 640, 527, 104);
  p.rrect(58, 658, 68, 68, 14, C.cream, C.border, 2);
  p.logo(62, 662, 60);
  const fittedName = pdfNameFit(report.name, 174, 17);
  p.text(fittedName.text, 146, 712, fittedName.size, true);
  p.text(profile.goal === 'lose' ? 'Goal: Lose weight' : profile.goal === 'gain' ? 'Goal: Gain weight' : 'Goal: Maintain weight', 146, 690, 11, false, C.muted);
  p.text(`${report.loggedDays} of 7 days logged  |  ${report.meals} meals`, 146, 668, 11, true, C.green);
  const stats = [
    ['Weight', report.weight ? `${fmt(report.weight, 1)} kg` : 'Not recorded'],
    ['Height', report.height ? `${fmt(report.height)} cm` : 'Not recorded'],
    ['Age', profile.age ? `${profile.age}` : 'Unknown'],
    ['BMR', report.bmr ? `${fmt(report.bmr)} kcal` : 'Unknown'],
    ['BMI', report.bmi ? `${report.bmi}` : 'Unknown'],
    ['Maintenance', report.maintenance ? `${fmt(report.maintenance)} kcal` : 'Unknown'],
  ];
  stats.forEach(([label, value], i) => {
    const x = 330 + (i % 3) * 78, y = 714 - Math.floor(i / 3) * 38;
    p.text(label, x, y, 9, false, C.muted);
    p.text(value, x, y - 16, 11.5, true);
  });
  // journey
  card(p, 34, 548, 527, 76);
  p.text('Weight journey', 54, 598, 12.5, true);
  const start = report.startWeight, latest = report.latestWeight, goal = report.goalWeight;
  p.text(`First recorded: ${start ? fmt(start, 1) + ' kg' : 'Unknown'}`, 54, 578, 10.5, false, C.muted);
  p.text(`Latest: ${latest ? fmt(latest, 1) + ' kg' : 'Unknown'}`, 297, 578, 10.5, true, C.coral, 'center');
  p.text(`Goal: ${goal ? fmt(goal, 1) + ' kg' : 'Unknown'}`, 541, 578, 10.5, false, C.muted, 'right');
  // Signed percent: moving away from the goal reads negative,
  // overshoot reads over 100, missing numbers read Unknown.
  // Only the bar is clamped to its track.
  const journeyPercent = signedJourneyPercent(start, latest, goal);
  const ratio = journeyPercent === null ? 0 : Math.max(0, Math.min(1, journeyPercent / 100));
  p.bar(54, 556, 487, 10, ratio, C.coral);
  p.text(journeyPercent === null ? 'Unknown' : `${journeyPercent}% of the way`, 541, 598, 10.5, true, C.coral, 'right');

  sectionTitle(p, 'SUMMARY', 512);
  const summary = report.loggedDays === 0
    ? 'No meals were synced this week, so this report cannot judge your nutrition honestly yet. One honest log restarts the garden.'
    : `You logged ${report.meals} meals on ${report.loggedDays} of 7 days. On logged days you averaged ${fmt(report.average.calories)} kcal and ${fmt(report.average.protein)} g protein against goals of ${fmt(report.goals.calories)} kcal and ${fmt(report.goals.protein)} g. ${report.loggedDays < 5 ? 'More logged days will make every number in this report sharper.' : 'That consistency makes these averages trustworthy.'}`;
  p.wrap(summary, 54, 486, 487, 12, false, C.ink, 18, 'center');
  if (report.deficitKcal !== null) {
    p.rrect(54, 388, 487, 52, 12, [0.92, 0.95, 0.88], C.border, 1.2);
    const verb = report.deficitKcal >= 0 ? 'deficit' : 'surplus';
    p.wrap(`On logged days only, you were in an estimated ${fmt(Math.abs(report.deficitKcal))} kcal ${verb} against maintenance, about ${fmt(Math.abs(report.estimatedKg), 2)} kg of weight change. Unlogged days are not counted.`,
      74, 424, 447, 11, true, C.woodDark, 15, 'center');
  }
  const cards = [
    ['Calories', `${fmt((report.goals.calories || 0) * 7)} kcal`, 'Weekly goal', `${fmt(report.totals.calories)} kcal`, 'Logged', C.coral],
    ['Protein', `${fmt((report.goals.protein || 0) * 7)} g`, 'Weekly goal', `${fmt(report.totals.protein)} g`, 'Logged', C.yellow],
    ['Fiber', `${fmt(report.goals.fiber * 7)} g`, 'Weekly goal', report.totals.fiber === null ? 'Unknown' : `${report.totals.fiberPartial ? 'at least ' : ''}${fmt(report.totals.fiber, 1)} g`, report.totals.fiberPartial ? 'Partial estimate' : 'Estimated', C.green],
  ];
  cards.forEach(([title, goalV, goalL, loggedV, loggedL, color], i) => {
    const x = 34 + i * 179;
    card(p, x, 238, 169, 132);
    p.circle(x + 26, 340, 13, color);
    p.text(title, x + 48, 334, 13, true);
    p.text(goalL, x + 18, 306, 9.5, false, C.muted);
    p.text(goalV, x + 18, 284, 16, true);
    p.line(x + 18, 272, x + 151, 272, C.border, 1);
    p.text(loggedL, x + 18, 258, 9.5, false, C.muted);
    p.text(loggedV, x + 92, 258, 13, true, color);
  });
  card(p, 34, 128, 527, 88);
  p.text('Also this week', 54, 190, 12.5, true);
  const also = [
    ['Hydration', `${report.totals.hydrationIsFloor ? 'at least ' : ''}${fmt(report.totals.hydrationMl / 1000, 1)} L`],
    ['Meals', `${report.meals}`],
    ['Logged days', `${report.loggedDays} of 7`],
    ['Days completed', `${report.completedDays}`],
  ];
  also.forEach(([label, value], i) => {
    const x = 54 + i * 128;
    p.text(value, x, 162, 17, true, C.woodDark);
    p.text(label, x, 144, 9.5, false, C.muted);
  });
  p.wrap('Please note: nutrition and micronutrient figures are estimates from your logged foods. This report only uses data synced to your Oakawol account.',
    54, 104, 487, 9.5, false, C.muted, 14, 'center');
  return p;
}

function nutritionPage(report, pageNo, total) {
  const p = pageShell(report, 'Nutrition', pageNo, total);
  sectionTitle(p, 'NUTRITION', 728);
  const waterGoalL = (report.profile.waterGoalMl || report.goals.waterMl || 2500) / 1000;
  const charts = [
    [34, 520, 'Calories', `Total: ${fmt(report.totals.calories)} kcal`, report.days.map(d => Math.round(d.calories)), report.goals.calories, C.coral, ''],
    [304, 520, 'Protein', `Total: ${fmt(report.totals.protein)} g`, report.days.map(d => Math.round(d.protein)), report.goals.protein, C.yellow, 'g'],
    [34, 330, 'Fiber (est.)', report.totals.fiber === null ? 'Total: Unknown' : `Total: ${report.totals.fiberPartial ? 'at least ' : ''}${fmt(report.totals.fiber, 1)} g`, report.days.map(d => Math.round(d.fiber * 10) / 10), report.goals.fiber, C.green, 'g'],
    [304, 330, 'Hydration', `Total: ${report.totals.hydrationIsFloor ? 'at least ' : ''}${fmt(report.totals.hydrationMl / 1000, 1)} L`, report.days.map(d => Math.round(d.hydrationMl / 100) / 10), waterGoalL, C.blue, 'L'],
  ];
  for (const [x, y, title, totalText, values, goal, color, unit] of charts) {
    chartCard(p, x, y, 257, 176, title, totalText, values, goal, color, unit);
    dayLabels(p, report, x, y + 16, 257);
  }
  const good = [];
  const better = [];
  if (report.topFoods.length) good.push(`Your most logged foods were ${report.topFoods.slice(0, 3).map(f => f.name).join(', ')}. Repeat favourites make logging faster and steadier.`);
  if (report.average.protein >= (report.goals.protein || 0) && report.loggedDays) good.push(`Protein averaged ${fmt(report.average.protein)} g on logged days, at or above your ${fmt(report.goals.protein)} g goal. That protects muscle while weight moves.`);
  if (report.microMatched) good.push(`Micronutrients could be estimated from ${report.microMatched} matched foods, so the next page is grounded in your real meals.`);
  if (!good.length) good.push('Log your first meals and this section will name your real wins.');
  if (report.loggedDays < 7) better.push(`Only ${report.loggedDays} of 7 days have food logs. Averages cannot see unlogged days, so log even roughly on busy days.`);
  if (report.loggedDays && report.average.protein < (report.goals.protein || 0)) better.push(`Protein averaged ${fmt(report.average.protein)} g against a ${fmt(report.goals.protein)} g goal. Add about ${Math.max(10, report.goals.protein - report.average.protein)} g a day with paneer, soya, dal, curd or eggs.`);
  if (!report.totals.hydrationMl) better.push('No water was logged this week. Tap the water card in the app so hydration shows up here.');
  else if (report.totals.hydrationIsFloor) better.push(`Hydration is at least ${fmt(report.totals.hydrationMl / 1000, 1)} litres counting water in food, with ${report.totals.foodWaterCoveragePct} percent food water coverage. Some water stays unknown.`);
  const sugar = report.micros.sugar_g || 0;
  if (sugar > 50 * Math.max(1, report.loggedDays)) better.push(`Estimated sugar reached ${fmt(sugar)} g across logged foods. Watch sweet drinks and desserts first.`);
  if (!better.length) better.push('Keep the rhythm. Small trims beat big bans.');
  p.text('Top things which were good:', 34, 292, 13, true, C.green);
  let y = 270;
  for (const item of good.slice(0, 3)) { p.circle(42, y + 4, 3, C.green); y = p.wrap(item, 56, y, 505, 11, false, C.ink, 16) - 8; }
  p.text('Top things that could be better:', 34, y - 6, 13, true, C.coral);
  y -= 28;
  for (const item of better.slice(0, 3)) { p.circle(42, y + 4, 3, C.coral); y = p.wrap(item, 56, y, 505, 11, false, C.ink, 16) - 8; }
  return p;
}

function microPage(report, pageNo, total) {
  const p = pageShell(report, 'Micronutrients', pageNo, total);
  sectionTitle(p, 'MICRONUTRIENTS', 728);
  p.wrap(report.microMatched
    ? `Estimated from ${report.microMatched} of ${report.microTotalEntries} logged foods. Coverage ${report.microCoveragePct} percent. Unknown nutrients stay blank.`
    : 'No matched foods this week, so micronutrients cannot be estimated honestly yet.',
  54, 700, 487, 10.5, false, C.muted, 15, 'center');
  const cats = [
    ['Bone Health', report.categories.bone, C.blue],
    ['Blood Health', report.categories.blood, C.coral],
    ['Cognitive Health', report.categories.cognitive, C.green],
  ];
  cats.forEach(([title, cat, color], ci) => {
    const y = 560 - ci * 132;
    card(p, 34, y, 252, 120);
    p.text(title, 50, y + 92, 13.5, true, color);
    p.text(`${cat.pct}% avg`, 270, y + 92, 11, true, color, 'right');
    cat.rows.slice(0, 5).forEach((row, i) => {
      const ry = y + 66 - i * 15;
      p.text(row.label, 50, ry, 9.5, false);
      p.bar(140, ry - 1, 62, 6, row.pct / 100, row.pct >= 50 ? C.green : row.pct >= 20 ? C.yellow : C.coral);
      p.text(row.known ? `${row.pct}%` : 'Unknown', 270, ry, 9.5, true, C.muted, 'right');
    });
  });
  card(p, 300, 176, 261, 496);
  p.text('Vitamins and Minerals Raw Data', 316, 646, 12.5, true);
  let y = 622;
  for (const group of ['vitamins', 'minerals', 'other']) {
    p.text(group === 'other' ? 'Fiber, sugar and limits' : group[0].toUpperCase() + group.slice(1), 316, y, 11, true, C.blue);
    y -= 17;
    for (const row of report.microRows.filter(r => r.group === group)) {
      p.text(row.label, 316, y, 8.8, false);
      p.bar(392, y - 1, 62, 5.5, row.pct / 100, row.pct >= 50 ? C.green : row.pct >= 20 ? C.yellow : C.coral);
      p.text(row.known ? `${row.partial ? 'at least ' : ''}${fmt(row.value, row.value < 10 ? 1 : 0)} / ${fmt(row.weeklyTarget)} ${row.unit}` : 'Unknown', 545, y, 7.8, false, C.muted, 'right');
      y -= 14.5;
    }
    y -= 8;
  }
  p.ring(92, 104, 34, report.categories.bone.pct / 100, C.blue, `${report.categories.bone.pct}%`, 'Bone');
  p.ring(172, 104, 34, report.categories.blood.pct / 100, C.coral, `${report.categories.blood.pct}%`, 'Blood');
  p.ring(252, 104, 34, report.categories.cognitive.pct / 100, C.green, `${report.categories.cognitive.pct}%`, 'Cognitive');
  const low = report.microRows.filter(r => r.group !== 'other' && r.known).sort((a, b) => a.pct - b.pct).slice(0, 4);
  p.wrap(low.length && report.microMatched
    ? `Lowest this week: ${low.map(r => r.label).join(', ')}. Colourful plates with leafy greens, fruit, nuts, seeds and dairy or fortified alternatives close most gaps.`
    : 'Log matched whole foods and your lowest nutrients will appear here with food ideas.',
  316, 128, 229, 10.5, false, C.ink, 15);
  return p;
}

function activityPage(report, pageNo, total) {
  const p = pageShell(report, 'Activity', pageNo, total);
  sectionTitle(p, 'ACTIVITY', 728);
  card(p, 34, 520, 527, 160);
  p.text('Steps', 54, 640, 14, true);
  p.wrap(`Daily steps goal: ${fmt(report.profile.dailyStepsGoal || 8000)}. Steps live in Apple Health on your phone and are not synced to this email report yet, so no step total is invented here. A short walk after meals is the easiest real movement win.`,
    54, 612, 487, 12, false, C.ink, 18);
  p.wrap('Post meal walks help digestion and make the daily goal feel smaller. Ten calm minutes after one meal is a strong start.',
    54, 556, 487, 11.5, false, C.muted, 17);
  card(p, 34, 330, 257, 160);
  p.text('Movement base', 54, 450, 13, true, C.blue);
  p.text(`${report.loggedDays} of 7`, 54, 408, 28, true, C.blue);
  p.wrap('days with food logged. Honest logs make activity guidance more useful each week.', 54, 378, 217, 11, false, C.muted, 16);
  card(p, 304, 330, 257, 160);
  p.text('Hydration support', 324, 450, 13, true, C.green);
  p.text(`${report.totals.hydrationIsFloor ? 'at least ' : ''}${fmt(report.totals.hydrationMl / 1000, 1)} L`, 324, 408, 28, true, C.green);
  p.wrap('hydration this week counting water in food. Keep a bottle close on walking days.', 324, 378, 217, 11, false, C.muted, 16);
  card(p, 34, 150, 527, 140);
  p.text('Next movement win', 54, 250, 13, true, C.coral);
  p.wrap(`Aim for ${fmt(report.profile.dailyStepsGoal || 8000)} steps on most days. Break the goal into short walks after meals so it never feels like one long task.`,
    54, 220, 487, 12, false, C.ink, 18);
  p.wrap('Movement works best when it is steady. Small walks repeated daily beat one heroic day.',
    54, 116, 487, 11.5, false, C.ink, 17, 'center');
  return p;
}

function progressPage(report, pageNo, total) {
  const p = pageShell(report, 'Progress', pageNo, total);
  sectionTitle(p, 'PROGRESS', 728);
  card(p, 34, 500, 527, 200);
  p.text('Weight', 54, 668, 14, true);
  p.text(report.weightChangeKg !== null
    ? `Change this week: ${report.weightChangeKg > 0 ? '+' : ''}${fmt(report.weightChangeKg, 1)} kg`
    : 'Change this week: needs 2 weigh ins', 541, 668, 11, true, C.coral, 'right');
  const weights = report.allWeights.slice(-14);
  if (weights.length >= 2) {
    const values = weights.map(w => w.weight);
    // The goal line stays inside the chart on both sides: a
    // gain goal above every weigh in used to draw off the card.
    const min = Math.min(...values, report.goalWeight || Infinity) - 0.6;
    const max = Math.max(...values, report.goalWeight || -Infinity) + 0.6;
    const x0 = 70, x1 = 525, y0 = 540, y1 = 640;
    for (let i = 0; i <= 3; i++) {
      const gy = y0 + (y1 - y0) * i / 3;
      p.line(x0, gy, x1, gy, [0.9, 0.83, 0.7], 0.8);
      p.text(fmt(min + (max - min) * i / 3, 1), x0 - 6, gy - 3, 8, false, C.muted, 'right');
    }
    if (report.goalWeight) {
      const gy = y0 + (y1 - y0) * (report.goalWeight - min) / (max - min);
      p.line(x0, gy, x1, gy, C.green, 1.2, '5 4');
      p.text(`goal ${fmt(report.goalWeight, 1)} kg`, x1, gy + 5, 8.5, true, C.green, 'right');
    }
    let path = '';
    weights.forEach((w, i) => {
      const x = x0 + (x1 - x0) * (weights.length === 1 ? 0 : i / (weights.length - 1));
      const y = y0 + (y1 - y0) * (w.weight - min) / (max - min);
      path += `${x.toFixed(1)} ${y.toFixed(1)} ${i === 0 ? 'm' : 'l'} `;
      p.circle(x, y, 4, C.coral, C.white, 1.4);
    });
    p.color(C.coral, true);
    p.ops.push(`2.4 w ${path} S`);
    p.text(prettyDate(weights[0].date), x0, 520, 9, false, C.muted);
    p.text(prettyDate(weights.at(-1).date), x1, 520, 9, false, C.muted, 'right');
  } else {
    p.wrap('Only one weigh in is synced so far. Weigh in a few mornings a week and your trend line will grow here.',
      54, 620, 487, 12, false, C.muted, 18, 'center');
  }
  card(p, 34, 318, 527, 162);
  p.text('Seven day rhythm', 54, 450, 13.5, true);
  const rows = [
    ['Calories', d => d.meals ? d.calories / (report.goals.calories || 1) : null],
    ['Protein', d => d.meals ? d.protein / (report.goals.protein || 1) : null],
    ['Water', d => d.hydrationMl ? d.hydrationMl / (report.profile.waterGoalMl || report.goals.waterMl || 2500) : null],
  ];
  report.days.forEach((day, i) => p.text(dayLabel(day.date).slice(0, 2), 150 + i * 56, 428, 9, true, C.muted, 'center'));
  rows.forEach(([label, ratio], ri) => {
    const y = 410 - ri * 17;
    p.text(label, 54, y, 10.5, false);
    report.days.forEach((day, i) => {
      const r = ratio(day);
      const color = r === null ? C.track : r >= 0.85 && r <= 1.15 ? C.green : r >= 0.55 && r <= 1.4 ? C.yellow : C.coral;
      p.rrect(128 + i * 56, y - 3, 44, 13, 6, color);
    });
  });
  p.text('Green on target, yellow near, coral off, pale not recorded.', 54, 330, 9.5, false, C.muted);
  card(p, 34, 176, 527, 132);
  p.text('Observations', 54, 278, 13.5, true);
  const obs = [];
  if (report.latestWeight && report.startWeight) {
    obs.push(`Weight moved from ${fmt(report.startWeight, 1)} kg first recorded to ${fmt(report.latestWeight, 1)} kg latest${report.goalWeight ? `, with ${fmt(Math.abs(report.latestWeight - report.goalWeight), 1)} kg to your ${fmt(report.goalWeight, 1)} kg goal` : ''}.`);
  }
  obs.push(report.loggedDays >= 5
    ? `Logging on ${report.loggedDays} of 7 days gives this report a solid base. Keep that streak alive.`
    : `Logging on ${report.loggedDays} of 7 days is the main limiter right now. More logged days beat perfect days.`);
  if (report.bodyLogs.length) obs.push(`${report.bodyLogs.length} body measurements were logged this week.`);
  if (report.biomarkers.length) obs.push(`${report.biomarkers.length} biomarker entries were logged this week.`);
  let y = 254;
  for (const item of obs) { p.circle(62, y + 4, 3, C.coral); y = p.wrap(item, 76, y, 465, 11.5, false, C.ink, 17) - 8; }
  p.wrap('Holding steady for a week is normal. Judge the trend over a month, not a single morning.',
    54, 140, 487, 11.5, true, C.woodDark, 17, 'center');
  return p;
}

function nextWeekPage(report, pageNo, total) {
  const p = pageShell(report, 'Next Week', pageNo, total);
  sectionTitle(p, 'THINGS TO LOOK FORWARD TO', 728);
  p.text('NEXT WEEK', 297.5, 700, 13, true, C.coral, 'center');
  const proteinGap = Math.max(0, (report.goals.protein || 0) - report.average.protein);
  const actions = [
    ['NUTRITION', C.green, report.loggedDays < 5
      ? `Log every meal on at least 5 days, even roughly. ${proteinGap ? `Add about ${Math.max(10, proteinGap)} g protein a day with paneer, soya, dal, curd or eggs, and keep fiber near ${report.goals.fiber} g.` : 'Keep protein where it is and push fiber with fruit, salad and beans.'}`
      : `Keep the logging streak. ${proteinGap ? `Close the ${proteinGap} g protein gap with one protein first meal a day.` : 'Protein is on goal, so focus on fiber, colour and water.'}`],
    ['ACTIVITY', C.blue, `Aim for ${fmt(report.profile.dailyStepsGoal || 8000)} steps a day. Short post meal walks are the easiest win, and they help digestion too.`],
    ['WATER', C.coral, `Keep water near ${fmt((report.profile.waterGoalMl || report.goals.waterMl || 2500) / 1000, 1)} litres a day, counting water in food too.`],
    ['CONSISTENCY', C.wood, report.loggedDays >= 5
      ? `Logging stayed strong on ${report.loggedDays} of 7 days. Keep the same simple rhythm next week.`
      : 'Log on at least 5 days next week. Honest rough logs beat missing days.'],
  ];
  actions.forEach(([title, color, body], i) => {
    const y = 572 - i * 104;
    card(p, 34, y, 527, 96);
    p.circle(74, y + 48, 20, color);
    p.text(String(i + 1), 74, y + 41, 17, true, C.white, 'center');
    p.text(title, 112, y + 66, 13.5, true, color);
    p.wrap(body, 112, y + 44, 429, 11.5, false, C.ink, 17);
  });
  card(p, 34, 150, 527, 92);
  p.text('Your daily targets', 54, 212, 13, true);
  const targets = [
    ['Calories', `${fmt(report.goals.calories)} kcal`], ['Protein', `${fmt(report.goals.protein)} g`],
    ['Carbs', `${fmt(report.goals.carbs)} g`], ['Fat', `${fmt(report.goals.fat)} g`],
    ['Fiber', `${fmt(report.goals.fiber)} g`],
    ['Water', `${fmt((report.profile.waterGoalMl || report.goals.waterMl || 2500) / 1000, 1)} L`],
  ];
  targets.forEach(([label, value], i) => {
    const x = 54 + (i % 3) * 168, y = 186 - Math.floor(i / 3) * 28;
    p.text(label, x, y, 10, false, C.muted);
    p.text(value, x + 62, y, 11.5, true);
  });
  const confidence = report.loggedDays >= 6 ? 'High' : report.loggedDays >= 4 ? 'Medium' : report.loggedDays >= 1 ? 'Low' : 'No data yet';
  p.wrap(`Report confidence: ${confidence}. Confidence rises with more logged days because averages stop guessing. Estimates can be inaccurate, so treat this as guidance, not medical advice.`,
    54, 126, 487, 10.5, false, C.muted, 16, 'center');
  p.logo(279, 64, 36);
  p.text('Oakawol Calorie Tracker', 297, 52, 12, true, C.woodDark, 'center');
  return p;
}

export function makeReportPdf(report) {
  const builders = [summaryPage, nutritionPage, microPage, activityPage, progressPage, nextWeekPage];
  const streams = builders.map((build, i) => build(report, i + 1, builders.length).stream());
  return assemblePdf(streams, { logo: true });
}

function assemblePdf(streams, { logo = false } = {}) {
  const objects = [];
  const add = body => { objects.push(body); return objects.length; };
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const boldId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  // One shared image XObject for every page: the 256 by 256 app
  // logo derivative. Its IDAT bytes embed directly with PNG
  // predictors, so the PDF carries the exact resized pixels.
  let logoId = null;
  if (logo) {
    const idat = Buffer.from(APP_LOGO_PDF.idatBase64, 'base64');
    logoId = add(`<< /Type /XObject /Subtype /Image /Width ${APP_LOGO_PDF.width} /Height ${APP_LOGO_PDF.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${APP_LOGO_PDF.width} >> /Length ${idat.length} >>\nstream\n${idat.toString('latin1')}\nendstream`);
  }
  const pageIds = [];
  for (const stream of streams) {
    const streamId = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    // Parent must be an indirect reference ("5 0 R"), not a bare number.
    // Desktop readers forgive a bare "/Parent 5", but iOS PDFKit rejects
    // the whole file with "something went wrong".
    pageIds.push(add(`<< /Type /Page /Parent PAGES_ID /MediaBox [0 0 595 842] /Resources << /ProcSet [/PDF /Text /ImageC] /Font << /F1 ${fontId} 0 R /F2 ${boldId} 0 R >>${logoId ? ` /XObject << /Logo ${logoId} 0 R >>` : ''} >> /Contents ${streamId} 0 R >>`));
  }
  const pagesId = add(`<< /Type /Pages /Kids [${pageIds.map(id => id + ' 0 R').join(' ')}] /Count ${pageIds.length} >>`);
  const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  const infoId = add('<< /Title (Oakawol weekly report) /Author (Oakawol Calorie Tracker) /Producer (Oakawol Calorie Tracker) >>');
  // The binary comment line after the header tells mail and file tools to
  // treat this as a binary PDF. Without it some phone viewers refuse to
  // open the attachment even though desktop readers accept it.
  let pdf = '%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n';
  const offsets = [0];
  const pageIdSet = new Set(pageIds);
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    const rendered = pageIdSet.has(index + 1)
      ? body.replace('/Parent PAGES_ID', `/Parent ${pagesId} 0 R`)
      : body;
    pdf += `${index + 1} 0 obj\n${rendered}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  const fileId = crypto.createHash('md5').update(pdf).digest('hex');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R /ID [<${fileId}><${fileId}>] >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

// Plain text fallback kept for callers that only have lines.
export function makePdf(lines) {
  const perPage = 42;
  const pages = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  if (!pages.length) pages.push([]);
  const streams = pages.map(pageLines => {
    const p = new Canvas();
    p.rect(0, 0, 595, 842, C.parchment);
    pageLines.forEach((line, i) => p.text(line, 56, 780 - i * 17, i === 0 ? 19 : i === 1 ? 15 : 11.5, i < 2));
    return p.stream();
  });
  return assemblePdf(streams);
}

// Email attachment shape for the provider API. The content type must be
// stated explicitly: without it some mail apps treat the file as unknown
// binary data and will not preview or open the PDF on the phone.
export function weeklyReportAttachment(pdf) {
  return {
    filename: 'oakawol-weekly-report.pdf',
    content: pdf.toString('base64'),
    content_type: 'application/pdf',
  };
}
export function weeklyReportPdf(diary, range) {
  const report = buildWeeklyReport(diary, range);
  return { report, pdf: makeReportPdf(report) };
}
