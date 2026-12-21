// Pure request guards shared by server.mjs and its tests: diary
// document shape, inline photo detection and scanner media sniffing.
// Keeping these free of server state lets them be unit tested without
// booting the whole API.

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function isValidDateString(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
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
    if (DIARY_NUMBER_OBJECTS.has(key)) {
      if (!isObject(entry)) return path;
      for (const [nutrient, amount] of Object.entries(entry)) {
        if (amount === undefined || amount === null) continue;
        if (typeof amount !== 'number' || !Number.isFinite(amount)) {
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
      if (typeof entry === 'number' && !Number.isFinite(entry)) return path;
      continue;
    }
    if (key === 'goal' && typeof entry === 'string') continue;
    if (DIARY_NUMBER_FIELDS.has(key)
      && (typeof entry !== 'number' || !Number.isFinite(entry))) return path;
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
      if (/^data:image\//i.test(item) && /;base64,/i.test(item)) return true;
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
