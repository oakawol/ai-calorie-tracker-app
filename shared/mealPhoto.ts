import type { Food, ProgressPhoto } from './types';

export const MEAL_PHOTO_MAX_SIDE = 1280;
export const MEAL_PHOTO_JPEG_QUALITY = 0.72;

export function mealPhotoResize(width: number, height: number, maxSide = MEAL_PHOTO_MAX_SIDE): { width: number; height: number } | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const longest = Math.max(width, height);
  if (longest <= maxSide) return null;
  const scale = maxSide / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function inlinePhotoBase64(image: string | undefined): string | null {
  if (!image) return null;
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(image.trim());
  return match ? match[1]! : null;
}

export interface PhotoCollections {
  logs: readonly Food[];
  foodHistory: readonly Food[];
  savedFoods: readonly { foods: readonly Food[] }[];
  progressPhotos?: readonly ProgressPhoto[];
}

export function referencedPhotoIds(data: PhotoCollections): Set<string> {
  const ids = new Set<string>();
  const add = (food: Food) => { if (food.photoId) ids.add(food.photoId); };
  data.logs.forEach(add);
  data.foodHistory.forEach(add);
  data.savedFoods.forEach(routine => routine.foods.forEach(add));
  data.progressPhotos?.forEach(photo => { if (photo.photoId) ids.add(photo.photoId); });
  return ids;
}

export function orphanedPhotoIds(before: PhotoCollections, after: PhotoCollections): string[] {
  const stillUsed = referencedPhotoIds(after);
  return [...referencedPhotoIds(before)].filter(id => !stillUsed.has(id));
}

/** Recheck between awaited deletes. A subsequent edit can make any pending
 * photo live again; a sign-out must stop inspection of the prior owner's data. */
export function* currentOrphanedPhotoIds(
  before: PhotoCollections,
  after: PhotoCollections,
  read: () => PhotoCollections | null,
): Generator<string> {
  const candidates = orphanedPhotoIds(before, after);
  let seen = after;
  let used: ReadonlySet<string> | undefined;
  for (const id of candidates) {
    const current = read();
    if (!current) return;
    if (current !== seen) {
      seen = current;
      used = current === after ? undefined : referencedPhotoIds(current);
    }
    if (!used?.has(id)) yield id;
  }
}

export function hasInlineMealPhoto(data: PhotoCollections): boolean {
  const check = (food: Food) => inlinePhotoBase64(food.image) !== null;
  return data.logs.some(check) || data.foodHistory.some(check) || data.savedFoods.some(r => r.foods.some(check)) || (data.progressPhotos?.some(photo => inlinePhotoBase64(photo.image) !== null) ?? false);
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INDEX = new Map([...B64].map((c, i) => [c, i]));

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let pos = 0;
  for (const ch of clean) {
    const value = B64_INDEX.get(ch);
    if (value === undefined) throw new Error('invalid base64');
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[pos++] = (buffer >> bits) & 0xff;
    }
  }
  return out.subarray(0, pos);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? '=' : B64[c & 63];
  }
  return out;
}

/**
 * iOS writes EXIF (APP1) segments into JPEG output, including location.
 * The private photo server rejects metadata segments, so strip every APPn
 * segment except the JFIF APP0 header, plus comments, before upload.
 * Scan data after SOS is copied verbatim.
 */
export function stripJpegMetadataBase64(base64: string): string {
  const bytes = base64ToBytes(base64);
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8
    || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) {
    throw new Error('not a jpeg');
  }
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let offset = 2;
  let hasScan = false;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) throw new Error('not a jpeg');
    let marker = bytes[offset + 1]!;
    while (marker === 0xff && offset + 2 < bytes.length) {
      offset += 1;
      marker = bytes[offset + 1]!;
    }
    if (marker === 0xd9) break;
    const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    if (length < 2 || offset + 2 + length > bytes.length - 2) throw new Error('not a jpeg');
    if (marker === 0xda) {
      hasScan = true;
      parts.push(bytes.subarray(offset));
      break;
    }
    const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadata) parts.push(bytes.subarray(offset, offset + 2 + length));
    offset += 2 + length;
  }
  // A partial native encoder response must not become a tiny SOI-only
  // 'image' that later fails to preview or upload.
  if (!hasScan) throw new Error('not a jpeg');
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return bytesToBase64(out);
}
