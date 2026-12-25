import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { APP_ICON_SLUGS, DEFAULT_APP_ICON_SLUG, appIconNeedsSync, festivalForDate, resolveSplashAppIcon, type AppIconSlug } from '../data/appIcons';
import { localDate } from '../../shared/dates';
export const APP_ICON_AUTO_KEY = '@oakawol/app-icon-auto/v1';
export const APP_ICON_BASE_KEY = '@oakawol/app-icon/v1';
export const APP_ICON_CURRENT_KEY = '@oakawol/app-icon-current/v1';
export const APP_ICON_WINTER_DEFAULT_KEY = '@oakawol/app-icon-winter-default/v1';
type NativeIconSwitcher = { getIcon?: () => Promise<string>; setIcon: (slug: string) => Promise<string> };
const valid = (value: string | null): AppIconSlug => APP_ICON_SLUGS.includes(value as AppIconSlug) ? value as AppIconSlug : DEFAULT_APP_ICON_SLUG;
let winterDefaultPromise: Promise<void> | undefined;
type IconValues = { auto: string | null; base: string | null; current: string | null };
let valuesCache: IconValues | null = null;
const iconListeners = new Set<() => void>();
export function subscribeAppIconState(listener: () => void): () => void {
  iconListeners.add(listener);
  return () => { iconListeners.delete(listener); };
}
function notifyAppIconState(): void {
  iconListeners.forEach(listener => { try { listener(); } catch { /* listener only */ } });
}
let valuesInFlight: Promise<IconValues> | null = null;
let iconQueue: Promise<unknown> = Promise.resolve();
function enqueueIcon<T>(run: () => Promise<T>): Promise<T> {
  const job = iconQueue.catch(() => undefined).then(run);
  iconQueue = job;
  return job;
}
async function ensureWinterDefault() {
  winterDefaultPromise ??= (async () => {
    const applied = await AsyncStorage.getItem(APP_ICON_WINTER_DEFAULT_KEY);
    if (applied === '1') return;
    await AsyncStorage.multiSet([
      [APP_ICON_BASE_KEY, DEFAULT_APP_ICON_SLUG],
      [APP_ICON_CURRENT_KEY, DEFAULT_APP_ICON_SLUG],
      [APP_ICON_AUTO_KEY, '1'],
      [APP_ICON_WINTER_DEFAULT_KEY, '1'],
    ]);
    valuesCache = { auto: '1', base: DEFAULT_APP_ICON_SLUG, current: DEFAULT_APP_ICON_SLUG };
  })().catch(error => {
    winterDefaultPromise = undefined;
    throw error;
  });
  return winterDefaultPromise;
}
async function loadIconValues(): Promise<IconValues> {
  if (valuesCache) return valuesCache;
  valuesInFlight ??= (async () => {
    await ensureWinterDefault();
    if (valuesCache) return valuesCache;
    const pairs = await AsyncStorage.multiGet([APP_ICON_AUTO_KEY, APP_ICON_BASE_KEY, APP_ICON_CURRENT_KEY]);
    valuesCache = { auto: pairs[0]?.[1] ?? null, base: pairs[1]?.[1] ?? null, current: pairs[2]?.[1] ?? null };
    return valuesCache;
  })().catch(error => {
    valuesInFlight = null;
    throw error;
  });
  return valuesInFlight;
}
async function nativeCurrentIcon(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  const native = requireOptionalNativeModule<NativeIconSwitcher>('AppIconSwitcher');
  if (!native?.getIcon) return null;
  return native.getIcon().catch(() => null);
}
export async function getAppIconState(date = localDate()) {
  const { auto, base } = await loadIconValues();
  const autoEnabled = auto !== '0';
  const baseIcon = valid(base);
  const current = autoEnabled ? festivalForDate(date)?.slug ?? baseIcon : baseIcon;
  return { auto: autoEnabled, base: baseIcon, current };
}
export async function getSplashAppIconSlug(date = localDate()): Promise<AppIconSlug> {
  const { auto, base, current } = await loadIconValues();
  return resolveSplashAppIcon(auto !== '0', valid(base ?? current), date);
}
async function setNativeAppIconNow(slug: AppIconSlug): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const native = requireOptionalNativeModule<NativeIconSwitcher>('AppIconSwitcher');
  if (!native) return false;
  await native.setIcon(slug);
  await AsyncStorage.setItem(APP_ICON_CURRENT_KEY, slug);
  if (valuesCache) valuesCache.current = slug;
  notifyAppIconState();
  return true;
}
export function setNativeAppIcon(slug: AppIconSlug): Promise<boolean> {
  return enqueueIcon(() => setNativeAppIconNow(slug));
}
async function syncFestivalAppIconNow(date = localDate()): Promise<AppIconSlug> {
  const state = await getAppIconState(date);
  const [values, nativeCurrent] = await Promise.all([
    loadIconValues(), nativeCurrentIcon(),
  ]);
  const rawCurrent = values.current;
  const target = state.current;
  if (appIconNeedsSync(target, rawCurrent, nativeCurrent, Platform.OS)) await setNativeAppIconNow(target).catch(() => false);
  return target;
}
export function syncFestivalAppIcon(date = localDate()): Promise<AppIconSlug> {
  return enqueueIcon(() => syncFestivalAppIconNow(date));
}
export function chooseManualAppIcon(slug: AppIconSlug) {
  return enqueueIcon(async () => {
    // Let the first-run migration/read settle before the explicit choice.
    await loadIconValues().catch(() => undefined);
    await AsyncStorage.multiSet([[APP_ICON_BASE_KEY, slug], [APP_ICON_AUTO_KEY, '0'], [APP_ICON_WINTER_DEFAULT_KEY, '1']]);
    if (valuesCache) { valuesCache.base = slug; valuesCache.auto = '0'; }
    notifyAppIconState();
    return setNativeAppIconNow(slug);
  });
}
export function setFestivalAppIconAuto(auto: boolean) {
  return enqueueIcon(async () => {
    await loadIconValues().catch(() => undefined);
    await AsyncStorage.multiSet([[APP_ICON_AUTO_KEY, auto ? '1' : '0'], [APP_ICON_WINTER_DEFAULT_KEY, '1']]);
    if (valuesCache) valuesCache.auto = auto ? '1' : '0';
    notifyAppIconState();
    return syncFestivalAppIconNow();
  });
}
const TASK = 'oakawol-festival-icon';
// A terminated-app background wake evaluates this module before a
// screen mounts. TaskManager must find the executor synchronously;
// defining it in a foreground useEffect can lose that headless wake.
if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(TASK)) {
  TaskManager.defineTask(TASK, async () => {
    const BackgroundTask = await import('expo-background-task');
    try {
      await syncFestivalAppIcon();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

let registration: Promise<boolean> | null = null;
export function registerFestivalIconBackgroundTask(): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(false);
  if (registration) return registration;
  const job = (async () => {
    try {
      const BackgroundTask = await import('expo-background-task');
      const status = await BackgroundTask.getStatusAsync();
      if (status !== BackgroundTask.BackgroundTaskStatus.Available) return false;
      if (!await TaskManager.isTaskRegisteredAsync(TASK)) {
        await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 12 * 60 });
      }
      return true;
    } catch { return false; }
  })();
  registration = job;
  void job.finally(() => { if (registration === job) registration = null; });
  return job;
}
