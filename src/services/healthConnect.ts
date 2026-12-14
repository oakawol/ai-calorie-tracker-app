import AsyncStorage from '@react-native-async-storage/async-storage';
import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';
import { localDate, parseLocalDate, shiftDate } from '../../shared/dates';
import { sha256 } from '../../shared/sha256';
import type { FoodLog, WeightLog } from '../../shared/types';

type HealthConnect = typeof import('react-native-health-connect');
export interface HealthConnectStatus { available: boolean; enabled: boolean; requiresDevelopmentBuild: boolean; message: string }
export interface HealthConnectSummary { date: string; steps: number | null; activeCalories: number | null; weightKg: number | null; sleepMinutes: number | null }
const READ_PERMISSIONS = [
  { accessType: 'read', recordType: 'Steps' },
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
let nativeModule: Promise<HealthConnect | null> | undefined;
let writeQueue: Promise<unknown> = Promise.resolve();
function ordered<T>(action: () => Promise<T>): Promise<T> {
  const next = writeQueue.catch(() => undefined).then(action); writeQueue = next; return next;
}
async function load(): Promise<HealthConnect | null> {
  if (Platform.OS !== 'android' || isRunningInExpoGo()) return null;
  nativeModule ??= import('react-native-health-connect').then(async module => {
    const status = await module.getSdkStatus();
    if (status !== module.SdkAvailabilityStatus.SDK_AVAILABLE) return null;
    return await module.initialize() ? module : null;
  }).catch(() => null);
  return nativeModule;
}
async function optedIn(accountId?: string): Promise<boolean> {
  return await AsyncStorage.getItem(settingsKey(accountId)) === 'true';
}
function hasPermission(granted: readonly { accessType: string; recordType: string }[], accessType: string, recordType: string): boolean {
  return granted.some(item => item.accessType === accessType && item.recordType === recordType);
}
export async function getHealthConnectStatus(accountId?: string): Promise<HealthConnectStatus> {
  const module = await load();
  if (!module) return { available: false, enabled: false, requiresDevelopmentBuild: Platform.OS === 'android', message: 'Health Connect is not available on this Android phone yet. Install or update Health Connect, then try again. Google Fit data can arrive through Health Connect.' };
  const granted = await module.getGrantedPermissions().catch(() => []);
  const enabled = await optedIn(accountId) && hasPermission(granted, 'read', 'Steps');
  return { available: true, enabled, requiresDevelopmentBuild: false, message: enabled
    ? 'Health Connect is connected. Steps, active calories, weight and sleep sync automatically when the app opens or returns to the foreground.'
    : 'Connect Health Connect to read steps, active calories, weight and sleep, and save logged meals and weight. Google Fit data can arrive through Health Connect.' };
}
export async function requestHealthConnectAccess(accountId?: string): Promise<HealthConnectStatus> {
  const module = await load();
  if (!module) throw new Error((await getHealthConnectStatus(accountId)).message);
  const granted = await module.requestPermission([...READ_PERMISSIONS, ...WRITE_PERMISSIONS]);
  if (!hasPermission(granted, 'read', 'Steps')) throw new Error('Health Connect steps permission was not allowed. You can allow it in Health Connect and try again.');
  await AsyncStorage.setItem(settingsKey(accountId), 'true');
  return getHealthConnectStatus(accountId);
}
export interface HealthConnectBackgroundStatus {
  /** False on Health Connect versions without background reads (pre Android 15 era). Null when unknown. */
  featureAvailable: boolean | null;
  granted: boolean;
}

/** Background-read feature and permission status. Never prompts. */
export async function getHealthConnectBackgroundStatus(): Promise<HealthConnectBackgroundStatus> {
  const module = await load();
  if (!module) return { featureAvailable: null, granted: false };
  const [feature, granted] = await Promise.all([
    module.getFeatureStatus(module.HealthConnectFeature.READ_HEALTH_DATA_IN_BACKGROUND).catch(() => null),
    module.getGrantedPermissions().catch(() => []),
  ]);
  return {
    featureAvailable: feature === null ? null : feature === module.FeatureStatus.AVAILABLE,
    granted: hasPermission(granted, 'read', 'BackgroundAccessPermission'),
  };
}

export async function requestHealthConnectBackgroundAccess(): Promise<boolean> {
  const module = await load();
  if (!module) return false;
  const status = await getHealthConnectBackgroundStatus();
  if (status.granted) return true;
  if (status.featureAvailable === false) return false;
  const result = await module.requestPermission([{ accessType: 'read', recordType: 'BackgroundAccessPermission' }]).catch(() => []);
  return hasPermission(result, 'read', 'BackgroundAccessPermission');
}
export async function setHealthConnectEnabled(enabled: boolean, accountId?: string): Promise<HealthConnectStatus> {
  if (enabled) return requestHealthConnectAccess(accountId);
  await AsyncStorage.setItem(settingsKey(accountId), 'false');
  return getHealthConnectStatus(accountId);
}
export async function openHealthConnectSettings(): Promise<void> {
  const module = await load();
  if (!module) throw new Error('Health Connect is not available on this Android phone yet.');
  module.openHealthConnectSettings();
}
async function connected(accountId?: string): Promise<HealthConnect | null> {
  if (!await optedIn(accountId)) return null;
  const module = await load();
  if (!module) throw new Error('Health Connect is not available on this Android phone yet.');
  const granted = await module.getGrantedPermissions();
  return hasPermission(granted, 'read', 'Steps') ? module : null;
}
function range(date: string): { start: Date; end: Date } {
  const start = parseLocalDate(date); start.setHours(0, 0, 0, 0);
  const end = new Date(start); end.setDate(end.getDate() + 1);
  return { start, end };
}
const between = (start: Date, end: Date) => ({ operator: 'between' as const, startTime: start.toISOString(), endTime: end.toISOString() });
function nonnegative(value: number | undefined): number | null { return value !== undefined && Number.isFinite(value) && value >= 0 ? value : null; }
export async function readHealthConnectSummary(date: string, accountId?: string): Promise<HealthConnectSummary> {
  const module = await connected(accountId);
  if (!module) return { date, steps: null, activeCalories: null, weightKg: null, sleepMinutes: null };
  const { start, end } = range(date);
  const sleepStart = new Date(start); sleepStart.setHours(-6, 0, 0, 0);
  const sleepEnd = new Date(start); sleepEnd.setHours(12, 0, 0, 0);
  const [steps, energy, weights, sleep] = await Promise.all([
    module.aggregateRecord({ recordType: 'Steps', timeRangeFilter: between(start, end) }).catch(() => null),
    module.aggregateRecord({ recordType: 'ActiveCaloriesBurned', timeRangeFilter: between(start, end) }).catch(() => null),
    module.readRecords('Weight', { timeRangeFilter: between(start, end), ascendingOrder: false, pageSize: 1 }).catch(() => ({ records: [] })),
    module.readRecords('SleepSession', { timeRangeFilter: between(sleepStart, sleepEnd), ascendingOrder: true, pageSize: 100 }).catch(() => ({ records: [] })),
  ]);
  const intervals = sleep.records.map(record => [Math.max(sleepStart.getTime(), Date.parse(record.startTime)), Math.min(sleepEnd.getTime(), Date.parse(record.endTime))] as const)
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a).sort((a, b) => a[0] - b[0]);
  let sleepMs = 0; let cursor = 0;
  for (const [from, to] of intervals) { const begin = Math.max(from, cursor); if (to > begin) sleepMs += to - begin; cursor = Math.max(cursor, to); }
  return {
    date,
    steps: nonnegative(steps?.COUNT_TOTAL),
    activeCalories: nonnegative(energy?.ACTIVE_CALORIES_TOTAL.inKilocalories),
    weightKg: nonnegative(weights.records[0]?.weight.inKilograms),
    sleepMinutes: intervals.length ? Math.round(sleepMs / 60000) : null,
  };
}
export async function readHealthConnectWeights(days = 90, accountId?: string): Promise<WeightLog[]> {
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('Choose between 1 and 365 days of Health Connect weights.');
  const module = await connected(accountId); if (!module) return [];
  const end = range(localDate()).end; const start = range(shiftDate(localDate(), 1 - days)).start;
  const result = await module.readRecords('Weight', { timeRangeFilter: between(start, end), ascendingOrder: false, pageSize: 1000 });
  const dates = new Map<string, WeightLog>();
  for (const record of result.records) {
    if (record.metadata?.dataOrigin === 'app.reshape.nutrition' || record.metadata?.clientRecordId?.startsWith('reshape:')) continue;
    const weight = record.weight.inKilograms;
    if (!Number.isFinite(weight) || weight < 30 || weight > 400) continue;
    const date = localDate(new Date(record.time));
    if (date > localDate() || dates.has(date)) continue;
    dates.set(date, { id: `health-${sha256(record.metadata?.id || `${record.time}:${weight}`).slice(0, 32)}`, date, weight: Math.round(weight * 1000) / 1000, note: `Imported from Health Connect (${record.metadata?.id || record.time})` });
  }
  return [...dates.values()].sort((a, b) => a.date.localeCompare(b.date));
}
async function ensureWrite(module: HealthConnect, recordType: 'Nutrition' | 'Weight'): Promise<void> {
  const granted = await module.getGrantedPermissions();
  if (!hasPermission(granted, 'write', recordType)) throw new Error(`Allow Oakawol Calorie Tracker to write ${recordType === 'Nutrition' ? 'nutrition' : 'weight'} in Health Connect to finish syncing.`);
}
function logTimestamp(log: FoodLog): Date {
  const created = new Date(log.createdAt);
  return Number.isFinite(created.getTime()) && localDate(created) === log.date ? created : parseLocalDate(log.date);
}
async function readPendingDeletes(accountId?: string): Promise<string[]> {
  const raw = await AsyncStorage.getItem(pendingDeleteKey(accountId));
  if (!raw) return [];
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string' && item.length > 0 && item.length <= 500)) throw new Error('Pending Health Connect deletions could not be read. Please try syncing again.');
  return [...new Set(value as string[])];
}
async function deleteMeal(module: HealthConnect, id: string, accountId?: string): Promise<void> {
  await ensureWrite(module, 'Nutrition');
  await module.deleteRecordsByUuids('Nutrition', [], [clientId('meal', id, accountId)]);
}
async function clearPendingDelete(id: string, accountId?: string): Promise<void> {
  await AsyncStorage.setItem(pendingDeleteKey(accountId), JSON.stringify((await readPendingDeletes(accountId)).filter(item => item !== id)));
}
export function writeMealToHealthConnect(log: FoodLog, accountId?: string): Promise<void> {
  return ordered(async () => {
    const module = await connected(accountId); if (!module) return;
    if (!log.id || !Object.values(log.macros).every(value => Number.isFinite(value) && value >= 0)) throw new Error('This meal has invalid nutrition values.');
    if ((await readPendingDeletes(accountId)).includes(log.id)) { await deleteMeal(module, log.id, accountId); await clearPendingDelete(log.id, accountId); return; }
    await ensureWrite(module, 'Nutrition');
    const start = logTimestamp(log); const end = new Date(start.getTime() + 60000);
    await module.insertRecords([{
      recordType: 'Nutrition', startTime: start.toISOString(), endTime: end.toISOString(), name: log.name, mealType: 0,
      energy: { value: log.macros.calories, unit: 'kilocalories' },
      protein: { value: log.macros.protein, unit: 'grams' },
      totalCarbohydrate: { value: log.macros.carbs, unit: 'grams' },
      totalFat: { value: log.macros.fat, unit: 'grams' },
      metadata: { clientRecordId: clientId('meal', log.id, accountId), clientRecordVersion: 1, recordingMethod: 3 },
    }]);
  });
}
export function removeMealFromHealthConnect(id: string, accountId?: string): Promise<void> {
  return ordered(async () => {
    if (!await optedIn(accountId)) return;
    if (!id || id.length > 500) throw new Error('This meal has an invalid sync identifier.');
    const pending = await readPendingDeletes(accountId);
    if (!pending.includes(id)) await AsyncStorage.setItem(pendingDeleteKey(accountId), JSON.stringify([...pending, id]));
    const module = await connected(accountId); if (!module) return;
    await deleteMeal(module, id, accountId); await clearPendingDelete(id, accountId);
  });
}
export function flushHealthConnectDeletes(accountId?: string): Promise<void> {
  return ordered(async () => {
    const module = await connected(accountId); if (!module) return;
    for (const id of await readPendingDeletes(accountId)) { await deleteMeal(module, id, accountId); await clearPendingDelete(id, accountId); }
  });
}
export function writeWeightToHealthConnect(log: WeightLog, accountId?: string): Promise<void> {
  return ordered(async () => {
    if (log.note?.startsWith('Imported from Health Connect (')) return;
    const module = await connected(accountId); if (!module) return;
    if (!Number.isFinite(log.weight) || log.weight < 30 || log.weight > 400) throw new Error('This weight is outside the supported range.');
    await ensureWrite(module, 'Weight');
    await module.insertRecords([{
      recordType: 'Weight', time: parseLocalDate(log.date).toISOString(),
      weight: { value: log.weight, unit: 'kilograms' },
      metadata: { clientRecordId: clientId('weight', log.date, accountId), clientRecordVersion: Date.now(), recordingMethod: 3 },
    }]);
  });
}
