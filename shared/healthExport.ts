import type { FoodLog, WeightLog } from './types';
import { sha256 } from './sha256';

/**
 * Fingerprint of exactly what a health export writes. Automatic sync
 * skips records whose fingerprint already exported, so returning to
 * the app no longer rewrites ninety days of meals and weights into
 * Health Connect or Apple Health one native call at a time. A manual
 * sync forces a full export and stays the recovery path.
 */
export function mealExportFingerprint(log: FoodLog): string {
  return sha256(JSON.stringify([
    log.id, log.date, log.createdAt, log.name,
    log.macros.calories, log.macros.protein, log.macros.carbs, log.macros.fat,
  ])).slice(0, 24);
}

export function weightExportFingerprint(log: WeightLog): string {
  return sha256(JSON.stringify([log.date, log.weight])).slice(0, 24);
}

export function healthExportKey(kind: 'meal' | 'weight', id: string): string {
  return `${kind}:${id}`;
}

/** Keep the newest entries so the stored map stays small. */
export function trimHealthExportMap(
  map: Record<string, string>,
  cap = 800,
): Record<string, string> {
  const keys = Object.keys(map);
  if (keys.length <= cap) return map;
  const trimmed: Record<string, string> = {};
  for (const key of keys.slice(keys.length - cap)) trimmed[key] = map[key]!;
  return trimmed;
}

/**
 * One shared source check for imported weights. A weight imported on one
 * platform must never export back on the other platform after a phone
 * switch or a cloud diary move.
 */
export function isImportedHealthWeight(note: string | undefined): boolean {
  return Boolean(note?.startsWith('Imported from Apple Health (') || note?.startsWith('Imported from Health Connect ('));
}
