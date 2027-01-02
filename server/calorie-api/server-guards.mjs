import { MICRONUTRIENT_PER_100_MAX } from './micronutrient-enrichment.mjs';
// Pure request guards shared by server.mjs and its tests: diary
// document shape, inline photo detection and scanner media sniffing.
// Keeping these free of server state lets them be unit tested without
// booting the whole API.

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// Resource limits are integer counts, byte sizes or millisecond budgets.
// Invalid deployments must retain the documented default rather than
// silently disabling comparisons with NaN or Infinity.
export function finiteResourceLimit(raw, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if ((typeof raw !== 'string' && typeof raw !== 'number') || (typeof raw === 'string' && !raw.trim())) return fallback;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback;
}

export function isValidDateString(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  // A diary date outside a human lifetime range is poison,
  // not a log: year 9999 would break every week calculation.
  return year >= 1900 && year <= 2100
    && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const DIARY_ARRAY_SECTIONS = [
  'logs', 'weights', 'foodHistory', 'savedFoods', 'waterLogs',
  'coachCheckins', 'sleepLogs', 'routines', 'milestones', 'bodyLogs',
  'biomarkers', 'progressPhotos',
];
const DIARY_OBJECT_SECTIONS = ['goals', 'profile', 'appSettings'];

// Nested diary values are validated by known field name, at any
// depth inside foods, ingredients and routines. Unknown fields
// stay allowed for forward compatibility, and a stored null
// stays allowed where the app itself writes unknown as null.
// A string or object where a number belongs would poison the
// phone merge and the weekly report, so it is refused here.
const DIARY_NUMBER_FIELDS = new Set([
  'calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodiumMg',
  'saturatedFat', 'transFat', 'addedSugar', 'waterMl', 'servingGrams',
  'quantity', 'weight', 'height', 'age', 'amountMl', 'hours', 'score',
  'rating', 'version', 'steps', 'likes', 'logCount', 'adjustment',
  'goal', 'distanceKm', 'burnKcal', 'price', 'priceInr', 'completeness',
  'bodyFatPct', 'waistCm', 'chestCm', 'armCm', 'thighCm', 'activity', 'targetWeight',
  'startWeight', 'waterGoalMl', 'dailyStepsGoal', 'proteinGoalG',
  'fiberGoalG', 'sleepGoalHours', 'weeklyRateKg', 'profilePhotoUpdatedAt',
  'estimated_calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g',
  'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g',
  'weightKg', 'serving_grams', 'pack_weight_grams', 'label_serving_grams',
  'price_inr', 'printed_per_serve_calories', 'adherence', 'current',
  'longest', 'freezes', 'freezesUsed', 'nextFreezeIn', 'soundVolume',
  'dayCutoffHour', 'fastingTargetHours', 'glassSizeMl', 'reminderFrequency',
]);
const DIARY_STRING_FIELDS = new Set([
  'id', 'name', 'serving', 'source', 'category', 'barcode', 'brand',
  'foodId', 'image', 'photoId', 'generatedSpriteKey', 'sourceName',
  'sourceUrl', 'transcript', 'scanFoodType', 'note', 'displayName',
  'sex', 'calculationBasis', 'goal', 'status', 'time', 'meal',
  'scanSourceConfidence', 'avatarId', 'title', 'detail', 'explanation',
]);
const DIARY_BOOLEAN_FIELDS = new Set([
  'favorite', 'generatedImagePending', 'needsPackWeight', 'completed',
  'done', 'enabled', 'muted',
]);
const DIARY_NUMBER_OBJECTS = new Set(['macros', 'micronutrients', 'nutritionPer100g']);
const DIARY_STRING_ARRAYS = new Set([
  'missingNutrients', 'nutritionWarnings', 'scanSourceBadges', 'claims',
  'comments', 'homeNutrients', 'healthSourcePriority',
]);

// Diary numbers carry physical ranges, generous enough for a
// large pack or a feast and tight enough that a negative or
// absurd value never poisons the phone merge or the weekly
// report. Zero stays allowed where the app writes a placeholder
// or an honest zero nutrient. Only a coach adjustment may be
// negative, and only inside its own range.
const DIARY_NUMBER_RANGES = {
  calories: [0, 200000], estimated_calories: [0, 200000],
  printed_per_serve_calories: [0, 20000], burnKcal: [0, 50000],
  protein: [0, 10000], carbs: [0, 10000], fat: [0, 10000],
  fiber: [0, 10000], sugar: [0, 10000], saturatedFat: [0, 10000],
  transFat: [0, 10000], addedSugar: [0, 10000],
  protein_g: [0, 10000], carbs_g: [0, 10000], fat_g: [0, 10000],
  fiber_g: [0, 10000], sugar_g: [0, 10000], saturated_fat_g: [0, 10000],
  trans_fat_g: [0, 10000], added_sugar_g: [0, 10000],
  sodiumMg: [0, 2000000], sodium_mg: [0, 2000000],
  servingGrams: [0, 20000], serving_grams: [0, 20000],
  pack_weight_grams: [0, 5000], label_serving_grams: [0, 5000],
  weight: [0, 1000], weightKg: [0, 1000], targetWeight: [0, 1000],
  startWeight: [0, 1000], height: [0, 300], age: [0, 150],
  bodyFatPct: [0, 100], waistCm: [0, 300], chestCm: [0, 300],
  armCm: [0, 300], thighCm: [0, 300], activity: [0, 10],
  weeklyRateKg: [0, 5], proteinGoalG: [0, 1000], fiberGoalG: [0, 1000],
  waterMl: [0, 100000], amountMl: [0, 100000], waterGoalMl: [0, 100000],
  glassSizeMl: [0, 5000], hours: [0, 168], sleepGoalHours: [0, 24],
  fastingTargetHours: [0, 168], dayCutoffHour: [0, 23],
  steps: [0, 500000], dailyStepsGoal: [0, 500000],
  distanceKm: [0, 1000], price: [0, 1000000], priceInr: [0, 1000000],
  price_inr: [0, 1000000], completeness: [0, 1], adherence: [0, 10],
  score: [0, 1000], rating: [0, 10], soundVolume: [0, 1],
  adjustment: [-10000, 10000], goal: [0, 200000],
  likes: [0, 1000000], logCount: [0, 1000000],
  current: [0, 100000], longest: [0, 100000], freezes: [0, 100000],
  freezesUsed: [0, 100000], nextFreezeIn: [0, 100000],
  reminderFrequency: [0, 1000], version: [0, 1000000000],
  profilePhotoUpdatedAt: [0, 4102444800000],
};
const DIARY_INTEGER_FIELDS = new Set([
  'steps', 'dailyStepsGoal', 'likes', 'logCount', 'version',
  'current', 'longest', 'freezes', 'freezesUsed', 'nextFreezeIn',
  'dayCutoffHour',
]);
function diaryNumberInRange(field, value, path = '') {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  // Goal calories and macros are daily targets, tighter than a
  // logged feast or a large pack total.
  let range = DIARY_NUMBER_RANGES[field];
  if (path.startsWith('goals.') || path.includes('.goals.')
    || path.startsWith('coachCheckins.goals.')
    || path.includes('previousGoals.')) {
    if (field === 'calories') range = [0, 20000];
    if (['protein', 'carbs', 'fat', 'fiber'].includes(field)) range = [0, 2000];
  }
  if (range && (value < range[0] || value > range[1])) return false;
  if (!range && value < 0) return false;
  if (DIARY_INTEGER_FIELDS.has(field) && !Number.isInteger(value)) return false;
  return true;
}
// Per 100 g values fit inside 100 g. Micronutrient values are
// never negative and never absurd, whatever the vitamin unit.
function diaryObjectNumberInRange(objectKey, field, value, path) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return false;
  if (objectKey === 'nutritionPer100g') {
    if (field === 'calories' || field === 'calories_kcal') return value <= 1000;
    if (field === 'sodiumMg' || field === 'sodium_mg') return value <= 40000;
    if (DIARY_NUMBER_RANGES[field]) return value <= 102;
    return value <= 100000;
  }
  if (objectKey === 'micronutrients') {
    if (field === 'sodium_mg') return value <= 2000000;
    if (field.endsWith('_g')) return value <= 10000;
    return value <= 1000000;
  }
  return diaryNumberInRange(field, value, path);
}

function validateDiaryNested(value, field, depth = 0) {
  if (depth > 12) return field;
  if (Array.isArray(value)) {
    for (const item of value) {
      const bad = validateDiaryNested(item, field, depth + 1);
      if (bad) return bad;
    }
    return null;
  }
  if (!isObject(value)) return null;
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined || entry === null) continue;
    const path = `${field}.${key}`;
    if (key === 'micronutrientEnrichment') {
      if (!isObject(entry) || entry.version !== 1 || typeof entry.fingerprint !== 'string' || entry.fingerprint.length > 4096
        || !['luna', 'exa_luna'].includes(entry.source) || typeof entry.checkedAt !== 'number' || !Number.isFinite(entry.checkedAt)
        || entry.checkedAt < 0 || entry.checkedAt > 4102444800000 || !isObject(entry.values)) return path;
      for (const [nutrient, amount] of Object.entries(entry.values)) {
        if (!Object.hasOwn(MICRONUTRIENT_PER_100_MAX, nutrient) || typeof amount !== 'number' || !Number.isFinite(amount)
          || amount <= 0 || amount > MICRONUTRIENT_PER_100_MAX[nutrient] * 200 + 1e-6) return `${path}.values.${nutrient}`;
      }
      continue;
    }
    if (DIARY_NUMBER_OBJECTS.has(key)) {
      if (!isObject(entry)) return path;
      for (const [nutrient, amount] of Object.entries(entry)) {
        if (amount === undefined || amount === null) continue;
        if (!diaryObjectNumberInRange(key, nutrient, amount, path)) {
          return `${path}.${nutrient}`;
        }
      }
      continue;
    }
    if (DIARY_STRING_ARRAYS.has(key)) {
      if (!Array.isArray(entry) || entry.some(item => typeof item !== 'string')) return path;
      continue;
    }
    // quantity is a number on some rows and printed text on
    // ingredients, so it is checked only as a scalar.
    if (key === 'quantity') {
      if (typeof entry !== 'number' && typeof entry !== 'string') return path;
      if (typeof entry === 'number'
        && (!Number.isFinite(entry) || entry < 0 || entry > 100000)) return path;
      continue;
    }
    if (key === 'goal' && typeof entry === 'string') continue;
    if (DIARY_NUMBER_FIELDS.has(key)
      && !diaryNumberInRange(key, entry, path)) return path;
    if (DIARY_STRING_FIELDS.has(key) && key !== 'photoId' && key !== 'goal'
      && typeof entry !== 'string') return path;
    if (DIARY_BOOLEAN_FIELDS.has(key) && typeof entry !== 'boolean') return path;
    if (key === 'date' || key === 'weekStart') {
      if (!isValidDateString(entry)) return path;
      continue;
    }
    if (key === 'doneDates' || key === 'completedDays') {
      if (!Array.isArray(entry) || entry.some(day => !isValidDateString(day))) return path;
      continue;
    }
    if ((key === 'foods' || key === 'ingredients')
      && (!Array.isArray(entry) || entry.some(food => !isObject(food)))) return path;
    const bad = validateDiaryNested(entry, path, depth + 1);
    if (bad) return bad;
  }
  return null;
}

// Sections are optional so older app builds and partial diaries keep
// syncing, but a section that is present must have the right shape.
// A malformed section stored today crashes the merge on the phone and
// the weekly report on the server tomorrow, so it is refused here.
// Unknown top level sections are allowed for forward compatibility.
export function validateDiaryData(data) {
  if (!isObject(data)) return { ok: false, field: 'data' };
  // Unknown sections are allowed, but none may carry keys that mutate
  // object prototypes when a stored diary is later merged.
  const pending = [data];
  while (pending.length) {
    const item = pending.pop();
    if (Array.isArray(item)) {
      for (const entry of item) if (entry && typeof entry === 'object') pending.push(entry);
      continue;
    }
    for (const key in item) {
      if (!Object.hasOwn(item, key)) continue;
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') return { ok: false, field: 'data.' + key };
      const entry = item[key];
      if (entry && typeof entry === 'object') pending.push(entry);
    }
  }
  for (const section of DIARY_OBJECT_SECTIONS) {
    if (data[section] !== undefined && !isObject(data[section])) {
      return { ok: false, field: section };
    }
    if (isObject(data[section])) {
      const bad = validateDiaryNested(data[section], section);
      if (bad) return { ok: false, field: bad };
    }
  }
  if (data.completedDays !== undefined) {
    if (!Array.isArray(data.completedDays)
      || data.completedDays.some(day => !isValidDateString(day))) {
      return { ok: false, field: 'completedDays' };
    }
  }
  if (data.completedDayStates !== undefined) {
    // Versioned complete state with reopen tombstones. A malformed
    // state stored today would poison every later diary merge.
    if (!Array.isArray(data.completedDayStates)
      || data.completedDayStates.some(state => !isObject(state)
        || !isValidDateString(state.date)
        || typeof state.completed !== 'boolean'
        || !Number.isInteger(state.version)
        || state.version < 0
        || state.version > 1000000000)) {
      return { ok: false, field: 'completedDayStates' };
    }
  }
  for (const section of DIARY_ARRAY_SECTIONS) {
    const value = data[section];
    if (value === undefined) continue;
    if (!Array.isArray(value)) return { ok: false, field: section };
    for (const item of value) {
      if (!isObject(item)) return { ok: false, field: section };
      if (item.date !== undefined && !isValidDateString(item.date)) {
        return { ok: false, field: `${section}.date` };
      }
      if (item.weekStart !== undefined && !isValidDateString(item.weekStart)) {
        return { ok: false, field: `${section}.weekStart` };
      }
      if (item.doneDates !== undefined
        && (!Array.isArray(item.doneDates) || item.doneDates.some(day => !isValidDateString(day)))) {
        return { ok: false, field: `${section}.doneDates` };
      }
      if (item.foods !== undefined
        && (!Array.isArray(item.foods) || item.foods.some(food => !isObject(food)))) {
        return { ok: false, field: `${section}.foods` };
      }
      if (item.ingredients !== undefined
        && (!Array.isArray(item.ingredients) || item.ingredients.some(food => !isObject(food)))) {
        return { ok: false, field: `${section}.ingredients` };
      }
      if (item.macros !== undefined && !isObject(item.macros)) {
        return { ok: false, field: `${section}.macros` };
      }
      if (item.comments !== undefined
        && (!Array.isArray(item.comments) || item.comments.some(comment => typeof comment !== 'string'))) {
        return { ok: false, field: `${section}.comments` };
      }
      const bad = validateDiaryNested(item, section);
      if (bad) return { ok: false, field: bad };
    }
  }
  const settings = data.appSettings;
  if (isObject(settings)) {
    for (const field of ['homeNutrients', 'healthSourcePriority']) {
      if (settings[field] !== undefined
        && (!Array.isArray(settings[field]) || settings[field].some(item => typeof item !== 'string'))) {
        return { ok: false, field: `appSettings.${field}` };
      }
    }
  }
  return { ok: true };
}

// Iterative walk with an explicit stack. Spreading a huge array into
// push() blows the argument limit and throws a RangeError on a diary
// with many entries, so children are pushed one by one.
export function containsInlinePhoto(value) {
  const stack = [value];
  while (stack.length) {
    const item = stack.pop();
    if (typeof item === 'string') {
      // Spaces and line breaks inside the data address do not
      // make it any less an inline photo: a leading space,
      // data: image/png, ; base64 and base64 , all count.
      const head = item.replace(/^[\s\u0000-\u0020]+/, '').slice(0, 64).replace(/[\s\u0000-\u0020]+/g, '');
      if (!/^data:/i.test(head)) continue;
      const compact = item.replace(/[\s\u0000-\u0020]+/g, '');
      if (/^data:image\//i.test(compact) && /;base64,/i.test(compact)) return true;
    } else if (Array.isArray(item)) {
      for (let index = item.length - 1; index >= 0; index -= 1) stack.push(item[index]);
    } else if (item && typeof item === 'object') {
      const values = Object.values(item);
      for (let index = values.length - 1; index >= 0; index -= 1) stack.push(values[index]);
    }
  }
  return false;
}

export function sniffScannerImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

export function sniffScannerAudioMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  const head4 = buffer.toString('ascii', 0, 4);
  const head8 = buffer.toString('ascii', 8, 12);
  if (head4 === 'RIFF' && head8 === 'WAVE') return 'audio/wav';
  if (head4 === 'OggS') return 'audio/ogg';
  if (head4 === 'fLaC') return 'audio/flac';
  if (head4 === 'FORM' && (head8 === 'AIFF' || head8 === 'AIFC')) return 'audio/aiff';
  if (buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'audio/webm';
  if (buffer.toString('ascii', 0, 3) === 'ID3'
    || (buffer[0] === 0xff && [0xfb, 0xf3, 0xf2].includes(buffer[1]))) return 'audio/mpeg';
  if (buffer[0] === 0xff && [0xf1, 0xf9].includes(buffer[1])) return 'audio/aac';
  if (buffer.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buffer.toString('ascii', 8, 12);
    if (['M4A ', 'M4B ', 'M4P ', 'mp42', 'mp41', 'isom', 'iso2', 'dash'].includes(brand)) {
      return 'audio/m4a';
    }
  }
  return null;
}

// Decodes and sniffs scanner media. The declared mime type is never
// trusted: the sniffed type wins, and bytes that are not a supported
// image or recording are refused before any model sees them.
export function decodeScannerMediaBytes(base64, label, { maxBytes, kind = 'image' } = {}) {
  const bad = (status, message, code) => {
    const error = new Error(message);
    error.status = status;
    error.code = code;
    return error;
  };
  if (typeof base64 !== 'string' || base64.length < 100 || base64.length % 4 !== 0
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw bad(400, `The ${label} could not be read. Please try again.`, 'scanner_bad_media');
  }
  const buffer = Buffer.from(base64, 'base64');
  if (maxBytes && buffer.length > maxBytes) {
    throw bad(413, `The ${label} is too large. Keep it under 8 MB and try again.`, 'scanner_media_too_large');
  }
  const mimeType = kind === 'audio' ? sniffScannerAudioMime(buffer) : sniffScannerImageMime(buffer);
  if (!mimeType) {
    throw bad(400, kind === 'audio'
      ? 'Use a supported audio recording, such as M4A, WAV, MP3, or WebM.'
      : 'Use a JPEG, PNG, or WebP meal photo.', 'scanner_bad_media');
  }
  return { base64, mimeType, bytes: buffer.length };
}
