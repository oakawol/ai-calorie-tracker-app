import type { FoodLog, WeightLog } from './types';
import { sha256 } from './sha256';
import { healthConnectMealExtras, healthConnectMealType } from './healthConnectMeal';

/**
 * Fingerprint of exactly what a health export writes. Automatic sync
 * skips records whose fingerprint already exported, so returning to
 * the app no longer rewrites ninety days of meals and weights into
 * Health Connect or Apple Health one native call at a time. A manual
 * sync forces a full export and stays the recovery path.
 */
export function mealExportFingerprint(log: FoodLog): string {
  return sha256(JSON.stringify([
    // Version 2 forces one re export so Apple Health receives
    // the extra nutrients Android already had.
    2, log.id, log.date, log.createdAt, log.name,
    log.macros.calories, log.macros.protein, log.macros.carbs, log.macros.fat,
    // Meal type and extra nutrients are part of the written record.
    // Including them makes old meals re export once with the new fields.
    healthConnectMealType(log.meal), healthConnectMealExtras(log),
  ])).slice(0, 24);
}

/**
 * Apple Health meal fingerprint with the authorized write types.
 * A partial export must never look complete.
 * Granting more types changes the fingerprint and exports again.
 */
export function mealExportFingerprintForTypes(
  log: FoodLog,
  authorizedTypes: readonly string[],
): string {
  return sha256(JSON.stringify([
    mealExportFingerprint(log),
    [...new Set(authorizedTypes)].sort(),
  ])).slice(0, 24);
}

export function weightExportFingerprint(log: WeightLog): string {
  return sha256(JSON.stringify([log.date, log.weight])).slice(0, 24);
}

export function healthExportKey(kind: 'meal' | 'weight', id: string): string {
  return `${kind}:${id}`;
}

/**
 * Cap for the exported fingerprint map. Automatic sync re-exports a
 * ninety day window, so the cap must hold that whole window: at the old
 * 800, a diary with more than about nine meals a day evicted the start
 * of the window on every sync and then rewrote those records again on
 * the next sync, forever. 2500 holds about twenty seven records a day
 * across the window while staying a small stored map.
 */
export const HEALTH_EXPORT_MAP_CAP = 2500;

/** Keep the newest entries so the stored map stays small. */
export function trimHealthExportMap(
  map: Record<string, string>,
  cap = HEALTH_EXPORT_MAP_CAP,
): Record<string, string> {
  const keys = Object.keys(map);
  if (keys.length <= cap) return map;
  const trimmed: Record<string, string> = {};
  for (const key of keys.slice(keys.length - cap)) trimmed[key] = map[key]!;
  return trimmed;
}

/**
 * Prune the live map in place to the same cap. Trimming only the
 * persisted copy left the in memory map growing without bound for the
 * whole session, and the next launch then reloaded the trimmed copy
 * and rewrote whatever had been evicted from storage but not memory.
 * Insertion order is recency: writers refresh a key when its record is
 * seen in the export window, so the oldest keys are the ones that fell
 * out of the window or were deleted, and those prune first. Returns
 * true when anything was pruned.
 */
export function pruneHealthExportMap(
  map: Record<string, string>,
  cap = HEALTH_EXPORT_MAP_CAP,
): boolean {
  const keys = Object.keys(map);
  if (keys.length <= cap) return false;
  for (const key of keys.slice(0, keys.length - cap)) delete map[key];
  return true;
}

/**
 * One shared source check for imported weights. A weight imported on one
 * platform must never export back on the other platform after a phone
 * switch or a cloud diary move.
 */
export function isImportedHealthWeight(note: string | undefined): boolean {
  return Boolean(note?.startsWith('Imported from Apple Health (') || note?.startsWith('Imported from Health Connect ('));
}

/** An edit or deletion while a previous native export awaits must win over the
 * originally captured list. Keep an identity set and rebuild only after edits. */
export function* currentHealthExportRecords<T extends { date: string }>(
  read: () => readonly T[], first: string,
): Generator<T> {
  const snapshot = read();
  let live = snapshot;
  let identities: Set<T> | undefined;
  for (const record of snapshot) {
    if (record.date < first) continue;
    const next = read();
    if (next !== live) {
      live = next;
      identities = next === snapshot ? undefined : new Set(next);
    }
    if (!identities || identities.has(record)) yield record;
  }
}
