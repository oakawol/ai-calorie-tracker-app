import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as Updates from 'expo-updates';
import { runUntilInterrupted } from '../lib/requestDeadline';
import { APP_OPEN_HAPTIC_SUPPRESS_KEY } from '../../shared/appOpenHaptic';

export type AppUpdateState =
  | 'unsupported'
  | 'idle'
  | 'checking'
  | 'upToDate'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'applying'
  | 'error';

export interface AppUpdateInfo {
  /** False in Expo Go, on web, and in binaries built before OTA was configured. */
  supported: boolean;
  runtimeVersion: string | null;
  channel: string | null;
  updateId: string | null;
  isEmbeddedLaunch: boolean;
  createdAt: Date | null;
}

/** Real download percent from expo-updates. Null when the platform has not reported progress yet. Never invent a number. */
export function downloadPercent(progress: unknown): number | null {
  if (typeof progress !== 'number' || !Number.isFinite(progress)) return null;
  return Math.min(100, Math.max(0, Math.round(progress * 100)));
}

export function getAppUpdateInfo(): AppUpdateInfo {
  const supported = Platform.OS !== 'web' && Updates.isEnabled;
  return {
    supported,
    runtimeVersion: Updates.runtimeVersion,
    channel: Updates.channel,
    updateId: Updates.updateId,
    isEmbeddedLaunch: Updates.isEmbeddedLaunch,
    createdAt: Updates.createdAt,
  };
}

function friendlyError(error: unknown, fallback: string): Error {
  const message = error instanceof Error ? error.message : '';
  if (/network|fetch|internet|timed out|timeout/i.test(message)) {
    return new Error('Could not reach the Oakawol update server. Check your internet and try again.');
  }
  if (/not enabled|not supported|development/i.test(message)) {
    return new Error('Updates need a fresh app install built with OTA support. This build cannot download updates.');
  }
  return new Error(fallback);
}

// Settings, the update pill, and quiet foreground sync all share the same
// native controller. Do not queue duplicate checks or downloads from JS.
let nativeCheckInFlight: ReturnType<typeof Updates.checkForUpdateAsync> | null = null;
let nativeDownloadInFlight: ReturnType<typeof Updates.fetchUpdateAsync> | null = null;

function checkNativeUpdate(): ReturnType<typeof Updates.checkForUpdateAsync> {
  if (nativeCheckInFlight) return nativeCheckInFlight;
  // Wrap a synchronous bridge throw as a rejection, then release the slot
  // only after it has been assigned.
  nativeCheckInFlight = (async () => Updates.checkForUpdateAsync())().finally(() => {
    nativeCheckInFlight = null;
  });
  return nativeCheckInFlight;
}

function fetchNativeUpdate(): ReturnType<typeof Updates.fetchUpdateAsync> {
  if (nativeDownloadInFlight) return nativeDownloadInFlight;
  nativeDownloadInFlight = (async () => Updates.fetchUpdateAsync())().finally(() => {
    nativeDownloadInFlight = null;
  });
  return nativeDownloadInFlight;
}

export async function checkForAppUpdate(): Promise<'available' | 'upToDate' | 'unsupported'> {
  if (!getAppUpdateInfo().supported) return 'unsupported';
  try {
    const result = await checkNativeUpdate();
    return result.isAvailable || result.isRollBackToEmbedded ? 'available' : 'upToDate';
  } catch (error) {
    throw friendlyError(error, 'Update check could not finish. Please try again shortly.');
  }
}

export async function downloadAppUpdate(): Promise<'ready' | 'upToDate' | 'unsupported'> {
  if (!getAppUpdateInfo().supported) return 'unsupported';
  try {
    const result = await fetchNativeUpdate();
    return result.isNew || result.isRollBackToEmbedded ? 'ready' : 'upToDate';
  } catch (error) {
    throw friendlyError(error, 'The update could not download. Check your internet and try again.');
  }
}

let nativeReloadInFlight: Promise<void> | null = null;

export function applyAppUpdate(): Promise<void> {
  if (!getAppUpdateInfo().supported) {
    return Promise.reject(new Error('Updates need a fresh app install built with OTA support. This build cannot apply updates.'));
  }
  if (nativeReloadInFlight) return nativeReloadInFlight;
  nativeReloadInFlight = (async () => {
    // An OTA reload is not a fresh app open. Suppress the pulse only
    // for the splash that actually follows a reload.
    // The marker only suppresses a decorative haptic. A blocked native store
    // must not hold the actual restart (or the retry lock) indefinitely.
    try {
      await runUntilInterrupted(() => AsyncStorage.setItem(APP_OPEN_HAPTIC_SUPPRESS_KEY, String(Date.now())), 500);
    } catch { /* best effort, including synchronous bridge failures */ }
    try {
      await Updates.reloadAsync();
    } catch (error) {
      // Submit cleanup before another Apply can write, but don't wait on
      // optional disk I/O to report the reload failure or unlock Retry.
      try { void AsyncStorage.removeItem(APP_OPEN_HAPTIC_SUPPRESS_KEY).catch(() => undefined); }
      catch { /* marker already expires on its own */ }
      throw friendlyError(error, 'The update is downloaded but could not restart the app. Close and reopen the app to apply it.');
    }
  })().finally(() => {
    nativeReloadInFlight = null;
  });
  return nativeReloadInFlight;
}

/** Minimum gap between quiet background checks. Foreground returns inside this window reuse the last attempt. */
export const BACKGROUND_CHECK_MIN_INTERVAL_MS = 30_000;
/** How often the open app rechecks while it stays in use. */
export const BACKGROUND_CHECK_INTERVAL_MS = 120_000;

export function shouldRunBackgroundCheck(now: number, lastAttemptAt: number | null, minIntervalMs = BACKGROUND_CHECK_MIN_INTERVAL_MS): boolean {
  return lastAttemptAt === null || now < lastAttemptAt || now - lastAttemptAt >= minIntervalMs;
}

let lastBackgroundAttemptAt: number | null = null;
let backgroundCheckInFlight: Promise<void> | null = null;

/**
 * Quiet background check used on launch, on every return to the foreground
 * and on a repeating timer while the app stays open. Native ON_LOAD only
 * runs on a cold start, so without this an app that was already open when
 * an update was published would never see it. Downloads in the background
 * and never blocks or prompts. The downloaded update applies on the next
 * restart, or right away from the update pill and Settings. Concurrent
 * calls share one check and failures stay silent so the app opens normally
 * offline.
 */
export function checkForAppUpdateInBackground(now = Date.now()): Promise<void> {
  if (!getAppUpdateInfo().supported) return Promise.resolve();
  if (backgroundCheckInFlight) return backgroundCheckInFlight;
  if (!shouldRunBackgroundCheck(now, lastBackgroundAttemptAt)) return Promise.resolve();
  lastBackgroundAttemptAt = now;
  backgroundCheckInFlight = (async () => {
    try {
      const result = await checkNativeUpdate();
      if (result.isAvailable || result.isRollBackToEmbedded) {
        await fetchNativeUpdate();
      }
    } catch {
      // Offline or no update published yet. The next foreground return or
      // timer tick retries after the minimum interval.
    } finally {
      backgroundCheckInFlight = null;
    }
  })();
  return backgroundCheckInFlight;
}

export async function checkForAppUpdateOnLaunch(): Promise<void> {
  await checkForAppUpdateInBackground();
}
