import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { APP_ICON_SLUGS, appIconNeedsSync, festivalForDate, resolveSplashAppIcon, type AppIconSlug } from '../data/appIcons';
import { localDate } from '../../shared/dates';
export const APP_ICON_AUTO_KEY = '@oakawol/app-icon-auto/v1';
export const APP_ICON_BASE_KEY = '@oakawol/app-icon/v1';
export const APP_ICON_CURRENT_KEY = '@oakawol/app-icon-current/v1';
type NativeIconSwitcher = { getIcon?: () => Promise<string>; setIcon: (slug: string) => Promise<string> };
const valid = (value: string | null): AppIconSlug => APP_ICON_SLUGS.includes(value as AppIconSlug) ? value as AppIconSlug : 'default';
async function nativeCurrentIcon(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  const native = requireOptionalNativeModule<NativeIconSwitcher>('AppIconSwitcher');
  if (!native?.getIcon) return null;
  return native.getIcon().catch(() => null);
}
export async function getAppIconState() {
  const [auto, base, current, nativeCurrent] = await Promise.all([
    AsyncStorage.getItem(APP_ICON_AUTO_KEY), AsyncStorage.getItem(APP_ICON_BASE_KEY), AsyncStorage.getItem(APP_ICON_CURRENT_KEY), nativeCurrentIcon(),
  ]);
  return { auto: auto !== '0', base: valid(base), current: valid(nativeCurrent ?? current) };
}
export async function getSplashAppIconSlug(date = localDate()): Promise<AppIconSlug> {
  const [auto, base, current] = await Promise.all([
    AsyncStorage.getItem(APP_ICON_AUTO_KEY),
    AsyncStorage.getItem(APP_ICON_BASE_KEY),
    AsyncStorage.getItem(APP_ICON_CURRENT_KEY),
  ]);
  return resolveSplashAppIcon(auto !== '0', valid(base ?? current), date);
}
export async function setNativeAppIcon(slug: AppIconSlug): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const native = requireOptionalNativeModule<NativeIconSwitcher>('AppIconSwitcher');
  if (!native) return false;
  await native.setIcon(slug);
  await AsyncStorage.setItem(APP_ICON_CURRENT_KEY, slug);
  return true;
}
export async function syncFestivalAppIcon(date = localDate()): Promise<AppIconSlug> {
  const state = await getAppIconState();
  const [rawCurrent, nativeCurrent] = await Promise.all([
    AsyncStorage.getItem(APP_ICON_CURRENT_KEY), nativeCurrentIcon(),
  ]);
  const target = state.auto ? festivalForDate(date)?.slug ?? state.base : state.base;
  if (appIconNeedsSync(target, rawCurrent, nativeCurrent, Platform.OS)) await setNativeAppIcon(target).catch(() => false);
  return target;
}
export async function chooseManualAppIcon(slug: AppIconSlug) {
  await AsyncStorage.multiSet([[APP_ICON_BASE_KEY, slug], [APP_ICON_AUTO_KEY, '0']]);
  return setNativeAppIcon(slug);
}
export async function setFestivalAppIconAuto(auto: boolean) {
  await AsyncStorage.setItem(APP_ICON_AUTO_KEY, auto ? '1' : '0');
  return syncFestivalAppIcon();
}
const TASK = 'oakawol-festival-icon';
let defined: Promise<boolean> | undefined;
export async function registerFestivalIconBackgroundTask() {
  if (Platform.OS === 'web') return false;
  try {
    const TaskManager = await import('expo-task-manager');
    const BackgroundTask = await import('expo-background-task');
    defined ??= (async () => {
      if (!TaskManager.isTaskDefined(TASK)) {
        TaskManager.defineTask(TASK, async () => {
          try { await syncFestivalAppIcon(); return BackgroundTask.BackgroundTaskResult.Success; }
          catch { return BackgroundTask.BackgroundTaskResult.Failed; }
        });
      }
      return true;
    })();
    if (!await defined) return false;
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return false;
    await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 12 * 60 });
    return true;
  } catch { return false; }
}
