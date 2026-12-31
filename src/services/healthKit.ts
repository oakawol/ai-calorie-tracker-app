import AsyncStorage from '@react-native-async-storage/async-storage';
import { createHealthIntentQueue, healthCacheFresh, retryableHealthLoader } from './healthLifecycle';
import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';
import { localDate, parseLocalDate, shiftDate } from '../../shared/dates';
import { sha256 } from '../../shared/sha256';
import type { FoodLog, WeightLog } from '../../shared/types';
import { clearHealthConnectSyncCaches, flushHealthConnectDeletes, getHealthConnectStatus, healthConnectOptedIn, openHealthConnectSettings, readHealthConnectStepsDetail, readHealthConnectStepsWindow, readHealthConnectSummary, readHealthConnectWeights, removeMealFromHealthConnect, removeWeightFromHealthConnect, requestHealthConnectAccess, healthConnectSyncCachesWarm, seedHealthConnectOptIn, seedHealthConnectPendingDeletes, setHealthConnectEnabled, writeMealToHealthConnect, writeWeightToHealthConnect } from './healthConnect';
import { healthExportTimestamp } from '../../shared/appSettingsLogic';
import { healthExportKey, isImportedHealthWeight, mealExportFingerprint, mealExportFingerprintForTypes, pruneHealthExportMap, trimHealthExportMap, weightExportFingerprint } from '../../shared/healthExport';
import {
  bucketSkeleton, deriveWalkingSessions, intervalValueForWindow, mergeBucketValues,
  paceMinPerKm, stepsRangeWindow, sumNullable,
  type IntervalValueInput, type StepRecordInput, type StepsDetail, type StepsRange, type WalkingSession,
} from '../../shared/stepsDetail';
import { sleepContinuationEnd, sleepMinutesForWakeDate } from '../../shared/sleepIntervals';
import { HEALTH_EXTRA_NUTRIENT_TYPES, healthExtraNutrientValues } from '../../shared/healthMealExport';
import { appleHealthWriteState } from '../../shared/healthStatus';
export type { StepsBucket, StepsDetail, StepsRange, WalkingSession } from '../../shared/stepsDetail';
// Web has no health provider of its own. Naming Apple Health there
// told Android and desktop users to connect a service their device
// does not have, so web uses the plain generic name and the status
// message below points at the phone apps.
export const HEALTH_PROVIDER_NAME = Platform.OS === 'android' ? 'Health Connect' : Platform.OS === 'ios' ? 'Apple Health' : 'Health app';
export { openHealthConnectSettings };

type HealthKit = typeof import('@kingstinct/react-native-healthkit');
export interface HealthStatus { available: boolean; enabled: boolean; requiresDevelopmentBuild: boolean; message: string; partial?: boolean; missing?: string[] }
export interface HealthSummary { date: string; steps: number | null; activeCalories: number | null; weightKg: number | null; sleepMinutes: number | null }
const READ_TYPES = ['HKQuantityTypeIdentifierStepCount', 'HKQuantityTypeIdentifierActiveEnergyBurned', 'HKQuantityTypeIdentifierBodyMass', 'HKQuantityTypeIdentifierDistanceWalkingRunning'] as const;
const EXTRA_READ_TYPES = ['HKCategoryTypeIdentifierSleepAnalysis', 'HKWorkoutTypeIdentifier'] as const;
const NUTRITION_TYPES = ['HKQuantityTypeIdentifierDietaryEnergyConsumed', 'HKQuantityTypeIdentifierDietaryProtein', 'HKQuantityTypeIdentifierDietaryCarbohydrates', 'HKQuantityTypeIdentifierDietaryFatTotal'] as const;
// Extra nutrients match the Android Nutrition record fields.
// HealthKit entitlement and usage text already cover nutrition,
// so this needs no native config change and no new IPA or APK.
// It ships in the normal OTA bucket. Existing users approve the
// new write types once with Review permissions.
const EXTRA_NUTRITION_TYPES = HEALTH_EXTRA_NUTRIENT_TYPES.map(([, type]) => type);
const ALL_NUTRITION_TYPES = [...NUTRITION_TYPES, ...EXTRA_NUTRITION_TYPES] as const;
const WRITE_TYPES = [...ALL_NUTRITION_TYPES, 'HKQuantityTypeIdentifierBodyMass'] as const;
const scope = (accountId?: string) => sha256(accountId || 'guest').slice(0, 24);
const settingsKey = (accountId?: string) => `@reshape/apple-health/${scope(accountId)}/v1`;
const pendingDeleteKey = (accountId?: string) => `@reshape/apple-health/${scope(accountId)}/pending-meal-deletes/v1`;
const syncId = (kind: string, id: string, accountId?: string) => `reshape:${scope(accountId)}:${kind}:${sha256(id)}`;
const healthIntents = createHealthIntentQueue();
let writeQueue: Promise<unknown> = Promise.resolve();
function ordered<T>(action: () => Promise<T>): Promise<T> {
  const next = writeQueue.catch(() => undefined).then(action); writeQueue = next; return next;
}
const loadNative = retryableHealthLoader(async () => {
  const module = await import('@kingstinct/react-native-healthkit');
  return module.isHealthDataAvailable() ? module : null;
});
async function loadHealthKit(): Promise<HealthKit | null> {
  // Never evaluate the Nitro native module in Expo Go or on other platforms.
  if (Platform.OS !== 'ios' || isRunningInExpoGo()) return null;
  return loadNative();
}
const OPT_IN_CACHE_MS = 60 * 1000;
const optInCache = new Map<string, { value: boolean; at: number }>();
const optInInFlight = new Map<string, Promise<boolean>>();
const primeReadsInFlight = new Map<string, object>();
const statusInFlight = new Map<string, Promise<HealthStatus>>();
const summaryInFlight = new Map<string, Promise<HealthSummary>>();
// Short owner and date keyed summary cache. Tab switches and focus
// returns inside the window reuse one native read. Android keeps its
// own cache in healthConnect so background steps share it too.
const SUMMARY_CACHE_MS = 30 * 1000;
const summaryCache = new Map<string, { value: HealthSummary; at: number }>();
const stepsWindowInFlight = new Map<string, Promise<number | null>>();
const stepsWindowCache = new Map<string, { value: number | null; at: number }>();
// Invalidate on native completion, not when an export merely enters the queue:
// a concurrent read may still observe the old native sample while a write awaits.
function invalidateWrittenWeight(account: string, date: string): void {
  const prefix = `${account}:${date}:`;
  for (const key of summaryCache.keys()) if (key.startsWith(prefix)) summaryCache.delete(key);
  for (const key of summaryInFlight.keys()) if (key.startsWith(prefix)) summaryInFlight.delete(key);
}
const cacheGeneration = new Map<string, number>();
function bumpVersion(map: Map<string, number>, key: string): number {
  const next = (map.get(key) ?? 0) + 1;
  map.set(key, next);
  return next;
}
// Authorized nutrition types stay cached for a short window.
// A ninety day meal export then checks native permission once.
// The fingerprint still carries the exact authorized type list.
const AUTHORIZED_TYPES_CACHE_MS = 30 * 1000;
const authorizedTypesCache = new Map<string, { types: readonly string[]; at: number }>();
function dedupeHealth<T>(map: Map<string, Promise<T>>, key: string, work: (current: () => boolean) => Promise<T>): Promise<T> {
  const existing = map.get(key);
  if (existing) return existing;
  let job: Promise<T> | undefined;
  job = work(() => job !== undefined && map.get(key) === job);
  map.set(key, job);
  const clear = () => { if (map.get(key) === job) map.delete(key); };
  void job.then(clear, clear);
  return job;
}
function invalidateHealthCaches(accountId?: string): void {
  primeReadsInFlight.delete(scope(accountId));
  optInCache.delete(scope(accountId));
  optInInFlight.delete(scope(accountId));
  statusInFlight.clear();
  summaryInFlight.clear();
  summaryCache.clear();
  stepsWindowInFlight.clear();
  stepsWindowCache.clear();
  authorizedTypesCache.clear();
}
async function optedIn(accountId?: string): Promise<boolean> {
  if (Platform.OS === 'android') return healthConnectOptedIn(accountId);
  const key = scope(accountId);
  const cached = optInCache.get(key);
  if (cached && healthCacheFresh(cached.at, OPT_IN_CACHE_MS)) return cached.value;
  return dedupeHealth(optInInFlight, key, async current => {
    const value = await AsyncStorage.getItem(settingsKey(accountId)) === 'true';
    if (!current()) return optInCache.get(key)?.value ?? false;
    optInCache.set(key, { value, at: Date.now() });
    return value;
  });
}
async function connected(accountId?: string): Promise<HealthKit | null> {
  if (!await optedIn(accountId)) return null;
  const module = await loadHealthKit();
  if (!module) throw new Error('Apple Health is unavailable. Use an iOS development build with HealthKit enabled.');
  return module;
}
function unavailableStatus(): HealthStatus {
  const ios = Platform.OS === 'ios';
  return { available: false, enabled: false, requiresDevelopmentBuild: ios, message: ios ? 'Apple Health requires an iOS development build with HealthKit enabled.' : 'Health sync is available in the iOS and Android app.' };
}
/** Availability and app opt-in only. Apple deliberately hides read denials. */
export function getHealthStatus(accountId?: string, options?: { stepsOnly?: boolean }): Promise<HealthStatus> {
  // HealthKit deliberately hides read authorization. The step-only
  // callers need availability and the account opt-in, not the many
  // independent meal/weight write permissions used by Settings.
  // Android still checks the actual Steps grant on every status read.
  const stepsOnly = Platform.OS === 'ios' && options?.stepsOnly === true;
  const key = scope(accountId) + (stepsOnly ? ':steps' : '');
  return dedupeHealth(statusInFlight, key, () => getHealthStatusOnce(accountId, stepsOnly));
}
async function getHealthStatusOnce(accountId?: string, stepsOnly = false): Promise<HealthStatus> {
  if (Platform.OS === 'android') return getHealthConnectStatus(accountId);
  const module = await loadHealthKit();
  if (!module) return unavailableStatus();
  const enabled = await optedIn(accountId);
  if (!enabled) {
    return { available: true, enabled, requiresDevelopmentBuild: false, partial: false, missing: [],
      message: 'Connect Apple Health to read steps, distance, workouts, active energy, weight and recovery, and save logged meals and weight. Sync runs automatically on app open and foreground.' };
  }
  if (stepsOnly) return { available: true, enabled: true, requiresDevelopmentBuild: false, message: 'Apple Health connected.' };
  const authorized = (type: string) =>
    module.authorizationStatusFor(type as typeof WRITE_TYPES[number]) === module.AuthorizationStatus.sharingAuthorized;
  const missing: string[] = [];
  if (NUTRITION_TYPES.some(type => !authorized(type))) missing.push('meal saving');
  if (EXTRA_NUTRITION_TYPES.some(type => !authorized(type))) missing.push('extra nutrient saving');
  if (!authorized('HKQuantityTypeIdentifierBodyMass')) missing.push('weight saving');
  const permission = appleHealthWriteState(missing);
  return { available: true, enabled, requiresDevelopmentBuild: false,
    partial: permission.partial, missing: permission.missing, message: permission.message };
}
/** Manual sync must not report success while disconnected or in Expo Go. */
export async function requireHealthConnection(accountId?: string): Promise<HealthStatus> {
  const status = await getHealthStatus(accountId);
  if (!status.available || !status.enabled) throw new Error(status.message);
  return status;
}
/** Explicit user action: asks HealthKit to show its type-by-type permission sheet. */
export async function requestHealthAccess(accountId?: string): Promise<HealthStatus> {
  if (Platform.OS === 'android') return requestHealthConnectAccess(accountId);
  const intent = healthIntents.begin(scope(accountId));
  try {
    invalidateHealthCaches(accountId);
    const module = await loadHealthKit();
    if (!intent.current()) return getHealthStatus(accountId);
    if (!module) throw new Error(unavailableStatus().message);
    const completed = await module.requestAuthorization({ toRead: [...READ_TYPES, ...EXTRA_READ_TYPES], toShare: WRITE_TYPES });
    if (!intent.current()) return getHealthStatus(accountId);
    if (!completed) throw new Error('Apple Health authorization could not finish. Please try connecting again.');
    // A completed sheet does not mean that every read/write permission was granted.
    await intent.commit(async current => {
      await AsyncStorage.setItem(settingsKey(accountId), 'true');
      if (!current()) return;
      invalidateHealthCaches(accountId);
      optInCache.set(scope(accountId), { value: true, at: Date.now() });
      await import('./backgroundSteps').then(module => current() ? module.resumeBackgroundSteps(accountId) : undefined).catch(() => undefined);
    });
    return getHealthStatus(accountId);
  } finally { intent.finish(); }
}
/** Disconnects Oakawol Calorie Tracker; OS permissions are managed separately in Apple Health. */
export async function setHealthEnabled(enabled: boolean, accountId?: string): Promise<HealthStatus> {
  if (Platform.OS === 'android') return setHealthConnectEnabled(enabled, accountId);
  if (enabled) return requestHealthAccess(accountId);
  const intent = healthIntents.begin(scope(accountId));
  try {
    invalidateHealthCaches(accountId);
    await intent.commit(async current => {
      await AsyncStorage.setItem(settingsKey(accountId), 'false');
      if (!current()) return;
      invalidateHealthCaches(accountId);
      optInCache.set(scope(accountId), { value: false, at: Date.now() });
      await import('./backgroundSteps').then(module => current() ? module.pauseBackgroundSteps(accountId) : undefined).catch(() => undefined);
    });
    return getHealthStatus(accountId);
  } finally { intent.finish(); }
}
function dateRange(date: string): { startDate: Date; endDate: Date; strictStartDate: true; strictEndDate: true } {
  const startDate = parseLocalDate(date); startDate.setHours(0, 0, 0, 0);
  const endDate = new Date(startDate); endDate.setDate(endDate.getDate() + 1);
  return { startDate, endDate, strictStartDate: true, strictEndDate: true };
}
function nonnegative(value: number | undefined): number | null { return value !== undefined && Number.isFinite(value) && value >= 0 ? value : null; }
/** Uses HealthKit statistics, which reconcile overlapping device step/energy data. */
export function readHealthSummary(date: string, accountId?: string, options?: { fresh?: boolean; stepsOnly?: boolean }): Promise<HealthSummary> {
  if (Platform.OS === 'android') return readHealthConnectSummary(date, accountId, options);
  // A date before and after a device timezone change can cover different
  // native samples. Capture the actual window for both the key and the read.
  let day: ReturnType<typeof dateRange>;
  try { day = dateRange(date); } catch (error) { return Promise.reject(error); }
  const ownerScope = scope(accountId);
  const key = `${ownerScope}:${date}:${day.startDate.getTime()}:${day.endDate.getTime()}`;
  const stepKey = `${ownerScope}:${day.startDate.getTime()}:${day.endDate.getTime()}`;
  if (options?.stepsOnly) {
    // A newer narrow refresh takes precedence over an older full summary.
    const refreshingSteps = stepsWindowInFlight.get(stepKey);
    if (!options.fresh && refreshingSteps) return refreshingSteps.then(steps => ({ date, steps, activeCalories: null, weightKg: null, sleepMinutes: null }));
    const pending = summaryInFlight.get(key);
    if (!options.fresh && pending) return pending;
    const known = summaryCache.get(key);
    if (!options.fresh && known && healthCacheFresh(known.at, SUMMARY_CACHE_MS)) return Promise.resolve(known.value);
    const { startDate, endDate } = day;
    return readHealthStepsWindow(startDate, endDate, accountId, options).then(steps => ({ date, steps, activeCalories: null, weightKg: null, sleepMinutes: null }));
  }
  if (options?.fresh) {
    // Removing the old promise revokes its ability to publish, even if
    // it finishes after this replacement has already cleared itself.
    summaryCache.delete(key);
    summaryInFlight.delete(key);
  }
  if (!options?.fresh) {
    const cached = summaryCache.get(key);
    if (cached && healthCacheFresh(cached.at, SUMMARY_CACHE_MS)) return Promise.resolve(cached.value);
  }
  return dedupeHealth(summaryInFlight, key, async current => {
    const windowAtStart = stepsWindowCache.get(stepKey);
    const { value: measured, complete, stepsAt } = await readHealthSummaryOnce(date, day, accountId, !options?.fresh);
    if (!current()) throw new Error('Health summary read superseded');
    const refreshed = stepsWindowCache.get(stepKey);
    const value = refreshed && refreshed !== windowAtStart && healthCacheFresh(refreshed.at, SUMMARY_CACHE_MS)
      ? { ...measured, steps: refreshed.value } : measured;
    if (!complete) return value; // Retry transient per-metric failures on the next read.
    const at = stepsAt ?? Date.now();
    if (options?.fresh && windowAtStart && refreshed === windowAtStart && !stepsWindowInFlight.has(stepKey)) {
      stepsWindowCache.set(stepKey, { value: value.steps, at });
    }
    summaryCache.set(key, { value, at });
    while (summaryCache.size > 32) {
      const oldest = summaryCache.keys().next().value;
      if (oldest === undefined) break;
      summaryCache.delete(oldest);
    }
    return value;
  });
}
async function readHealthSummaryOnce(date: string, range: ReturnType<typeof dateRange>, accountId: string | undefined, reuseSteps: boolean): Promise<{ value: HealthSummary; complete: boolean; stepsAt?: number }> {
  const module = await connected(accountId);
  if (!module) return { value: { date, steps: null, activeCalories: null, weightKg: null, sleepMinutes: null }, complete: true };
  // Wide query with no clipping. Sleep is attributed by wake
  // time in the shared helper so a full day sleep after a night
  // shift and a full early evening sleep both count whole.
  const sleepStart = new Date(range.startDate.getTime() - 2 * 24 * 60 * 60 * 1000);
  const sleepEnd = sleepContinuationEnd(range.endDate);
  const stepKey = `${scope(accountId)}:${range.startDate.getTime()}:${range.endDate.getTime()}`;
  const knownSteps = reuseSteps ? stepsWindowCache.get(stepKey) : undefined;
  const recentSteps = knownSteps && healthCacheFresh(knownSteps.at, SUMMARY_CACHE_MS) ? knownSteps : undefined;
  const [stepsRead, energyRead, weightRead, sleepRead] = await Promise.allSettled([
    recentSteps
      ? Promise.resolve(recentSteps.value)
      : module.queryStatisticsForQuantity(READ_TYPES[0], ['cumulativeSum'], { unit: 'count', filter: { date: range } }).then(value => nonnegative(value.sumQuantity?.quantity)),
    module.queryStatisticsForQuantity(READ_TYPES[1], ['cumulativeSum'], { unit: 'kcal', filter: { date: range } }),
    module.queryQuantitySamples(READ_TYPES[2], { unit: 'kg', limit: 1, ascending: false, filter: { date: range } }),
    module.queryCategorySamples(EXTRA_READ_TYPES[0], { limit: 0, ascending: true, filter: { date: { startDate: sleepStart, endDate: sleepEnd, strictStartDate: true, strictEndDate: false } } }),
  ]);
  // A failed weight/energy read must not discard steps or sleep that
  // HealthKit really returned. A total provider failure is still an
  // error, and a partially successful read is never cached as complete.
  const steps = stepsRead.status === 'fulfilled' ? stepsRead.value : null;
  const energy = energyRead.status === 'fulfilled' ? energyRead.value : null;
  const weight = weightRead.status === 'fulfilled' ? weightRead.value : [];
  const sleep = sleepRead.status === 'fulfilled' ? sleepRead.value : [];
  const complete = [stepsRead, energyRead, weightRead, sleepRead].every(read => read.status === 'fulfilled');
  const asleep = sleep.filter(sample => [1, 3, 4, 5].includes(Number(sample.value)));
  const raw = (sample: typeof asleep[number]) => ({
    start: sample.startDate.getTime(),
    end: sample.endDate.getTime(),
  });
  // Staged sleep wins over a generic summary of the same night.
  // Generic sleep outside staged coverage such as a nap still
  // counts on the day that nap ends.
  const stagedIntervals = asleep.filter(sample => Number(sample.value) >= 3).map(raw);
  const genericIntervals = asleep.filter(sample => Number(sample.value) === 1).map(raw);
  const sleepMinutes = sleepMinutesForWakeDate(stagedIntervals, genericIntervals, range.startDate.getTime(), range.endDate.getTime());
  if (stepsRead.status === 'rejected' && energyRead.status === 'rejected'
    && weightRead.status === 'rejected' && sleepMinutes === null) throw stepsRead.reason;
  return { value: {
    date, steps, activeCalories: nonnegative(energy?.sumQuantity?.quantity),
    weightKg: nonnegative(weight[0]?.quantity),
    sleepMinutes,
  }, complete, stepsAt: recentSteps?.at };
}
export function readHealthStepsWindow(
  start: Date,
  end: Date,
  accountId?: string,
  options?: { fresh?: boolean },
): Promise<number | null> {
  if (Platform.OS === 'android') return readHealthConnectStepsWindow(start, end, accountId, options);
  const ownerScope = scope(accountId);
  const key = `${ownerScope}:${start.getTime()}:${end.getTime()}`;
  const summaryKey = `${ownerScope}:${localDate(start)}:${start.getTime()}:${end.getTime()}`;
  if (options?.fresh) {
    stepsWindowCache.delete(key);
    stepsWindowInFlight.delete(key);
  }
  const cached = stepsWindowCache.get(key);
  if (cached && healthCacheFresh(cached.at, SUMMARY_CACHE_MS)) return Promise.resolve(cached.value);
  return dedupeHealth(stepsWindowInFlight, key, async current => {
    const module = await connected(accountId);
    if (!module) return null;
    const steps = await module.queryStatisticsForQuantity(READ_TYPES[0], ['cumulativeSum'], {
      unit: 'count',
      filter: { date: { startDate: start, endDate: end, strictStartDate: true, strictEndDate: true } },
    });
    const value = nonnegative(steps.sumQuantity?.quantity);
    if (!current()) return null;
    stepsWindowCache.set(key, { value, at: Date.now() });
    // The same calendar/window may already be cached as a full summary.
    // Update only its step metric, without extending other metrics' TTL.
    const summary = summaryCache.get(summaryKey);
    if (summary && summary.value.steps !== value) {
      summaryCache.set(summaryKey, { ...summary, value: { ...summary.value, steps: value } });
    }
    while (stepsWindowCache.size > 32) {
      const oldest = stepsWindowCache.keys().next().value;
      if (oldest === undefined) break;
      stepsWindowCache.delete(oldest);
    }
    return value;
  });
}
/** Latest external sample per local day; own exports are excluded to prevent loops. */
async function readHealthWeightsRaw(days = 90, accountId?: string): Promise<WeightLog[]> {
  if (Platform.OS === 'android') return readHealthConnectWeights(days, accountId);
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('Choose between 1 and 365 days of Apple Health weights.');
  const module = await connected(accountId); if (!module) return [];
  const today = localDate();
  const end = dateRange(today).endDate; const start = dateRange(shiftDate(today, 1 - days)).startDate;
  const samples = await module.queryQuantitySamples(READ_TYPES[2], { unit: 'kg', limit: 0, ascending: false, filter: { date: { startDate: start, endDate: end, strictStartDate: true, strictEndDate: true } } });
  const dates = new Map<string, WeightLog>();
  for (const sample of samples) {
    if (String(sample.metadata.HKSyncIdentifier ?? '').startsWith('reshape:') || sample.sourceRevision.source.bundleIdentifier === 'app.reshape.nutrition') continue;
    if (!Number.isFinite(sample.quantity) || sample.quantity < 30 || sample.quantity > 400) continue;
    const date = localDate(sample.startDate);
    if (date > today || dates.has(date)) continue;
    dates.set(date, { id: `health-${sha256(sample.uuid).slice(0, 32)}`, date, weight: Math.round(sample.quantity * 1000) / 1000, note: `Imported from Apple Health (${sample.uuid})` });
  }
  return [...dates.values()].sort((a, b) => a.date.localeCompare(b.date));
}
const weightTombstoneKey = (accountId?: string) => `@reshape/health-weight-tombstones/${scope(accountId)}/v1`;
interface WeightTombstone { date: string; weight?: number }
// Tombstones load once per account. Clearing one during a ninety day
// weight export used to reread storage for every weight, even when no
// tombstone had ever existed. Storage is written only on a real change.
const tombstoneCache = new Map<string, WeightTombstone[]>();
const tombstoneInFlight = new Map<string, Promise<WeightTombstone[]>>();
function parseWeightTombstones(raw: string | null): WeightTombstone[] {
  const value: unknown = raw ? JSON.parse(raw) : [];
  if (!Array.isArray(value)) throw new Error('Deleted health weights could not be read. Please try syncing again.');
  return value.filter((item): item is WeightTombstone => Boolean(item)
    && typeof (item as WeightTombstone).date === 'string'
    && ((item as WeightTombstone).weight === undefined || Number.isFinite((item as WeightTombstone).weight)));
}
async function readWeightTombstones(accountId?: string, expectedGen?: number): Promise<WeightTombstone[]> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return [];
  const cached = tombstoneCache.get(key);
  if (cached) return [...cached];
  const readGen = cacheGeneration.get(key) ?? 0;
  const loaded = await dedupeHealth(tombstoneInFlight, key, async current => {
    // A temporary storage read error is not an empty deletion list.
    // Caching that fallback would resurrect previous deleted weights
    // and a later deletion could overwrite their durable markers.
    const value = parseWeightTombstones(await AsyncStorage.getItem(weightTombstoneKey(accountId)));
    if (!current() || (cacheGeneration.get(key) ?? 0) !== readGen) throw new Error('Deleted health weights read superseded.');
    tombstoneCache.set(key, value);
    return value;
  });
  return [...loaded];
}
async function addWeightTombstone(date: string, weight: number | undefined, accountId?: string, expectedGen?: number): Promise<void> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return;
  const current = await readWeightTombstones(accountId, gen);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return;
  const next = [...current.filter(item => item.date !== date), { date, weight }].slice(-400);
  await AsyncStorage.setItem(weightTombstoneKey(accountId), JSON.stringify(next));
  if ((cacheGeneration.get(key) ?? 0) !== gen) return;
  tombstoneCache.set(key, next);
}
async function clearWeightTombstone(date: string, accountId?: string, expectedGen?: number): Promise<void> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return;
  const current = await readWeightTombstones(accountId, gen);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return;
  if (!current.some(item => item.date === date)) return;
  const next = current.filter(item => item.date !== date);
  await AsyncStorage.setItem(weightTombstoneKey(accountId), JSON.stringify(next));
  if ((cacheGeneration.get(key) ?? 0) !== gen) return;
  tombstoneCache.set(key, next);
}
export async function readHealthWeights(days = 90, accountId?: string): Promise<WeightLog[]> {
  const imported = await readHealthWeightsRaw(days, accountId);
  // The native query can take long enough for a diary delete to
  // complete. Filter against the current markers after the query,
  // not the snapshot taken before it started.
  const tombstones = await readWeightTombstones(accountId);
  if (!tombstones.length || !imported.length) return imported;
  // One bucket per date, retaining historical duplicate markers and the
  // original weight tolerance. A 90-day sync need not scan deletions
  // for every unrelated date in the account history.
  const matches = (item: WeightTombstone, entry: WeightLog) => item.weight === undefined || Math.abs(item.weight - entry.weight) < 0.001;
  if (imported.length === 1 || tombstones.length <= 3) {
    return imported.filter(entry => !tombstones.some(item => item.date === entry.date && matches(item, entry)));
  }
  const byDate = new Map<string, WeightTombstone[]>();
  for (const item of tombstones) {
    const entries = byDate.get(item.date);
    if (entries) entries.push(item); else byDate.set(item.date, [item]);
  }
  return imported.filter(entry => !byDate.get(entry.date)?.some(item => matches(item, entry)));
}
/**
 * Native steps detail. iOS buckets come from HKStatisticsCollectionQuery
 * (hourly for today, daily for week/month), which reconciles overlapping
 * iPhone + Watch data. Sessions are real walking/running/hiking workouts
 * plus derived sessions grouped from contiguous step samples. Distance,
 * active energy and workouts stay null when Apple Health returns nothing
 * for them (for example before the newer permissions are granted) and the
 * reason is explained in notes. Returns null when not connected.
 */
export async function readStepsDetail(range: StepsRange, accountId?: string): Promise<StepsDetail | null> {
  if (Platform.OS === 'android') return readHealthConnectStepsDetail(range, accountId);
  const module = await connected(accountId);
  if (!module) return null;
  const window = stepsRangeWindow(range);
  const skeleton = bucketSkeleton(window);
  const dateFilter = { startDate: window.start, endDate: window.end, strictStartDate: true, strictEndDate: true } as const;
  const interval = window.bucketUnit === 'hour' ? { hour: 1 } : { day: 1 };
  const notes: string[] = [];

  const collection = async (type: typeof READ_TYPES[number], unit: 'count' | 'kcal' | 'm') =>
    module.queryStatisticsCollectionForQuantity(type, ['cumulativeSum'], window.start, interval, { unit, filter: { date: dateFilter } });
  const samples = async (type: typeof READ_TYPES[number], unit: 'count' | 'kcal' | 'm') =>
    module.queryQuantitySamples(type, { unit, limit: 10000, ascending: false, filter: { date: dateFilter } }).catch(() => null);

  const [stepStats, distanceStats, energyStats, stepSamples, distanceSamples, energySamples, workouts] = await Promise.all([
    collection(READ_TYPES[0], 'count').catch(() => null),
    collection(READ_TYPES[3], 'm').catch(() => null),
    collection(READ_TYPES[1], 'kcal').catch(() => null),
    samples(READ_TYPES[0], 'count'),
    samples(READ_TYPES[3], 'm'),
    samples(READ_TYPES[1], 'kcal'),
    module.queryWorkoutSamples({ limit: 200, ascending: false, filter: { date: dateFilter } }).catch(() => null),
  ]);
  if (stepStats === null && stepSamples === null) {
    throw new Error('Apple Health could not load step history. Try Sync Apple Health in Profile.');
  }
  if (stepSamples !== null && stepSamples.length >= 10000) {
    notes.push('Step samples were capped for this range, so derived sessions may miss the oldest walks. Totals still come from Apple Health statistics.');
  }

  const sources = new Set<string>();
  for (const stats of [...(stepStats ?? []), ...(distanceStats ?? []), ...(energyStats ?? [])]) {
    for (const source of stats.sources ?? []) if (source.name) sources.add(source.name);
  }
  const bucketValues = (stats: typeof stepStats) =>
    (stats ?? []).map(item => ({ start: item.startDate?.getTime() ?? NaN, value: nonnegative(item.sumQuantity?.quantity) }))
      .filter(item => Number.isFinite(item.start));
  const stepBuckets = mergeBucketValues(skeleton, bucketValues(stepStats));
  const distanceBuckets = mergeBucketValues(skeleton, bucketValues(distanceStats));
  const energyBuckets = mergeBucketValues(skeleton, bucketValues(energyStats));
  const buckets = skeleton.map((bucket, index) => ({
    start: bucket.start.toISOString(), end: bucket.end.toISOString(),
    steps: stepBuckets[index] ?? null,
    distanceMeters: distanceBuckets[index] ?? null,
    activeCalories: energyBuckets[index] ?? null,
  }));

  const stepInputs: StepRecordInput[] = (stepSamples ?? []).map(sample => ({
    start: sample.startDate.getTime(), end: sample.endDate.getTime(), count: sample.quantity,
    source: sample.sourceRevision.source.name || null,
  }));
  const distanceInputs: IntervalValueInput[] = (distanceSamples ?? []).map(sample => ({
    start: sample.startDate.getTime(), end: sample.endDate.getTime(), value: sample.quantity,
    source: sample.sourceRevision.source.name || null,
  }));
  const energyInputs: IntervalValueInput[] = (energySamples ?? []).map(sample => ({
    start: sample.startDate.getTime(), end: sample.endDate.getTime(), value: sample.quantity,
    source: sample.sourceRevision.source.name || null,
  }));
  for (const input of [...stepInputs, ...distanceInputs]) if (input.source) sources.add(input.source);

  const workoutLabels = new Map<number, string>([
    [module.WorkoutActivityType.walking, 'Walking'],
    [module.WorkoutActivityType.running, 'Running'],
    [module.WorkoutActivityType.hiking, 'Hiking'],
  ]);
  const rawWorkouts = (workouts ?? []).filter(w => workoutLabels.has(w.workoutActivityType)).slice(0, 30);
  const workoutSessions: WalkingSession[] = [];
  for (let i = 0; i < rawWorkouts.length; i += 5) {
    const batch = rawWorkouts.slice(i, i + 5);
    const batchSessions = await Promise.all(batch.map(async (workout): Promise<WalkingSession | null> => {
      const start = workout.startDate.getTime(); const end = workout.endDate.getTime();
      if (!(end > start)) return null;
      const source = workout.sourceRevision.source.name || null;
      if (source) sources.add(source);
      const durationMinutes = workout.duration.quantity > 0 ? workout.duration.quantity / 60 : (end - start) / 60000;
      const stepsStat = await module.queryStatisticsForQuantity(READ_TYPES[0], ['cumulativeSum'], {
        unit: 'count',
        filter: { date: { startDate: workout.startDate, endDate: workout.endDate, strictStartDate: true, strictEndDate: true } },
      }).catch(() => null);
      const distanceMeters = nonnegative(workout.totalDistance?.quantity)
        ?? intervalValueForWindow(distanceInputs, start, end, source);
      return {
        id: `workout-${workout.uuid}`,
        kind: 'workout',
        label: workoutLabels.get(workout.workoutActivityType) ?? 'Workout',
        start: workout.startDate.toISOString(), end: workout.endDate.toISOString(),
        durationMinutes,
        steps: nonnegative(stepsStat?.sumQuantity?.quantity),
        distanceMeters,
        activeCalories: nonnegative(workout.totalEnergyBurned?.quantity)
          ?? intervalValueForWindow(energyInputs, start, end, source),
        paceMinPerKm: paceMinPerKm(durationMinutes, distanceMeters),
        source,
      };
    }));
    for (const session of batchSessions) if (session !== null) workoutSessions.push(session);
  }

  const derived = deriveWalkingSessions(stepInputs, {
    distanceRecords: distanceInputs, energyRecords: energyInputs,
    excludeWindows: workoutSessions.map(s => ({ start: Date.parse(s.start), end: Date.parse(s.end) })),
  });
  const sessions = [...workoutSessions, ...derived]
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start)).slice(0, 40);
  if (!sessions.length) {
    notes.push('No walking session was recorded in this range. Sessions appear from real Apple Health workouts, or are derived from contiguous step samples of 3+ minutes.');
  }
  if (sumNullable(distanceBuckets) === null) {
    notes.push('Apple Health returned no distance for this range, so distance and pace are unavailable. If you connected before this update, disconnect and connect Apple Health again in Profile to allow distance and workouts.');
  }

  return {
    range, start: window.start.toISOString(), end: window.end.toISOString(), buckets, sessions,
    totalSteps: sumNullable(stepBuckets),
    totalDistanceMeters: sumNullable(distanceBuckets),
    totalActiveCalories: sumNullable(energyBuckets),
    sources: [...sources].sort(),
    syncedAt: new Date().toISOString(),
    notes,
  };
}

function sharingAuthorized(module: HealthKit, type: string): boolean {
  return module.authorizationStatusFor(type as typeof WRITE_TYPES[number])
    === module.AuthorizationStatus.sharingAuthorized;
}
function ensureSharing(module: HealthKit, types: readonly string[]): void {
  if (types.some(type => !sharingAuthorized(module, type))) {
    throw new Error('Allow Oakawol Calorie Tracker to write nutrition and weight in Apple Health to finish syncing.');
  }
}
// Pending deletes load once per account. Exporting ninety days of
// meals used to reread this list before every single meal write.
const pendingDeleteCache = new Map<string, string[]>();
const pendingDeleteInFlight = new Map<string, Promise<string[]>>();
function parsePendingDeletes(raw: string | null): string[] {
  if (!raw) return [];
  // A damaged outbox must surface an error instead of silently dropping deletions.
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string' && item.length > 0 && item.length <= 500)) {
    throw new Error('Pending Apple Health deletions could not be read. Please try syncing again.');
  }
  return [...new Set(value as string[])];
}
async function readPendingDeletes(accountId?: string, expectedGen?: number): Promise<string[]> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return [];
  const cached = pendingDeleteCache.get(key);
  if (cached) return [...cached];
  const readGen = cacheGeneration.get(key) ?? 0;
  const loaded = await dedupeHealth(pendingDeleteInFlight, key, async current => {
    const value = parsePendingDeletes(await AsyncStorage.getItem(pendingDeleteKey(accountId)));
    if (!current() || (cacheGeneration.get(key) ?? 0) !== readGen) throw new Error('Pending Apple Health deletions read superseded.');
    pendingDeleteCache.set(key, value);
    return value;
  });
  return [...loaded];
}
async function deleteMealSamples(module: HealthKit, id: string, accountId?: string, expectedGen?: number): Promise<boolean> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  let missing = false;
  for (const type of ALL_NUTRITION_TYPES) {
    if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
    if (!sharingAuthorized(module, type)) { missing = true; continue; }
    await module.deleteObjects(type, { metadata: { withMetadataKey: 'HKSyncIdentifier', operatorType: module.ComparisonPredicateOperator.equalTo, value: syncId(type, id, accountId) } });
  }
  if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
  if (missing) {
    throw new Error('Apple Health is partly connected. Some saved meal parts cannot be removed until you tap Review permissions and allow meal saving.');
  }
  return true;
}
async function deleteWeightSamples(module: HealthKit, date: string, accountId?: string, expectedGen?: number): Promise<boolean> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
  const type = READ_TYPES[2];
  ensureSharing(module, [type]);
  await module.deleteObjects(type, { metadata: { withMetadataKey: 'HKSyncIdentifier', operatorType: module.ComparisonPredicateOperator.equalTo, value: syncId('weight', date, accountId) } });
  if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
  invalidateWrittenWeight(key, date);
  return true;
}
async function clearPendingDelete(id: string, accountId?: string, expectedGen?: number): Promise<void> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return;
  const pending = await readPendingDeletes(accountId, gen);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return;
  if (!pending.includes(id)) return;
  const remaining = pending.filter(item => item !== id);
  await AsyncStorage.setItem(pendingDeleteKey(accountId), JSON.stringify(remaining));
  if ((cacheGeneration.get(key) ?? 0) !== gen) return;
  pendingDeleteCache.set(key, remaining);
}
// Exported fingerprints. Automatic sync used to rewrite ninety days of
// meals and weights into the health store on every app open and every
// foreground return. Unchanged records now skip the native write.
const exportedKey = (accountId?: string) => `@reshape/health-exported/${scope(accountId)}/v1`;
const healthOptInKey = (accountId?: string) => Platform.OS === 'android'
  ? `@reshape/health-connect/${scope(accountId)}/v1`
  : settingsKey(accountId);
let exportedCache: { account: string; gen: number; map: Record<string, string> } | null = null;
let exportedPersistTimer: ReturnType<typeof setTimeout> | null = null;
let exportedPersistTarget: { account: string; gen: number } | null = null;
let exportedPersistQueue: Promise<unknown> = Promise.resolve();
let exportQueue: Promise<unknown> = Promise.resolve();
function exportOrdered<T>(action: () => Promise<T>): Promise<T> {
  const next = exportQueue.catch(() => undefined).then(action);
  exportQueue = next;
  return next;
}
function parseExportedMap(raw: string | null): Record<string, string> {
  const map: Record<string, string> = {};
  try {
    const parsed = raw ? JSON.parse(raw) as unknown : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value === 'string') map[key] = value;
      }
    }
  } catch { /* A damaged fingerprint map only costs one full export. */ }
  // A map stored by an older build can be far past the cap. Prune on
  // load and on prime, not only when the next record is written.
  pruneHealthExportMap(map);
  return map;
}
async function loadExported(
  accountId?: string,
  current: () => boolean = () => true,
  expectedGen?: number,
): Promise<Record<string, string> | null> {
  const account = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(account) ?? 0);
  if (!current() || (cacheGeneration.get(account) ?? 0) !== gen) return null;
  if (exportedCache?.account === account && exportedCache.gen === gen) return exportedCache.map;
  // The single in-memory map changes owners only after the old
  // owner's pending fingerprint write has settled.
  await flushExportedPersist();
  if (!current() || (cacheGeneration.get(account) ?? 0) !== gen) return null;
  const map = parseExportedMap(await AsyncStorage.getItem(exportedKey(accountId)).catch(() => null));
  if (!current() || (cacheGeneration.get(account) ?? 0) !== gen) return null;
  exportedCache = { account, gen, map };
  return map;
}
function flushExportedPersist(): Promise<unknown> {
  if (exportedPersistTimer) {
    clearTimeout(exportedPersistTimer);
    exportedPersistTimer = null;
    const target = exportedPersistTarget;
    exportedPersistTarget = null;
    const cache = exportedCache;
    if (cache && (!target || (cache.account === target.account && cache.gen === target.gen))
      && (cacheGeneration.get(cache.account) ?? 0) === cache.gen) {
      // Capture the owner and serialized snapshot now, not after another
      // account has replaced the live map. Serialize disk writes so
      // an older snapshot cannot finish after a newer one.
      const account = cache.account;
      const gen = cache.gen;
      const key = `@reshape/health-exported/${account}/v1`;
      const raw = JSON.stringify(trimHealthExportMap(cache.map));
      exportedPersistQueue = exportedPersistQueue.catch(() => undefined)
        .then(() => {
          if ((cacheGeneration.get(account) ?? 0) !== gen) return;
          return AsyncStorage.setItem(key, raw);
        }).catch(() => undefined);
    }
  }
  return exportedPersistQueue;
}
function scheduleExportedPersist(accountId?: string, expectedGen?: number) {
  const account = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(account) ?? 0);
  if ((cacheGeneration.get(account) ?? 0) !== gen) return;
  if (exportedCache?.account !== account || exportedCache.gen !== gen) return;
  if (exportedPersistTimer) clearTimeout(exportedPersistTimer);
  exportedPersistTarget = { account, gen };
  exportedPersistTimer = setTimeout(() => {
    if ((cacheGeneration.get(account) ?? 0) !== gen) {
      if (exportedPersistTarget?.account === account && exportedPersistTarget.gen === gen) {
        exportedPersistTimer = null;
        exportedPersistTarget = null;
      }
      return;
    }
    void flushExportedPersist();
  }, 600);
}
export interface HealthExportOptions { force?: boolean }
async function writeWithFingerprint(
  kind: 'meal' | 'weight',
  id: string,
  fingerprint: string,
  accountId: string | undefined,
  options: HealthExportOptions | undefined,
  write: () => Promise<boolean>,
  before?: () => Promise<void>,
  expectedGen?: number,
): Promise<void> {
  const account = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(account) ?? 0);
  if ((cacheGeneration.get(account) ?? 0) !== gen) return;
  if (before) await before();
  if ((cacheGeneration.get(account) ?? 0) !== gen) return;
  // Never mark a record exported while health sync is off. Enabling
  // it later must still export the full history.
  // Cached opt in: one storage read per minute at most, refreshed
  // immediately by connect and disconnect, not one per record.
  const opted = await optedIn(accountId).catch(() => false);
  if ((cacheGeneration.get(account) ?? 0) !== gen) return;
  if (!opted) { await write(); return; }
  const map = await loadExported(accountId, () => (cacheGeneration.get(account) ?? 0) === gen, gen);
  if (!map || (cacheGeneration.get(account) ?? 0) !== gen) return;
  const key = healthExportKey(kind, id);
  if (!options?.force && map[key] === fingerprint) {
    // Seen again inside the export window: refresh insertion order
    // so pruning drops records that fell out of the window first,
    // never a record the current sync is still skipping by.
    delete map[key];
    map[key] = fingerprint;
    return;
  }
  const handled = await write();
  if ((cacheGeneration.get(account) ?? 0) !== gen) return;
  // Opt-in can be revoked while the fingerprint cache is loading or a
  // native queue is blocked. A skipped native write is not an export.
  // Do not suppress retry on reconnect with a false fingerprint.
  if (!handled) return;
  // Refresh insertion order so trimming keeps recent records.
  delete map[key];
  map[key] = fingerprint;
  // Prune the live map too, not only the persisted copy, so memory
  // and storage hold the same capped window.
  pruneHealthExportMap(map);
  scheduleExportedPersist(accountId, gen);
}
async function forgetExported(kind: 'meal' | 'weight', id: string, accountId?: string, expectedGen?: number): Promise<void> {
  const account = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(account) ?? 0);
  if ((cacheGeneration.get(account) ?? 0) !== gen) return;
  const map = await loadExported(accountId, () => (cacheGeneration.get(account) ?? 0) === gen, gen);
  if (!map || (cacheGeneration.get(account) ?? 0) !== gen) return;
  const key = healthExportKey(kind, id);
  if (key in map) { delete map[key]; scheduleExportedPersist(accountId, gen); }
}

/** Immutable diary IDs + stable sync versions make retries idempotent in HealthKit. */
function writeMealNow(log: FoodLog, accountId?: string, expectedGen?: number): Promise<boolean> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return Promise.resolve(false);
  if (Platform.OS === 'android') return writeMealToHealthConnect(log, accountId);
  return ordered(async () => {
    if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
    const module = await connected(accountId);
    if (!module || (cacheGeneration.get(key) ?? 0) !== gen) return false;
    if (!log.id || !Object.values(log.macros).every(value => Number.isFinite(value) && value >= 0)) throw new Error('This meal has invalid nutrition values.');
    // A stale export snapshot must never overwrite an outstanding delete.
    const pending = await readPendingDeletes(accountId, gen);
    if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
    if (pending.includes(log.id)) {
      if (!await deleteMealSamples(module, log.id, accountId, gen)) return false;
      if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
      await clearPendingDelete(log.id, accountId, gen);
      return (cacheGeneration.get(key) ?? 0) === gen;
    }
    const timestamp = healthExportTimestamp(log);
    const mainValues = [log.macros.calories, log.macros.protein, log.macros.carbs, log.macros.fat];
    const entries: { type: string; unit: 'kcal' | 'g'; value: number | undefined; extra: boolean }[] = [
      ...NUTRITION_TYPES.map((type, index) => ({
        type, unit: index === 0 ? 'kcal' as const : 'g' as const,
        value: mainValues[index]!, extra: false,
      })),
      ...healthExtraNutrientValues(log).map(extra => ({
        type: extra.type, unit: 'g' as const, value: extra.grams, extra: true,
      })),
    ];
    const allowed = entries.filter(entry => sharingAuthorized(module, entry.type));
    if (!allowed.some(entry => !entry.extra)) {
      throw new Error('Allow Oakawol Calorie Tracker to write nutrition in Apple Health to finish syncing. Tap Review permissions in Profile.');
    }
    // Allowed parts still save when permission is partial. The
    // status message names the missing part in plain words.
    for (const entry of allowed) {
      if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
      if (entry.value === undefined || (!entry.extra && entry.value === 0)) {
        // Unknown extra deletes any old sample. It never becomes
        // zero. A known true zero extra writes zero below, same
        // as the Android Nutrition record.
        await module.deleteObjects(entry.type as typeof WRITE_TYPES[number], { metadata: { withMetadataKey: 'HKSyncIdentifier', operatorType: module.ComparisonPredicateOperator.equalTo, value: syncId(entry.type, log.id, accountId) } });
        continue;
      }
      const result = await module.saveQuantitySample(entry.type as typeof WRITE_TYPES[number], entry.unit, entry.value, timestamp, timestamp, { HKSyncIdentifier: syncId(entry.type, log.id, accountId), HKSyncVersion: Date.now(), HKWasUserEntered: true });
      if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
      if (!result) throw new Error('Apple Health could not save this meal. Your diary is saved; try syncing again.');
    }
    return (cacheGeneration.get(key) ?? 0) === gen;
  });
}
/** Deletes only samples exported for this account and diary ID. */
function removeMealNow(id: string, accountId?: string, expectedGen?: number): Promise<void> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return Promise.resolve();
  if (Platform.OS === 'android') return removeMealFromHealthConnect(id, accountId);
  return ordered(async () => {
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    if (!id || id.length > 500) throw new Error('This meal has an invalid sync identifier.');
    const pending = await readPendingDeletes(accountId, gen);
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    if (!pending.includes(id)) {
      const next = [...pending, id];
      await AsyncStorage.setItem(pendingDeleteKey(accountId), JSON.stringify(next));
      if ((cacheGeneration.get(key) ?? 0) !== gen) return;
      pendingDeleteCache.set(key, next);
    }
    // Persist before the opt in, native availability and permission
    // checks: deleting while disconnected must still remove the old
    // sample when health is connected again.
    if (!await optedIn(accountId)) return;
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    const module = await connected(accountId); if (!module) return;
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    if (!await deleteMealSamples(module, id, accountId, gen)) return;
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    await clearPendingDelete(id, accountId, gen);
  });
}
/** Retry durable deletions before exporting the current diary. No nested queue calls. */
export function flushHealthDeletes(accountId?: string): Promise<void> {
  const key = scope(accountId);
  const gen = cacheGeneration.get(key) ?? 0;
  if (Platform.OS === 'android') return flushHealthConnectDeletes(accountId);
  return ordered(async () => {
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    const module = await connected(accountId);
    if (!module || (cacheGeneration.get(key) ?? 0) !== gen) return;
    const pending = await readPendingDeletes(accountId, gen);
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    for (const id of pending) {
      if ((cacheGeneration.get(key) ?? 0) !== gen) return;
      const deleted = id.startsWith('weight:')
        ? await deleteWeightSamples(module, id.slice(7), accountId, gen)
        : await deleteMealSamples(module, id, accountId, gen);
      if (!deleted || (cacheGeneration.get(key) ?? 0) !== gen) return;
      // Clear each completed meal separately so a later failure retains unfinished work.
      await clearPendingDelete(id, accountId, gen);
    }
  });
}
function removeWeightNow(date: string, accountId?: string, expectedGen?: number): Promise<void> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return Promise.resolve();
  if (Platform.OS === 'android') return removeWeightFromHealthConnect(date, accountId);
  return ordered(async () => {
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    const pendingId = `weight:${date}`;
    const pending = await readPendingDeletes(accountId, gen);
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    if (!pending.includes(pendingId)) {
      const next = [...pending, pendingId];
      await AsyncStorage.setItem(pendingDeleteKey(accountId), JSON.stringify(next));
      if ((cacheGeneration.get(key) ?? 0) !== gen) return;
      pendingDeleteCache.set(key, next);
    }
    if (!await optedIn(accountId)) return;
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    const module = await connected(accountId); if (!module) return;
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    if (!await deleteWeightSamples(module, date, accountId, gen)) return;
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    await clearPendingDelete(pendingId, accountId, gen);
  });
}
/** Imported Health samples never get exported back into HealthKit. */
function writeWeightNow(log: WeightLog, accountId?: string, expectedGen?: number): Promise<boolean> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return Promise.resolve(false);
  if (Platform.OS === 'android') return writeWeightToHealthConnect(log, accountId);
  return ordered(async () => {
    if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
    if (isImportedHealthWeight(log.note)) return true;
    const module = await connected(accountId);
    if (!module || (cacheGeneration.get(key) ?? 0) !== gen) return false;
    if (!Number.isFinite(log.weight) || log.weight < 30 || log.weight > 400) throw new Error('This weight is outside the supported range.');
    const type = READ_TYPES[2]; ensureSharing(module, [type]);
    // A later manual weigh-in for a previously deleted calendar date
    // is a replacement, not the stale sample the outbox must remove.
    const pendingId = `weight:${log.date}`;
    const pending = await readPendingDeletes(accountId, gen);
    if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
    if (pending.includes(pendingId)) {
      if (!await deleteWeightSamples(module, log.date, accountId, gen)) return false;
      if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
      await clearPendingDelete(pendingId, accountId, gen);
      if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
    }
    const timestamp = parseLocalDate(log.date);
    // One sync identity per calendar day lets an edited weigh-in replace its export.
    const result = await module.saveQuantitySample(type, 'kg', log.weight, timestamp, timestamp, { HKSyncIdentifier: syncId('weight', log.date, accountId), HKSyncVersion: Date.now(), HKWasUserEntered: true });
    if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
    if (!result) throw new Error('Apple Health could not save this weight. Your weigh-in is saved in Oakawol Calorie Tracker.');
    invalidateWrittenWeight(key, log.date);
    return true;
  });
}

/**
 * Batch prime for a full health sync: opt in, weight tombstones,
 * pending deletes and export fingerprints load in one multiGet instead
 * of four separate storage reads, and only for caches not already warm.
 * A damaged pending delete list is not seeded, so its read still errors.
 */
export async function primeHealthSyncReads(accountId?: string): Promise<void> {
  const account = scope(accountId);
  const gen = cacheGeneration.get(account) ?? 0;
  const optInFresh = Platform.OS === 'android'
    ? healthConnectSyncCachesWarm(accountId)
    : Boolean(optInCache.get(account) && healthCacheFresh(optInCache.get(account)!.at, OPT_IN_CACHE_MS));
  const pendingWarm = Platform.OS === 'android' ? optInFresh : pendingDeleteCache.has(account);
  if (optInFresh && pendingWarm && tombstoneCache.has(account) && exportedCache?.account === account && exportedCache.gen === gen) return;
  const pendingKey = Platform.OS === 'android'
    ? `@reshape/health-connect/${account}/pending-meal-deletes/v1`
    : pendingDeleteKey(accountId);
  // A batched read can resolve after an opt-in change or account deletion.
  // Never repopulate the invalidated caches with its old snapshot.
  const marker = {};
  primeReadsInFlight.set(account, marker);
  const current = () => primeReadsInFlight.get(account) === marker && (cacheGeneration.get(account) ?? 0) === gen;
  try {
    const cacheAtRead = exportedCache;
    const diskAtRead = exportedPersistQueue;
    await diskAtRead;
    const entries = await AsyncStorage.multiGet([
      healthOptInKey(accountId), weightTombstoneKey(accountId), pendingKey, exportedKey(accountId),
    ]).catch(() => null);
    if (!entries || !current()) return;
    const raw = new Map(entries);
    const opted = raw.get(healthOptInKey(accountId)) === 'true';
    if (Platform.OS === 'android') seedHealthConnectOptIn(accountId, opted);
    else optInCache.set(account, { value: opted, at: Date.now() });
    if (!tombstoneCache.has(account)) {
      try { tombstoneCache.set(account, parseWeightTombstones(raw.get(weightTombstoneKey(accountId)) ?? null)); }
      catch { /* Malformed deletion data must fail closed on its actual read. */ }
    }
    if (Platform.OS === 'android') {
      seedHealthConnectPendingDeletes(accountId, raw.get(pendingKey) ?? null);
    } else if (!pendingDeleteCache.has(account)) {
      try { pendingDeleteCache.set(account, parsePendingDeletes(raw.get(pendingKey) ?? null)); }
      catch { /* Damaged outbox still errors on read. */ }
    }
    if (exportedCache?.account !== account || exportedCache.gen !== gen) {
      await exportOrdered(async () => {
        if (current() && (exportedCache?.account !== account || exportedCache.gen !== gen)) {
          // Keep the one batched read when no owner or disk writer changed
          // while it was pending. Otherwise reload the latest disk map.
          if (exportedCache === cacheAtRead && exportedPersistQueue === diskAtRead) {
            await flushExportedPersist();
            if (!current()) return;
            exportedCache = { account, gen, map: parseExportedMap(raw.get(exportedKey(accountId)) ?? null) };
          } else {
            await loadExported(accountId, current, gen);
          }
        }
      });
    }
  } finally {
    if (primeReadsInFlight.get(account) === marker) primeReadsInFlight.delete(account);
  }
}

/** Wait for any in-flight exported fingerprint write to settle. */
export function flushHealthSyncPersists(): Promise<unknown> {
  return exportedPersistQueue;
}

/** Account deletion: forget every in memory health cache for the owner. */
export function clearHealthSyncCaches(accountId?: string): void {
  healthIntents.cancel(scope(accountId));
  const account = scope(accountId);
  bumpVersion(cacheGeneration, account);
  primeReadsInFlight.delete(account);
  optInCache.delete(account);
  optInInFlight.delete(account);
  authorizedTypesCache.delete(account);
  tombstoneCache.delete(account);
  tombstoneInFlight.delete(account);
  pendingDeleteCache.delete(account);
  pendingDeleteInFlight.delete(account);
  statusInFlight.delete(account);
  statusInFlight.delete(`${account}:steps`);
  for (const key of summaryInFlight.keys()) {
    if (key.startsWith(`${account}:`)) summaryInFlight.delete(key);
  }
  for (const key of stepsWindowInFlight.keys()) {
    if (key.startsWith(`${account}:`)) stepsWindowInFlight.delete(key);
  }
  for (const key of [...summaryCache.keys()]) {
    if (key.startsWith(`${account}:`)) summaryCache.delete(key);
  }
  for (const key of [...stepsWindowCache.keys()]) {
    if (key.startsWith(`${account}:`)) stepsWindowCache.delete(key);
  }
  if (exportedPersistTarget?.account === account) {
    if (exportedPersistTimer) clearTimeout(exportedPersistTimer);
    exportedPersistTimer = null;
    exportedPersistTarget = null;
  }
  if (exportedCache?.account === account) {
    exportedCache = null;
  }
  clearHealthConnectSyncCaches(accountId);
}

export function writeMealToHealth(log: FoodLog, accountId?: string, options?: HealthExportOptions): Promise<void> {
  const key = scope(accountId);
  const gen = cacheGeneration.get(key) ?? 0;
  // Reserve the shared export queue before the first permission or
  // opt-in read. A later delete/edit cannot be overtaken by this write.
  return exportOrdered(async () => {
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    if (Platform.OS === 'android') {
      return writeWithFingerprint('meal', log.id, mealExportFingerprint(log), accountId, options, () => writeMealNow(log, accountId, gen), undefined, gen);
    }
    // The fingerprint carries the authorized write types.
    // A partial meal export can never pass as complete later.
    const module = await connected(accountId);
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    let authorizedTypes: readonly string[] = [];
    if (module) {
      const cached = authorizedTypesCache.get(key);
      if (cached && healthCacheFresh(cached.at, AUTHORIZED_TYPES_CACHE_MS)) {
        authorizedTypes = cached.types;
      } else {
        authorizedTypes = ALL_NUTRITION_TYPES.filter(type => sharingAuthorized(module, type));
        if ((cacheGeneration.get(key) ?? 0) === gen) {
          authorizedTypesCache.set(key, { types: authorizedTypes, at: Date.now() });
        }
      }
    }
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    return writeWithFingerprint(
      'meal',
      log.id,
      mealExportFingerprintForTypes(log, authorizedTypes),
      accountId,
      options,
      () => writeMealNow(log, accountId, gen),
      undefined,
      gen,
    );
  });
}
export function removeMealFromHealth(id: string, accountId?: string): Promise<void> {
  const key = scope(accountId);
  const gen = cacheGeneration.get(key) ?? 0;
  return exportOrdered(async () => {
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    await forgetExported('meal', id, accountId, gen);
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    await removeMealNow(id, accountId, gen);
  });
}
export function writeWeightToHealth(log: WeightLog, accountId?: string, options?: HealthExportOptions): Promise<void> {
  const scopeKey = scope(accountId);
  const gen = cacheGeneration.get(scopeKey) ?? 0;
  return exportOrdered(() => writeWithFingerprint(
    'weight', log.date, weightExportFingerprint(log), accountId, options,
    () => writeWeightNow(log, accountId, gen),
    () => clearWeightTombstone(log.date, accountId, gen),
    gen,
  ));
}
export function removeWeightFromHealth(date: string, weight: number | undefined, accountId?: string): Promise<void> {
  const scopeKey = scope(accountId);
  const gen = cacheGeneration.get(scopeKey) ?? 0;
  return exportOrdered(async () => {
    if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return;
    await addWeightTombstone(date, weight, accountId, gen);
    if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return;
    await forgetExported('weight', date, accountId, gen);
    if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return;
    await removeWeightNow(date, accountId, gen);
  });
}
