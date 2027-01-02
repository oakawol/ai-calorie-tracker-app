import AsyncStorage from '@react-native-async-storage/async-storage';
import { createHealthIntentQueue, healthCacheFresh, retryableHealthLoader } from './healthLifecycle';
import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';
import { localDate, parseLocalDate, shiftDate } from '../../shared/dates';
import { sha256 } from '../../shared/sha256';
import {
  bucketSkeleton, deriveWalkingSessions, intervalValueForWindow, mergeBucketValues,
  paceMinPerKm, stepsRangeWindow, sumNullable,
  type IntervalValueInput, type StepRecordInput, type StepsDetail, type StepsRange, type WalkingSession,
} from '../../shared/stepsDetail';
import type { FoodLog, WeightLog } from '../../shared/types';
import { healthExportTimestamp } from '../../shared/appSettingsLogic';
import { isImportedHealthWeight } from '../../shared/healthExport';
import { healthConnectMealExtras, healthConnectMealType } from '../../shared/healthConnectMeal';
import { sleepContinuationEnd, sleepMinutesForWakeDate } from '../../shared/sleepIntervals';
import { healthConnectPermissionState } from '../../shared/healthStatus';

type HealthConnect = typeof import('react-native-health-connect');
export interface HealthConnectStatus { available: boolean; enabled: boolean; requiresDevelopmentBuild: boolean; message: string; partial?: boolean; missing?: string[]; allowed?: string[] }
export interface HealthConnectSummary { date: string; steps: number | null; activeCalories: number | null; weightKg: number | null; sleepMinutes: number | null }
const READ_PERMISSIONS = [
  { accessType: 'read', recordType: 'Steps' },
  { accessType: 'read', recordType: 'Distance' },
  { accessType: 'read', recordType: 'ExerciseSession' },
  { accessType: 'read', recordType: 'ActiveCaloriesBurned' },
  { accessType: 'read', recordType: 'Weight' },
  { accessType: 'read', recordType: 'SleepSession' },
] as const;
const WRITE_PERMISSIONS = [
  { accessType: 'write', recordType: 'Nutrition' },
  { accessType: 'write', recordType: 'Weight' },
] as const;
const scope = (accountId?: string) => sha256(accountId || 'guest').slice(0, 24);
const settingsKey = (accountId?: string) => `@reshape/health-connect/${scope(accountId)}/v1`;
const pendingDeleteKey = (accountId?: string) => `@reshape/health-connect/${scope(accountId)}/pending-meal-deletes/v1`;
const clientId = (kind: string, id: string, accountId?: string) => `reshape:${scope(accountId)}:${kind}:${sha256(id)}`;
const healthIntents = createHealthIntentQueue();
let writeQueue: Promise<unknown> = Promise.resolve();
let backgroundStatusInFlight: Promise<HealthConnectBackgroundStatus> | null = null;
function ordered<T>(action: () => Promise<T>): Promise<T> {
  const next = writeQueue.catch(() => undefined).then(action); writeQueue = next; return next;
}
const loadNative = retryableHealthLoader(async () => {
  const module = await import('react-native-health-connect');
  const status = await module.getSdkStatus();
  if (status !== module.SdkAvailabilityStatus.SDK_AVAILABLE) return null;
  return await module.initialize() ? module : null;
});
async function load(): Promise<HealthConnect | null> {
  if (Platform.OS !== 'android' || isRunningInExpoGo()) return null;
  return loadNative();
}
const OPT_IN_CACHE_MS = 60 * 1000;
const optInCache = new Map<string, { value: boolean; at: number }>();
const optInInFlight = new Map<string, Promise<boolean>>();
const statusInFlight = new Map<string, Promise<HealthConnectStatus>>();
const summaryInFlight = new Map<string, Promise<HealthConnectSummary>>();
// Short owner and date keyed summary cache. Tab switches and focus
// returns inside the window reuse one native read instead of five.
const SUMMARY_CACHE_MS = 30 * 1000;
const summaryCache = new Map<string, { value: HealthConnectSummary; at: number }>();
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
type GrantedPermissions = Awaited<ReturnType<HealthConnect['getGrantedPermissions']>>;
let grantedCache: { value: GrantedPermissions; at: number } | null = null;
let grantedInFlight: Promise<GrantedPermissions> | null = null;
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
function invalidateHealthConnectCaches(accountId?: string): void {
  optInCache.delete(scope(accountId));
  optInInFlight.delete(scope(accountId));
  grantedCache = null;
  grantedInFlight = null;
  statusInFlight.clear();
  summaryInFlight.clear();
  summaryCache.clear();
  stepsWindowInFlight.clear();
  stepsWindowCache.clear();
  backgroundStatusInFlight = null;
}
async function optedIn(accountId?: string): Promise<boolean> {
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
/** Cached opt in read, shared with the fingerprint export gate. */
export function healthConnectOptedIn(accountId?: string): Promise<boolean> {
  return optedIn(accountId);
}
export function seedHealthConnectOptIn(accountId: string | undefined, value: boolean): void {
  optInInFlight.delete(scope(accountId));
  optInCache.set(scope(accountId), { value, at: Date.now() });
}
export function healthConnectSyncCachesWarm(accountId?: string): boolean {
  const key = scope(accountId);
  const optIn = optInCache.get(key);
  return Boolean(optIn && healthCacheFresh(optIn.at, OPT_IN_CACHE_MS) && pendingDeleteCache.has(key));
}
export function clearHealthConnectSyncCaches(accountId?: string): void {
  healthIntents.cancel(scope(accountId));
  const key = scope(accountId);
  bumpVersion(cacheGeneration, key);
  optInCache.delete(key);
  optInInFlight.delete(key);
  pendingDeleteCache.delete(key);
  pendingDeleteInFlight.delete(key);
  statusInFlight.delete(key);
  for (const cacheKey of summaryInFlight.keys()) {
    if (cacheKey.startsWith(`${key}:`)) summaryInFlight.delete(cacheKey);
  }
  for (const cacheKey of stepsWindowInFlight.keys()) {
    if (cacheKey.startsWith(`${key}:`)) stepsWindowInFlight.delete(cacheKey);
  }
  for (const cacheKey of [...summaryCache.keys()]) {
    if (cacheKey.startsWith(`${key}:`)) summaryCache.delete(cacheKey);
  }
  for (const cacheKey of [...stepsWindowCache.keys()]) {
    if (cacheKey.startsWith(`${key}:`)) stepsWindowCache.delete(cacheKey);
  }
}
async function grantedPermissions(module: HealthConnect, force = false, maxAgeMs = 0): Promise<GrantedPermissions> {
  if (grantedCache && healthCacheFresh(grantedCache.at, force ? maxAgeMs : OPT_IN_CACHE_MS)) return grantedCache.value;
  if (grantedInFlight) return grantedInFlight;
  const job = module.getGrantedPermissions().then(value => {
    if (grantedInFlight !== job) return grantedCache?.value ?? [];
    grantedCache = { value, at: Date.now() };
    return value;
  });
  grantedInFlight = job;
  const clear = () => { if (grantedInFlight === job) grantedInFlight = null; };
  void job.then(clear, clear);
  return job;
}
function hasPermission(granted: readonly { accessType: string; recordType: string }[], accessType: string, recordType: string): boolean {
  return granted.some(item => item.accessType === accessType && item.recordType === recordType);
}
export function getHealthConnectStatus(accountId?: string): Promise<HealthConnectStatus> {
  return dedupeHealth(statusInFlight, scope(accountId), () => getHealthConnectStatusOnce(accountId));
}
async function getHealthConnectStatusOnce(accountId?: string): Promise<HealthConnectStatus> {
  const module = await load();
  if (!module) return { available: false, enabled: false, requiresDevelopmentBuild: Platform.OS === 'android', message: 'Health Connect is not available on this Android phone yet. Install or update Health Connect, then try again. Google Fit data can arrive through Health Connect.' };
  // Fresh permission read for status. A cached grant hid a
  // permission change made in Health Connect settings.
  const granted = await grantedPermissions(module, true).catch(() => null);
  const opted = await optedIn(accountId);
  // A failed bridge read is not a revocation. Reporting it as an empty
  // grant list makes the background checker unregister its own next wake.
  if (opted && granted === null) throw new Error('Health Connect permissions could not be checked. Please try again.');
  const permission = healthConnectPermissionState(granted ?? []);
  // Steps reading off is a partial setup, not a disconnect.
  // Weight, sleep, active calories and saving still sync when
  // those parts are allowed. Steps stay unknown, never zero.
  const enabled = opted && (permission.allowed?.length ?? 0) > 0;
  return { available: true, enabled, requiresDevelopmentBuild: false,
    partial: enabled && permission.partial,
    missing: opted ? permission.missing : [],
    allowed: permission.allowed,
    message: opted
      ? permission.message
      : 'Connect Health Connect to read steps, distance, exercise sessions, active calories, weight and recovery, and save logged meals and weight. Google Fit data can arrive through Health Connect.' };
}
export async function requestHealthConnectAccess(accountId?: string): Promise<HealthConnectStatus> {
  const intent = healthIntents.begin(scope(accountId));
  try {
    invalidateHealthConnectCaches(accountId);
    const module = await load();
    if (!intent.current()) return getHealthConnectStatus(accountId);
    if (!module) throw new Error((await getHealthConnectStatus(accountId)).message);
    const granted = await module.requestPermission([...READ_PERMISSIONS, ...WRITE_PERMISSIONS]);
    if (!intent.current()) return getHealthConnectStatus(accountId);
    if (!healthConnectPermissionState(granted).allowed?.length) {
      throw new Error('No Health Connect permission was allowed. You can allow steps, weight, sleep or saving in Health Connect and try again.');
    }
    await intent.commit(async current => {
      await AsyncStorage.setItem(settingsKey(accountId), 'true');
      if (!current()) return;
      invalidateHealthConnectCaches(accountId);
      optInCache.set(scope(accountId), { value: true, at: Date.now() });
      await import('./backgroundSteps').then(module => current() ? module.resumeBackgroundSteps(accountId) : undefined).catch(() => undefined);
    });
    return getHealthConnectStatus(accountId);
  } finally { intent.finish(); }
}
export interface HealthConnectBackgroundStatus {
  /** False on Health Connect versions without background reads (pre Android 15 era). Null when unknown. */
  featureAvailable: boolean | null;
  granted: boolean;
}

/** Background-read feature and permission status. Never prompts. */
export function getHealthConnectBackgroundStatus(options?: { fresh?: boolean }): Promise<HealthConnectBackgroundStatus> {
  if (options?.fresh) backgroundStatusInFlight = null;
  if (!backgroundStatusInFlight) {
    const job = getHealthConnectBackgroundStatusOnce();
    backgroundStatusInFlight = job;
    const clear = () => { if (backgroundStatusInFlight === job) backgroundStatusInFlight = null; };
    void job.then(clear, clear);
  }
  return backgroundStatusInFlight;
}
async function getHealthConnectBackgroundStatusOnce(): Promise<HealthConnectBackgroundStatus> {
  const module = await load();
  if (!module) return { featureAvailable: null, granted: false };
  const [feature, granted] = await Promise.all([
    module.getFeatureStatus(module.HealthConnectFeature.READ_HEALTH_DATA_IN_BACKGROUND).catch(() => null),
    grantedPermissions(module, true).catch(() => []),
  ]);
  return {
    featureAvailable: feature === null ? null : feature === module.FeatureStatus.AVAILABLE,
    granted: hasPermission(granted, 'read', 'BackgroundAccessPermission'),
  };
}

export async function requestHealthConnectBackgroundAccess(): Promise<boolean> {
  const module = await load();
  if (!module) return false;
  const status = await getHealthConnectBackgroundStatus({ fresh: true });
  if (status.granted) return true;
  if (status.featureAvailable === false) return false;
  const result = await module.requestPermission([{ accessType: 'read', recordType: 'BackgroundAccessPermission' }]).catch(() => []);
  invalidateHealthConnectCaches();
  return hasPermission(result, 'read', 'BackgroundAccessPermission');
}
export async function setHealthConnectEnabled(enabled: boolean, accountId?: string): Promise<HealthConnectStatus> {
  if (enabled) return requestHealthConnectAccess(accountId);
  const intent = healthIntents.begin(scope(accountId));
  try {
    invalidateHealthConnectCaches(accountId);
    await intent.commit(async current => {
      await AsyncStorage.setItem(settingsKey(accountId), 'false');
      if (!current()) return;
      invalidateHealthConnectCaches(accountId);
      optInCache.set(scope(accountId), { value: false, at: Date.now() });
      await import('./backgroundSteps').then(module => current() ? module.pauseBackgroundSteps(accountId) : undefined).catch(() => undefined);
    });
    return getHealthConnectStatus(accountId);
  } finally { intent.finish(); }
}
export async function openHealthConnectSettings(): Promise<void> {
  invalidateHealthConnectCaches();
  const module = await load();
  if (!module) throw new Error('Health Connect is not available on this Android phone yet.');
  module.openHealthConnectSettings();
}
async function connected(accountId?: string): Promise<HealthConnect | null> {
  if (!await optedIn(accountId)) return null;
  const module = await load();
  if (!module) throw new Error('Health Connect is not available on this Android phone yet.');
  // No single permission gates the whole connection. Each read
  // and write below checks its own part, so steps off still
  // leaves the allowed parts working.
  return module;
}
function range(date: string): { start: Date; end: Date } {
  const start = parseLocalDate(date); start.setHours(0, 0, 0, 0);
  const end = new Date(start); end.setDate(end.getDate() + 1);
  return { start, end };
}
const between = (start: Date, end: Date) => ({ operator: 'between' as const, startTime: start.toISOString(), endTime: end.toISOString() });
function nonnegative(value: number | undefined): number | null { return value !== undefined && Number.isFinite(value) && value >= 0 ? value : null; }
/**
 * Health Connect aggregates return zero when no record exists.
 * A positive value proves a real record, so it stays known even
 * when the origin list is missing. Only zero is ambiguous: a true
 * recorded zero keeps its origin and stays zero, while zero with
 * no origin stays unknown.
 */
export function knownAggregateValue(
  value: number | undefined,
  dataOrigins: readonly string[] | undefined,
): number | null {
  const known = nonnegative(value);
  if (known === null) return null;
  if (known > 0) return known;
  return dataOrigins?.length ? 0 : null;
}
/** Positive totals and sourced zeros already prove a reading. Touch the
 * raw-record bridge only for an otherwise ambiguous zero; a missing or
 * failed aggregate cannot be reconstructed from a single record. */
async function readStepTotal(module: HealthConnect, start: Date, end: Date, onFailure?: () => void): Promise<number | null> {
  const timeRangeFilter = between(start, end);
  const steps = await module.aggregateRecord({ recordType: 'Steps', timeRangeFilter }).catch(() => { onFailure?.(); return null; });
  const known = knownAggregateValue(steps?.COUNT_TOTAL, steps?.dataOrigins);
  if (known !== null || steps?.COUNT_TOTAL !== 0) return known;
  const records = await module.readRecords('Steps', { timeRangeFilter, ascendingOrder: false, pageSize: 1 }).catch(() => { onFailure?.(); return null; });
  return records?.records.length ? 0 : null;
}
export function readHealthConnectSummary(date: string, accountId?: string, options?: { fresh?: boolean; stepsOnly?: boolean }): Promise<HealthConnectSummary> {
  // A date before and after a device timezone change can cover different
  // native samples. Capture the actual window for both the key and the read.
  let day: ReturnType<typeof range>;
  try { day = range(date); } catch (error) { return Promise.reject(error); }
  const ownerScope = scope(accountId);
  const key = `${ownerScope}:${date}:${day.start.getTime()}:${day.end.getTime()}`;
  // A step-milestone wake does not need weight, sleep or active energy.
  // Reuse a foreground summary if available. Otherwise use the scoped
  // steps cache without publishing a partial result as a complete day.
  const stepKey = `${ownerScope}:${day.start.getTime()}:${day.end.getTime()}`;
  if (options?.stepsOnly) {
    // A newer narrow refresh takes precedence over an older full summary.
    const refreshingSteps = stepsWindowInFlight.get(stepKey);
    if (!options.fresh && refreshingSteps) return refreshingSteps.then(steps => ({ date, steps, activeCalories: null, weightKg: null, sleepMinutes: null }));
    const pending = summaryInFlight.get(key);
    if (!options.fresh && pending) return pending;
    const known = summaryCache.get(key);
    if (!options.fresh && known && healthCacheFresh(known.at, SUMMARY_CACHE_MS)) return Promise.resolve(known.value);
    const { start, end } = day;
    return readHealthConnectStepsWindow(start, end, accountId, options).then(steps => ({ date, steps, activeCalories: null, weightKg: null, sleepMinutes: null }));
  }
  if (options?.fresh) {
    // Removing the old promise revokes its ability to publish, even if
    // it finishes after this replacement has already cleared itself.
    summaryCache.delete(key);
    summaryInFlight.delete(key);
  }
  const cached = summaryCache.get(key);
  if (cached && healthCacheFresh(cached.at, SUMMARY_CACHE_MS)) return Promise.resolve(cached.value);
  return dedupeHealth(summaryInFlight, key, async current => {
    const windowAtStart = stepsWindowCache.get(stepKey);
    const read: { complete: boolean; stepsAt?: number } = { complete: true };
    const measured = await readHealthConnectSummaryOnce(date, day, accountId, !options?.fresh, read);
    if (!current()) throw new Error('Health summary read superseded');
    const refreshed = stepsWindowCache.get(stepKey);
    const value = refreshed && refreshed !== windowAtStart && healthCacheFresh(refreshed.at, SUMMARY_CACHE_MS)
      ? { ...measured, steps: refreshed.value } : measured;
    if (!read.complete) return value; // A transient bridge error is not a cached missing reading.
    const at = read.stepsAt ?? Date.now();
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
async function readHealthConnectSummaryOnce(date: string, day: ReturnType<typeof range>, accountId: string | undefined, reuseSteps: boolean, read: { complete: boolean; stepsAt?: number }): Promise<HealthConnectSummary> {
  const onFailure = () => { read.complete = false; };
  const module = await connected(accountId);
  if (!module) return { date, steps: null, activeCalories: null, weightKg: null, sleepMinutes: null };
  const { start, end } = day;
  // Wide query with no clipping. Sleep is attributed by wake
  // time in the shared helper so a full day sleep after a night
  // shift and a full early evening sleep both count whole.
  const sleepStart = new Date(start.getTime() - 2 * 24 * 60 * 60 * 1000);
  const sleepEnd = sleepContinuationEnd(end);
  const granted = await grantedPermissions(module, true, 10000).catch(() => { onFailure(); return []; });
  const can = (recordType: string) => hasPermission(granted, 'read', recordType);
  const emptyRecords = { records: [] as never[] };
  const stepKey = `${scope(accountId)}:${start.getTime()}:${end.getTime()}`;
  const knownSteps = reuseSteps && can('Steps') ? stepsWindowCache.get(stepKey) : undefined;
  const recentSteps = knownSteps && healthCacheFresh(knownSteps.at, SUMMARY_CACHE_MS) ? knownSteps : undefined;
  read.stepsAt = recentSteps?.at; // Composing the fuller result must not renew the steps TTL.
  const [steps, energy, weights, sleep] = await Promise.all([
    !can('Steps') ? Promise.resolve(null)
      : recentSteps ? Promise.resolve(recentSteps.value)
      : readStepTotal(module, start, end, onFailure),
    can('ActiveCaloriesBurned') ? module.aggregateRecord({ recordType: 'ActiveCaloriesBurned', timeRangeFilter: between(start, end) }).catch(() => { onFailure(); return null; }) : Promise.resolve(null),
    can('Weight') ? module.readRecords('Weight', { timeRangeFilter: between(start, end), ascendingOrder: false, pageSize: 1 }).catch(() => { onFailure(); return emptyRecords; }) : Promise.resolve(emptyRecords),
    // A short native page may carry a continuation. Never present a
    // partial set as the complete sleep for a day; other metrics survive
    // a failure or a bounded-out sleep stream independently.
    can('SleepSession')
      ? readAllRecords(module, 'SleepSession', sleepStart, sleepEnd, 1000)
        .then(page => {
          if (page.truncated) { onFailure(); return emptyRecords; }
          return page;
        }).catch(() => { onFailure(); return emptyRecords; })
      : Promise.resolve(emptyRecords),
  ]);
  const asleepStages = new Set([2, 4, 5, 6]);
  const raw = (from: string, to: string) => ({
    start: Date.parse(from),
    end: Date.parse(to),
  });
  // Per record rule. A staged record contributes its asleep
  // stages. An unstaged record such as a nap from another app
  // contributes its whole interval on the day that nap ends.
  // One staged night must not erase that nap.
  const stagedIntervals = sleep.records.flatMap(record => (record.stages ?? [])
    .filter(stage => asleepStages.has(stage.stage))
    .map(stage => raw(stage.startTime, stage.endTime)));
  const unstagedIntervals = sleep.records
    .filter(record => !(record.stages?.length))
    .map(record => raw(record.startTime, record.endTime));
  return {
    date,
    steps,
    activeCalories: knownAggregateValue(energy?.ACTIVE_CALORIES_TOTAL?.inKilocalories, energy?.dataOrigins),
    weightKg: nonnegative(weights.records[0]?.weight.inKilograms),
    sleepMinutes: sleepMinutesForWakeDate(stagedIntervals, unstagedIntervals, start.getTime(), end.getTime()),
  };
}
export function readHealthConnectStepsWindow(
  start: Date,
  end: Date,
  accountId?: string,
  options?: { fresh?: boolean },
): Promise<number | null> {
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
    const granted = await grantedPermissions(module, true, 10000).catch(() => []);
    if (!hasPermission(granted, 'read', 'Steps')) return null;
    let complete = true;
    const value = await readStepTotal(module, start, end, () => { complete = false; });
    if (!current()) return null;
    if (!complete) return value;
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
export async function readHealthConnectWeights(days = 90, accountId?: string): Promise<WeightLog[]> {
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('Choose between 1 and 365 days of Health Connect weights.');
  const module = await connected(accountId); if (!module) return [];
  const granted = await grantedPermissions(module, true, 10000).catch(() => []);
  if (!hasPermission(granted, 'read', 'Weight')) return [];
  const today = localDate();
  const end = range(today).end; const start = range(shiftDate(today, 1 - days)).start;
  // Health Connect can return a continuation even for a short page.
  // Use the bounded paginator so older dates are not silently skipped
  // when many samples were recorded by a connected scale or phone.
  const result = await readAllRecords(module, 'Weight', start, end, 10000);
  const dates = new Map<string, WeightLog>();
  // The shared paginator returns ascending time; walk backwards to
  // keep the newest external sample for each date.
  for (let index = result.records.length - 1; index >= 0; index--) {
    const record = result.records[index]!;
    if (record.metadata?.dataOrigin === 'app.reshape.nutrition' || record.metadata?.clientRecordId?.startsWith('reshape:')) continue;
    const weight = record.weight.inKilograms;
    if (!Number.isFinite(weight) || weight < 30 || weight > 400) continue;
    const date = localDate(new Date(record.time));
    if (date > today || dates.has(date)) continue;
    dates.set(date, { id: `health-${sha256(record.metadata?.id || `${record.time}:${weight}`).slice(0, 32)}`, date, weight: Math.round(weight * 1000) / 1000, note: `Imported from Health Connect (${record.metadata?.id || record.time})` });
  }
  return [...dates.values()].sort((a, b) => a.date.localeCompare(b.date));
}
type RecordTypeName = import('react-native-health-connect').RecordType;
type RecordsOf<T extends RecordTypeName> = import('react-native-health-connect').ReadRecordsResult<T>['records'];

/** Page through readRecords up to a hard cap so a month of minute-level
 *  records cannot hang the sheet. Newest records win the cap, exactly
 *  like the iOS sample limit, so a capped range loses its oldest walks
 *  and never the walk the user just finished. Truncation is reported,
 *  never hidden. Records come back in time order for session building. */
async function readAllRecords<T extends RecordTypeName>(
  module: HealthConnect, recordType: T, start: Date, end: Date, cap: number,
): Promise<{ records: RecordsOf<T>; truncated: boolean }> {
  const records: RecordsOf<T> = [];
  let pageToken: string | undefined;
  const seenTokens = new Set<string>();
  let pages = 0;
  do {
    const page = await module.readRecords(recordType, {
      timeRangeFilter: between(start, end), ascendingOrder: false, pageSize: 1000, pageToken,
    });
    records.push(...page.records);
    pageToken = page.pageToken;
    pages += 1;
    if (pageToken && (seenTokens.has(pageToken) || pages >= 64)) break;
    if (pageToken) seenTokens.add(pageToken);
  } while (pageToken && records.length < cap);
  const truncated = Boolean(pageToken) || records.length > cap;
  return { records: records.slice(0, cap).reverse(), truncated };
}

const ORIGIN_LABELS: Record<string, string> = {
  'com.google.android.apps.fitness': 'Google Fit',
  'com.sec.android.app.shealth': 'Samsung Health',
  'com.fitbit.FitbitMobile': 'Fitbit',
  'com.garmin.android.apps.connectmobile': 'Garmin Connect',
  'com.xiaomi.wearable': 'Mi Fitness',
  'com.huami.watch.hmwatchmanager': 'Zepp',
};
export function friendlyOriginLabel(origin?: string | null): string | null {
  if (!origin) return null;
  if (ORIGIN_LABELS[origin]) return ORIGIN_LABELS[origin];
  const lower = origin.toLowerCase();
  // Health Connect on-device steps used "android" before June 2026 and
  // now use an app-scoped synthetic package name. Attribute both safely
  // without exposing a device/app identifier or assuming they are Fit.
  if (lower === 'android' || lower.startsWith('com.android.healthconnect.phone.')) return 'Your phone';
  if (lower.includes('shealth') || lower.includes('samsung') || lower.includes('com.sec.')) return 'Samsung Health';
  if (lower.includes('fitness') || lower.includes('google')) return 'Google Fit';
  if (lower.includes('fitbit')) return 'Fitbit';
  if (lower.includes('garmin')) return 'Garmin Connect';
  if (lower.includes('xiaomi') || lower.includes('miui')) return 'Mi Fitness';
  if (lower.includes('huami') || lower.includes('zepp')) return 'Zepp';
  // Never show a raw package name or hash to the user.
  if (/^[a-z0-9_]+(\.[a-z0-9_]+)+/i.test(origin) || /^[a-f0-9]{16,}$/i.test(origin)) return 'Connected app';
  return origin;
}
const originLabel = friendlyOriginLabel;

const EXERCISE_LABELS = (module: HealthConnect): Map<number, string> => new Map([
  [module.ExerciseType.WALKING, 'Walking'],
  [module.ExerciseType.RUNNING, 'Running'],
  [module.ExerciseType.RUNNING_TREADMILL, 'Running (treadmill)'],
  [module.ExerciseType.HIKING, 'Hiking'],
]);

/**
 * Native steps detail from Health Connect. Buckets come from
 * aggregateGroupByDuration (hourly, today) / aggregateGroupByPeriod (daily,
 * week and month), which reconcile overlapping sources. Sessions are real
 * ExerciseSession records (walking/running/hiking) plus derived sessions
 * grouped from contiguous Steps records. Distance and active calories are
 * only read when their permissions are granted; anything missing stays
 * null and is explained in notes instead of being estimated.
 * Returns null when Health Connect is not connected for this account.
 */
export async function readHealthConnectStepsDetail(range: StepsRange, accountId?: string): Promise<StepsDetail | null> {
  const module = await connected(accountId);
  if (!module) return null;
  const window = stepsRangeWindow(range);
  const skeleton = bucketSkeleton(window);
  // A failed bridge lookup is not a revocation. Use the sheet's error
  // state instead of telling a connected user to reconfigure Health.
  const granted = await grantedPermissions(module, true, 10000).catch(() => {
    throw new Error('Health Connect permissions could not be checked. Please try again.');
  });
  const canSteps = hasPermission(granted, 'read', 'Steps');
  const canDistance = hasPermission(granted, 'read', 'Distance');
  const canExercise = hasPermission(granted, 'read', 'ExerciseSession');
  const canEnergy = hasPermission(granted, 'read', 'ActiveCaloriesBurned');
  const notes: string[] = [];
  if (!canSteps) notes.push('Steps reading is off in Health Connect, so steps are unknown here. Allowed parts still sync. Open Manage permissions in Profile to allow steps.');
  if (!canDistance || !canExercise) {
    notes.push('Distance and walking sessions need the newer Health Connect permissions. Disconnect and connect Health Connect again in Profile to allow them.');
  }
  if (!canEnergy) notes.push('Active calories are not shared with the app, so burn is unavailable here.');

  const grouped = async <T extends 'Steps' | 'Distance' | 'ActiveCaloriesBurned'>(recordType: T) => {
    try {
      return window.bucketUnit === 'hour'
        ? await module.aggregateGroupByDuration({ recordType, timeRangeFilter: between(window.start, window.end), timeRangeSlicer: { duration: 'HOURS', length: 1 } })
        : await module.aggregateGroupByPeriod({ recordType, timeRangeFilter: between(window.start, window.end), timeRangeSlicer: { period: 'DAYS', length: 1 } });
    } catch { return null; }
  };

  const [stepGroupsResult, distanceGroups, energyGroups, stepRecords, distanceRecords, energyRecords, exerciseRecords, windowSteps] = await Promise.all([
    canSteps ? grouped('Steps') : Promise.resolve([]),
    canDistance ? grouped('Distance') : Promise.resolve(null),
    canEnergy ? grouped('ActiveCaloriesBurned') : Promise.resolve(null),
    canSteps ? readAllRecords(module, 'Steps', window.start, window.end, 10000).catch(() => null) : Promise.resolve(null),
    canDistance ? readAllRecords(module, 'Distance', window.start, window.end, 10000).catch(() => null) : Promise.resolve(null),
    canEnergy ? readAllRecords(module, 'ActiveCaloriesBurned', window.start, window.end, 10000).catch(() => null) : Promise.resolve(null),
    canExercise ? readAllRecords(module, 'ExerciseSession', window.start, window.end, 500).catch(() => null) : Promise.resolve(null),
    // Match the exact whole-window aggregate used by the daily Home card.
    // Summed chart buckets can differ from the provider's unified total.
    canSteps ? module.aggregateRecord({ recordType: 'Steps', timeRangeFilter: between(window.start, window.end) }).catch(() => null) : Promise.resolve(null),
  ]);
  const stepGroups = stepGroupsResult ?? [];
  if (stepRecords?.truncated) notes.push('Step records were capped for this range, so derived sessions may miss the oldest walks. Totals still come from Health Connect aggregates.');
  if (distanceRecords?.truncated || energyRecords?.truncated || exerciseRecords?.truncated) {
    notes.push('Some session records were capped for this range, so the oldest sessions may be missing here. Totals still come from Health Connect aggregates.');
  }

  const sources = new Set<string>();
  for (const origin of windowSteps?.dataOrigins ?? []) { const label = originLabel(origin); if (label) sources.add(label); }
  for (const group of [...stepGroups, ...(distanceGroups ?? []), ...(energyGroups ?? [])]) {
    for (const origin of group.result.dataOrigins ?? []) { const label = originLabel(origin); if (label) sources.add(label); }
  }

  const stepInputs: StepRecordInput[] = (stepRecords?.records ?? []).map(record => ({
    start: Date.parse(record.startTime), end: Date.parse(record.endTime), count: record.count,
    source: originLabel(record.metadata?.dataOrigin),
    origin: record.metadata?.dataOrigin ?? null,
  }));
  // A whole-window zero without origins is ambiguous. As on Home,
  // a real in-window record corroborates the native result; its count
  // is not added to the result.
  const startMs = window.start.getTime();
  const endMs = window.end.getTime();
  const haveRawSteps = stepInputs.some(row => Number.isFinite(row.count) && row.count >= 0
    && row.end > row.start && row.start < endMs && row.end > startMs);
  let stepBuckets = mergeBucketValues(skeleton, stepGroups.map(g => ({
    start: Date.parse(g.startTime), end: Date.parse(g.endTime),
    value: knownAggregateValue(g.result.COUNT_TOTAL, g.result.dataOrigins),
  })));
  const distanceBuckets = mergeBucketValues(skeleton, (distanceGroups ?? []).map(g => ({ start: Date.parse(g.startTime), end: Date.parse(g.endTime), value: knownAggregateValue(g.result.DISTANCE?.inMeters, g.result.dataOrigins) })));
  const energyBuckets = mergeBucketValues(skeleton, (energyGroups ?? []).map(g => ({ start: Date.parse(g.startTime), end: Date.parse(g.endTime), value: knownAggregateValue(g.result.ACTIVE_CALORIES_TOTAL?.inKilocalories, g.result.dataOrigins) })));
  const buckets = skeleton.map((bucket, index) => ({
    start: bucket.start.toISOString(), end: bucket.end.toISOString(),
    steps: stepBuckets[index] ?? null,
    distanceMeters: distanceBuckets[index] ?? null,
    activeCalories: energyBuckets[index] ?? null,
  }));

  const aggregateStepTotal = sumNullable(stepBuckets);
  // Prefer the native full-window aggregate for the headline. Raw
  // samples belong to the derived walking sessions below: reconstructing
  // a zero/empty total from raw records could restore steps the provider
  // excluded under the user's Activity data-source priorities.
  const windowTotal = knownAggregateValue(windowSteps?.COUNT_TOTAL, windowSteps?.dataOrigins)
    ?? (windowSteps?.COUNT_TOTAL === 0 && haveRawSteps ? 0 : null);
  if (stepGroupsResult === null && windowTotal === null) {
    throw new Error('Health Connect could not load step history. Try Sync Health Connect in Profile.');
  }
  const totalSteps = canSteps ? windowTotal ?? aggregateStepTotal : null;
  if (!canSteps) {
    stepBuckets = skeleton.map(() => null);
  } else if (stepRecords && stepRecords.records.length === 0) {
    // A successful aggregate is authoritative even when the raw read is empty.
    notes.push(totalSteps === null ? 'Health Connect returned no step records for this range so steps are unknown.' : 'Health Connect returned aggregate steps but no raw step records; derived walking sessions are unavailable.');
  }
  if (canSteps && windowTotal !== null && aggregateStepTotal !== windowTotal) {
    notes.push('The step total comes from the full Health Connect range. The chart uses its separate hourly or daily aggregates, which may differ.');
  } else if (canSteps && windowTotal === null && aggregateStepTotal !== null) {
    notes.push('The full Health Connect step total was unavailable. The shown total uses its native chart buckets.');
  }
  if (canSteps && (windowSteps?.dataOrigins ?? []).some(origin => originLabel(origin) === 'Your phone')) {
    notes.push('Health Connect includes on-device steps and any other contributing sources according to your Activity data-source priorities. A separate fitness app can show a different total.');
  }
  buckets.forEach((bucket, i) => { bucket.steps = stepBuckets[i] ?? null; });
  const distanceInputs: IntervalValueInput[] = (distanceRecords?.records ?? []).map(record => ({
    start: Date.parse(record.startTime), end: Date.parse(record.endTime), value: record.distance.inMeters,
    source: originLabel(record.metadata?.dataOrigin),
    origin: record.metadata?.dataOrigin ?? null,
  }));
  const energyInputs: IntervalValueInput[] = (energyRecords?.records ?? []).map(record => ({
    start: Date.parse(record.startTime), end: Date.parse(record.endTime), value: record.energy.inKilocalories,
    source: originLabel(record.metadata?.dataOrigin),
    origin: record.metadata?.dataOrigin ?? null,
  }));
  for (const input of [...stepInputs, ...distanceInputs]) if (input.source) sources.add(input.source);

  const labels = EXERCISE_LABELS(module);
  const rawExerciseRecords = (exerciseRecords?.records ?? []).filter(r => labels.has(r.exerciseType)).slice(-30);
  const exerciseSessions: WalkingSession[] = [];
  for (let i = 0; i < rawExerciseRecords.length; i += 5) {
    const batch = rawExerciseRecords.slice(i, i + 5);
    const batchSessions = await Promise.all(batch.map(async (record): Promise<WalkingSession | null> => {
      const start = Date.parse(record.startTime); const end = Date.parse(record.endTime);
      if (!(end > start)) return null;
      const durationMinutes = (end - start) / 60000;
      // Aggregate over the session window so overlapping sources reconcile;
      // fall back to the real overlapping records only if aggregate fails.
      const [stepsAgg, distanceAgg, energyAgg] = await Promise.all([
        canSteps ? module.aggregateRecord({ recordType: 'Steps', timeRangeFilter: between(new Date(start), new Date(end)) }).catch(() => null) : Promise.resolve(null),
        canDistance ? module.aggregateRecord({ recordType: 'Distance', timeRangeFilter: between(new Date(start), new Date(end)) }).catch(() => null) : Promise.resolve(null),
        canEnergy ? module.aggregateRecord({ recordType: 'ActiveCaloriesBurned', timeRangeFilter: between(new Date(start), new Date(end)) }).catch(() => null) : Promise.resolve(null),
      ]);
      const distanceMeters = knownAggregateValue(distanceAgg?.DISTANCE?.inMeters, distanceAgg?.dataOrigins)
        ?? intervalValueForWindow(distanceInputs, start, end, record.metadata?.dataOrigin ?? null);
      return {
        id: `exercise-${record.metadata?.id ?? `${start}-${end}`}`,
        kind: 'exercise',
        label: record.title?.trim() || labels.get(record.exerciseType) || 'Exercise',
        start: new Date(start).toISOString(), end: new Date(end).toISOString(),
        durationMinutes,
        steps: knownAggregateValue(stepsAgg?.COUNT_TOTAL, stepsAgg?.dataOrigins),
        distanceMeters,
        activeCalories: knownAggregateValue(energyAgg?.ACTIVE_CALORIES_TOTAL?.inKilocalories, energyAgg?.dataOrigins)
          ?? intervalValueForWindow(energyInputs, start, end, record.metadata?.dataOrigin ?? null),
        paceMinPerKm: paceMinPerKm(durationMinutes, distanceMeters),
        source: originLabel(record.metadata?.dataOrigin),
      };
    }));
    for (const session of batchSessions) if (session !== null) exerciseSessions.push(session);
  }

  const derived = deriveWalkingSessions(stepInputs, {
    distanceRecords: distanceInputs, energyRecords: energyInputs,
    excludeWindows: exerciseSessions.map(s => ({ start: Date.parse(s.start), end: Date.parse(s.end) })),
  });
  const sessions = [...exerciseSessions, ...derived]
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start)).slice(0, 40);
  if (!sessions.length) {
    notes.push('No walking session was recorded in this range. Sessions appear from real exercise records, or are derived from contiguous step records of 3+ minutes.');
  }
  if (canDistance && sumNullable(distanceBuckets) === null) {
    notes.push('Health Connect returned no distance for this range, so distance and pace are unavailable.');
  }

  return {
    range, start: window.start.toISOString(), end: window.end.toISOString(), buckets, sessions,
    totalSteps,
    totalDistanceMeters: sumNullable(distanceBuckets),
    totalActiveCalories: sumNullable(energyBuckets),
    sources: [...sources].sort(),
    syncedAt: new Date().toISOString(),
    notes,
  };
}

async function ensureWrite(module: HealthConnect, recordType: 'Nutrition' | 'Weight'): Promise<void> {
  // Fresh check on every write batch. A cached grant missed a
  // permission removed in Health Connect and failed later with a
  // unclear native error instead of this plain message.
  const granted = await grantedPermissions(module, true, 10000);
  if (!hasPermission(granted, 'write', recordType)) throw new Error(`Allow Oakawol Calorie Tracker to write ${recordType === 'Nutrition' ? 'nutrition' : 'weight'} in Health Connect to finish syncing.`);
}
// Pending deletes load once per account and stay in memory. A ninety
// day sync used to reread this list for every meal it exported.
const pendingDeleteCache = new Map<string, string[]>();
const pendingDeleteInFlight = new Map<string, Promise<string[]>>();
function parsePendingDeletes(raw: string | null): string[] {
  if (!raw) return [];
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string' && item.length > 0 && item.length <= 500)) throw new Error('Pending Health Connect deletions could not be read. Please try syncing again.');
  return [...new Set(value as string[])];
}
export function seedHealthConnectPendingDeletes(accountId: string | undefined, raw: string | null): void {
  const key = scope(accountId);
  if (pendingDeleteCache.has(key)) return;
  try { pendingDeleteCache.set(key, parsePendingDeletes(raw)); } catch { /* Damaged outbox still errors on read. */ }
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
    if (!current() || (cacheGeneration.get(key) ?? 0) !== readGen) throw new Error('Pending Health Connect deletions read superseded.');
    pendingDeleteCache.set(key, value);
    return value;
  });
  return [...loaded];
}
async function storePendingDeletes(accountId: string | undefined, next: string[], expectedGen?: number): Promise<void> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return;
  await AsyncStorage.setItem(pendingDeleteKey(accountId), JSON.stringify(next));
  if ((cacheGeneration.get(key) ?? 0) !== gen) return;
  pendingDeleteCache.set(key, [...next]);
}
async function deleteMeal(module: HealthConnect, id: string, accountId?: string, expectedGen?: number): Promise<boolean> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
  await ensureWrite(module, 'Nutrition');
  if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
  await module.deleteRecordsByUuids('Nutrition', [], [clientId('meal', id, accountId)]);
  return (cacheGeneration.get(key) ?? 0) === gen;
}
async function deleteWeightRecord(module: HealthConnect, date: string, accountId?: string, expectedGen?: number): Promise<boolean> {
  const key = scope(accountId);
  const gen = expectedGen ?? (cacheGeneration.get(key) ?? 0);
  if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
  await ensureWrite(module, 'Weight');
  if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
  await module.deleteRecordsByUuids('Weight', [], [clientId('weight', date, accountId)]);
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
  await storePendingDeletes(accountId, pending.filter(item => item !== id), gen);
}
export function writeMealToHealthConnect(log: FoodLog, accountId?: string): Promise<boolean> {
  const key = scope(accountId);
  const gen = cacheGeneration.get(key) ?? 0;
  return ordered(async () => {
    if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
    const module = await connected(accountId);
    if (!module || (cacheGeneration.get(key) ?? 0) !== gen) return false;
    if (!log.id || !Object.values(log.macros).every(value => Number.isFinite(value) && value >= 0)) throw new Error('This meal has invalid nutrition values.');
    const pending = await readPendingDeletes(accountId, gen);
    if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
    if (pending.includes(log.id)) {
      if (!await deleteMeal(module, log.id, accountId, gen)) return false;
      if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
      await clearPendingDelete(log.id, accountId, gen);
      return (cacheGeneration.get(key) ?? 0) === gen;
    }
    await ensureWrite(module, 'Nutrition');
    if ((cacheGeneration.get(key) ?? 0) !== gen) return false;
    const start = healthExportTimestamp(log); const end = new Date(start.getTime() + 60000);
    await module.insertRecords([{
      recordType: 'Nutrition', startTime: start.toISOString(), endTime: end.toISOString(), name: log.name,
      mealType: healthConnectMealType(log.meal),
      energy: { value: log.macros.calories, unit: 'kilocalories' },
      protein: { value: log.macros.protein, unit: 'grams' },
      totalCarbohydrate: { value: log.macros.carbs, unit: 'grams' },
      totalFat: { value: log.macros.fat, unit: 'grams' },
      ...healthConnectMealExtras(log),
      metadata: { clientRecordId: clientId('meal', log.id, accountId), clientRecordVersion: Date.now(), recordingMethod: 3 },
    }]);
    return (cacheGeneration.get(key) ?? 0) === gen;
  });
}
export function removeMealFromHealthConnect(id: string, accountId?: string): Promise<void> {
  const key = scope(accountId);
  const gen = cacheGeneration.get(key) ?? 0;
  return ordered(async () => {
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    if (!id || id.length > 500) throw new Error('This meal has an invalid sync identifier.');
    const pending = await readPendingDeletes(accountId, gen);
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    if (!pending.includes(id)) {
      await storePendingDeletes(accountId, [...pending, id], gen);
      if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    }
    // Persist before the opt in check: deleting while disconnected
    // must still remove the old record when health connects again.
    if (!await optedIn(accountId)) return;
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    const module = await connected(accountId); if (!module) return;
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    if (!await deleteMeal(module, id, accountId, gen)) return;
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    await clearPendingDelete(id, accountId, gen);
  });
}
export function flushHealthConnectDeletes(accountId?: string): Promise<void> {
  const key = scope(accountId);
  const gen = cacheGeneration.get(key) ?? 0;
  return ordered(async () => {
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    const module = await connected(accountId);
    if (!module || (cacheGeneration.get(key) ?? 0) !== gen) return;
    const granted = await grantedPermissions(module, true, 10000).catch(() => []);
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    const pending = await readPendingDeletes(accountId, gen);
    if ((cacheGeneration.get(key) ?? 0) !== gen) return;
    for (const id of pending) {
      if ((cacheGeneration.get(key) ?? 0) !== gen) return;
      // A missing write part keeps its pending delete for later.
      // It must not block deletes for the allowed part.
      const recordType = id.startsWith('weight:') ? 'Weight' : 'Nutrition';
      if (!hasPermission(granted, 'write', recordType)) continue;
      const deleted = id.startsWith('weight:')
        ? await deleteWeightRecord(module, id.slice(7), accountId, gen)
        : await deleteMeal(module, id, accountId, gen);
      if (!deleted || (cacheGeneration.get(key) ?? 0) !== gen) return;
      await clearPendingDelete(id, accountId, gen);
    }
  });
}
export function removeWeightFromHealthConnect(date: string, accountId?: string): Promise<void> {
  const scopeKey = scope(accountId);
  const gen = cacheGeneration.get(scopeKey) ?? 0;
  return ordered(async () => {
    if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return;
    const pendingId = `weight:${date}`;
    const pending = await readPendingDeletes(accountId, gen);
    if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return;
    if (!pending.includes(pendingId)) {
      await storePendingDeletes(accountId, [...pending, pendingId], gen);
      if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return;
    }
    if (!await optedIn(accountId)) return;
    if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return;
    const module = await connected(accountId); if (!module) return;
    if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return;
    if (!await deleteWeightRecord(module, date, accountId, gen)) return;
    if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return;
    await clearPendingDelete(pendingId, accountId, gen);
  });
}
export function writeWeightToHealthConnect(log: WeightLog, accountId?: string): Promise<boolean> {
  const scopeKey = scope(accountId);
  const gen = cacheGeneration.get(scopeKey) ?? 0;
  return ordered(async () => {
    if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return false;
    if (isImportedHealthWeight(log.note)) return true;
    const module = await connected(accountId);
    if (!module || (cacheGeneration.get(scopeKey) ?? 0) !== gen) return false;
    if (!Number.isFinite(log.weight) || log.weight < 30 || log.weight > 400) throw new Error('This weight is outside the supported range.');
    await ensureWrite(module, 'Weight');
    if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return false;
    // The same calendar date is intentionally reused when the user
    // logs a new weigh-in after deleting the old one offline. Retire
    // the outstanding native deletion before saving the replacement;
    // otherwise the next automatic sync deletes the replacement and
    // its unchanged export fingerprint prevents it being restored.
    const pendingId = `weight:${log.date}`;
    const pending = await readPendingDeletes(accountId, gen);
    if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return false;
    if (pending.includes(pendingId)) {
      if (!await deleteWeightRecord(module, log.date, accountId, gen)) return false;
      if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return false;
      await clearPendingDelete(pendingId, accountId, gen);
      if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return false;
    }
    await module.insertRecords([{
      recordType: 'Weight', time: parseLocalDate(log.date).toISOString(),
      weight: { value: log.weight, unit: 'kilograms' },
      metadata: { clientRecordId: clientId('weight', log.date, accountId), clientRecordVersion: Date.now(), recordingMethod: 3 },
    }]);
    if ((cacheGeneration.get(scopeKey) ?? 0) !== gen) return false;
    invalidateWrittenWeight(scopeKey, log.date);
    return true;
  });
}
