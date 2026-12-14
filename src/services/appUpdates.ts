import { Platform } from 'react-native';
import * as Updates from 'expo-updates';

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

export async function checkForAppUpdate(): Promise<'available' | 'upToDate' | 'unsupported'> {
  if (!getAppUpdateInfo().supported) return 'unsupported';
  try {
    const result = await Updates.checkForUpdateAsync();
    return result.isAvailable || result.isRollBackToEmbedded ? 'available' : 'upToDate';
  } catch (error) {
    throw friendlyError(error, 'Update check could not finish. Please try again shortly.');
  }
}

export async function downloadAppUpdate(): Promise<'ready' | 'upToDate' | 'unsupported'> {
  if (!getAppUpdateInfo().supported) return 'unsupported';
  try {
    const result = await Updates.fetchUpdateAsync();
    return result.isNew || result.isRollBackToEmbedded ? 'ready' : 'upToDate';
  } catch (error) {
    throw friendlyError(error, 'The update could not download. Check your internet and try again.');
  }
}

export async function applyAppUpdate(): Promise<void> {
  if (!getAppUpdateInfo().supported) {
    throw new Error('Updates need a fresh app install built with OTA support. This build cannot apply updates.');
  }
  try {
    await Updates.reloadAsync();
  } catch (error) {
    throw friendlyError(error, 'The update is downloaded but could not restart the app. Close and reopen the app to apply it.');
  }
}

/**
 * Optional launch check. The native config already checks on load
 * (updates.checkAutomatically ON_LOAD with no launch wait), so this only
 * downloads quietly in the background and never blocks or prompts. The
 * downloaded update applies on the next restart, or right away from
 * Settings. Failures are silent on purpose.
 */
export async function checkForAppUpdateOnLaunch(): Promise<void> {
  if (!getAppUpdateInfo().supported) return;
  try {
    const result = await Updates.checkForUpdateAsync();
    if (result.isAvailable || result.isRollBackToEmbedded) {
      await Updates.fetchUpdateAsync();
    }
  } catch {
    // Offline or no update published yet. The app must still open normally.
  }
}
