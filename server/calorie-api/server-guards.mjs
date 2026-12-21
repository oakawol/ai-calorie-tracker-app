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
