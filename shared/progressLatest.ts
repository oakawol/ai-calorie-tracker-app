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
  for (const log of logs) {
    if (!log || typeof log.date !== 'string' || log.date > today) continue;
    for (const field of BODY_FIELDS) {
      const value = log[field];
      if (!validBodyValue(field, value)) continue;
      const knownDate = dates[field];
      if (knownDate === undefined || log.date >= knownDate) {
        dates[field] = log.date;
        values[field] = value;
      }
    }
  }
  const knownDates = Object.values(dates);
  if (!knownDates.length) return undefined;
  return {
    date: knownDates.sort().at(-1)!,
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
  return photos
    .map((photo, index) => ({ photo, index }))
    .sort((a, b) => b.photo.date.localeCompare(a.photo.date) || b.index - a.index)
    .slice(0, Math.max(0, limit))
    .map(entry => entry.photo);
}
