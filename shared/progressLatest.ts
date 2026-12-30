import type { BodyLog, ProgressPhoto } from './types';

export const BODY_FIELDS = ['bodyFatPct', 'waistCm', 'chestCm', 'armCm', 'thighCm'] as const;
export type BodyField = (typeof BODY_FIELDS)[number];

export interface LatestBody {
  /** Newest date among the fields that are actually known. */
  date: string;
  bodyFatPct?: number;
  waistCm?: number;
  chestCm?: number;
  armCm?: number;
  thighCm?: number;
  /** The date each known field was measured on. */
  dates: Partial<Record<BodyField, string>>;
}

function validBodyValue(field: BodyField, value: number | undefined): value is number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return false;
  return field === 'bodyFatPct' ? value <= 60 : value <= 300;
}

/**
 * Latest value for each body field on its own. A newer waist only
 * log must not hide an older body fat value, and an older log that
 * arrives later in the list must not replace a newer field. On the
 * same date the later entry in the list wins, because that is the
 * order entries were saved in. Unknown fields stay absent.
 */
export function latestBodyPerField(
  logs: readonly BodyLog[],
  today: string,
): LatestBody | undefined {
  const dates: Partial<Record<BodyField, string>> = {};
  const values: Partial<Record<BodyField, number>> = {};
  let newest: string | undefined;
  for (const log of logs) {
    const date = log?.date;
    if (typeof date !== 'string' || date > today) continue;
    for (const field of BODY_FIELDS) {
      const knownDate = dates[field];
      if (knownDate !== undefined && date < knownDate) continue;
      const value = log[field];
      if (!validBodyValue(field, value)) continue;
      dates[field] = date;
      values[field] = value;
      if (newest === undefined || date > newest) newest = date;
    }
  }
  if (newest === undefined) return undefined;
  return {
    date: newest,
    ...values,
    dates,
  };
}

/**
 * Newest progress photos first. Photos carry a date but no time,
 * and new photos are appended, so on the same day the photo later
 * in the list is the newer one and must show first.
 */
export function newestProgressPhotos(
  photos: readonly ProgressPhoto[],
  limit = 6,
): ProgressPhoto[] {
  const count = Math.min(photos.length, Math.trunc(limit));
  if (!(count > 0)) return [];
  // Large non-gallery requests still sort in O(n log n). Starting in reverse
  // insertion order gives same-date photos their existing newest-first tie.
  if (count > 24) {
    return photos.slice().reverse().sort((a, b) => b.date.localeCompare(a.date)).slice(0, count);
  }
  // The Progress grid needs six tiles, even when years of photos exist.
  // Retain at most count references; an older row costs only one comparison.
  const newest: ProgressPhoto[] = [];
  for (let i = photos.length - 1; i >= 0; i--) {
    const photo = photos[i]!;
    if (newest.length === count) {
      if (photo.date.localeCompare(newest[count - 1]!.date) <= 0) continue;
      newest.pop();
    }
    let at = newest.length;
    while (at > 0 && photo.date.localeCompare(newest[at - 1]!.date) > 0) at--;
    newest.splice(at, 0, photo);
  }
  return newest;
}
