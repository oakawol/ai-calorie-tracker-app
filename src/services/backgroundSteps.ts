import AsyncStorage from '@react-native-async-storage/async-storage';
import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';
import { localDate } from '../../shared/dates';
import {
  checkStepMilestones,
  ensureNotificationChannels,
  getNotificationPermissionState,
  requestNotificationPermission,
  type NotificationPermissionState,
} from './chatNotifications';
import {
  getHealthConnectBackgroundStatus,
  readHealthConnectSummary,
  requestHealthConnectBackgroundAccess,
} from './healthConnect';
import { getHealthStatus, readHealthSummary } from './healthKit';

/**
 * Closed-app step milestone notifications for both platforms.
 *
 * Android: expo-background-task (WorkManager) wakes the app roughly
 * hourly, reads today's steps from Health Connect (needs the Health
 * Connect background-read permission) and posts a deduped milestone.
 *
 * iOS: HealthKit background delivery. The kingstinct module registers
 * an HKObserverQuery for step count natively at launch (persisted by
 * configureBackgroundTypes, entitlement added by its config plugin
 * with `background: true`), so iOS can relaunch the terminated app in
 * the background when new step samples arrive. The queued observer
 * event is flushed to the JS subscription created at module load
 * below; the handler reads today's steps and posts the same deduped
 * milestone. No custom Swift module is needed.
 *
 * Honest OS limits: neither platform promises exact timing. Android
 * WorkManager is inexact and OEM battery savers can defer it; iOS
 * decides when to deliver (hourly at most here) and never relaunches
 * an app the user force-quit until it is opened again manually.
 */

export const ANDROID_STEP_TASK = 'oakawol-android-step-milestones';
/** WorkManager minimum interval in minutes. The OS treats it as a floor, not a schedule. */
export const BACKGROUND_STEP_INTERVAL_MINUTES = 60;
const CONFIG_KEY = '@oakawol/background-steps/v1';
const LEGACY_ANDROID_CONFIG_KEY = '@oakawol/android-step-task/v1';
const STEP_TYPE = 'HKQuantityTypeIdentifierStepCount' as const;

interface BackgroundStepsConfig {
  enabled: boolean;
  goal: number;
  accountId?: string;
  lastCheckAt?: string;
  lastSteps?: number | null;
}

export interface BackgroundStepsStatus {
  platform: string;
  supported: boolean;
  enabled: boolean;
  /** Android: WorkManager task registered. iOS: observer subscription active in this process. */
  registered: boolean;
  notificationPermission: NotificationPermissionState;
  healthConnected: boolean;
  /** Android Health Connect background-read permission. Null on iOS (no separate permission exists). */
  healthBackgroundPermission: boolean | null;
  /** Android background-read feature availability. Null when not applicable or unknown. */
  healthBackgroundFeatureAvailable: boolean | null;
  lastCheckAt: string | null;
  lastSteps: number | null;
}

async function readConfig(): Promise<BackgroundStepsConfig> {
  try {
    const raw = await AsyncStorage.getItem(CONFIG_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<BackgroundStepsConfig>;
      return {
        enabled: saved.enabled === true,
        goal: saved.goal && saved.goal > 0 ? saved.goal : 10000,
        accountId: saved.accountId,
        lastCheckAt: saved.lastCheckAt,
        lastSteps: saved.lastSteps ?? null,
      };
    }
    // Migrate the Android-only config written by earlier builds. It was
    // only written on explicit enable, so it means enabled.
    const legacy = await AsyncStorage.getItem(LEGACY_ANDROID_CONFIG_KEY);
    if (legacy) {
      const saved = JSON.parse(legacy) as { goal?: number; accountId?: string };
      const config: BackgroundStepsConfig = {
        enabled: true,
        goal: saved.goal && saved.goal > 0 ? saved.goal : 10000,
        accountId: saved.accountId,
      };
      await AsyncStorage.setItem(CONFIG_KEY, JSON.stringify(config)).catch(() => undefined);
      return config;
    }
  } catch { /* damaged config falls back to disabled defaults */ }
  return { enabled: false, goal: 10000 };
}

async function writeConfig(patch: Partial<BackgroundStepsConfig>): Promise<BackgroundStepsConfig> {
  const next = { ...await readConfig(), ...patch };
  await AsyncStorage.setItem(CONFIG_KEY, JSON.stringify(next));
  return next;
}

/**
 * One background check: read today's steps and post a deduped milestone.
 * Concurrent wakes (observer event + foreground sync) share one run.
 */
let wakeInFlight: Promise<string | null> | null = null;
export function runBackgroundStepCheck(): Promise<string | null> {
  wakeInFlight ??= (async () => {
    const config = await readConfig();
    if (!config.enabled) return null;
    const summary = Platform.OS === 'android'
      ? await readHealthConnectSummary(localDate(), config.accountId)
      : await readHealthSummary(localDate(), config.accountId);
    const milestone = await checkStepMilestones(summary.steps, config.goal, config.accountId);
    await writeConfig({ lastCheckAt: new Date().toISOString(), lastSteps: summary.steps }).catch(() => undefined);
    return milestone;
  })().finally(() => { wakeInFlight = null; });
  return wakeInFlight;
}

// ---------------------------------------------------------------- Android

let androidTaskDefined: Promise<boolean> | undefined;

function ensureAndroidTaskDefined(): Promise<boolean> {
  if (Platform.OS !== 'android' || isRunningInExpoGo()) return Promise.resolve(false);
  androidTaskDefined ??= (async () => {
    try {
      const TaskManager = await import('expo-task-manager');
      const BackgroundTask = await import('expo-background-task');
      if (!TaskManager.isTaskDefined(ANDROID_STEP_TASK)) {
        TaskManager.defineTask(ANDROID_STEP_TASK, async () => {
          try {
            await runBackgroundStepCheck();
            return BackgroundTask.BackgroundTaskResult.Success;
          } catch {
            return BackgroundTask.BackgroundTaskResult.Failed;
          }
        });
      }
      return true;
    } catch {
      return false; // older APK without the native module; foreground checks still work
    }
  })();
  return androidTaskDefined;
}

async function registerAndroidTask(): Promise<void> {
  if (!await ensureAndroidTaskDefined()) {
    throw new Error('Is build me background task module nahi hai. Naya APK/IPA lagega, tab tak steps app khulne par check honge.');
  }
  const BackgroundTask = await import('expo-background-task');
  const status = await BackgroundTask.getStatusAsync();
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) {
    throw new Error('Is phone par background task available nahi hai. Steps app khulne par check honge.');
  }
  await ensureNotificationChannels();
  // Re-registering replaces the previous periodic work, so calling this
  // on every launch/account change keeps goal and account fresh and
  // restores the task if the OS dropped it.
  await BackgroundTask.registerTaskAsync(ANDROID_STEP_TASK, { minimumInterval: BACKGROUND_STEP_INTERVAL_MINUTES });
}

async function androidTaskRegistered(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const TaskManager = await import('expo-task-manager');
    return await TaskManager.isTaskRegisteredAsync(ANDROID_STEP_TASK);
  } catch {
    return false;
  }
}

// -------------------------------------------------------------------- iOS

type HealthKitModule = typeof import('@kingstinct/react-native-healthkit');
let iosSubscription: { remove: () => void } | null = null;
let iosQueue: Promise<unknown> = Promise.resolve();

async function loadHealthKitModule(): Promise<HealthKitModule | null> {
  if (Platform.OS !== 'ios' || isRunningInExpoGo()) return null;
  try {
    const module = await import('@kingstinct/react-native-healthkit');
    return module.isHealthDataAvailable() ? module : null;
  } catch {
    return null;
  }
}

function onIosStepChange(args: { errorMessage?: string }): void {
  if (args.errorMessage) return;
  void runBackgroundStepCheck().catch(() => undefined);
}

/**
 * Subscribe to step-count changes through the native background
 * observer. Ordering matters: configureBackgroundTypes must run
 * before subscribing (it tears down any previous observer/callback),
 * and subscribing is what flushes observer events queued while the
 * app was terminated. All iOS observer work is serialized here.
 */
function enqueueIos<T>(work: (module: HealthKitModule) => Promise<T>): Promise<T | null> {
  const run = iosQueue.catch(() => undefined).then(async () => {
    const module = await loadHealthKitModule();
    if (!module) return null;
    return work(module);
  });
  iosQueue = run;
  return run;
}

function subscribeIos(module: HealthKitModule): void {
  iosSubscription?.remove();
  iosSubscription = module.subscribeToChanges(STEP_TYPE, onIosStepChange);
}

/** Module-load path: subscribe only, so queued wake events flush immediately. */
function ensureIosSubscription(): Promise<void> {
  return enqueueIos(async module => {
    if (iosSubscription) return;
    const config = await readConfig();
    if (!config.enabled) return;
    subscribeIos(module);
  }).then(() => undefined).catch(() => undefined);
}

// Task definition and the iOS subscription must exist from module load,
// including headless/background starts where no screen ever mounts.
// app/_layout.tsx imports this module for exactly that side effect.
if (Platform.OS === 'android') void ensureAndroidTaskDefined();
if (Platform.OS === 'ios') void ensureIosSubscription();

// ------------------------------------------------------------------- API

/**
 * Enables closed-app step notifications from an explicit Settings tap:
 * notification permission, health connection, then the platform
 * background mechanism. Throws a user-readable Hinglish message when a
 * step cannot complete.
 */
export async function enableBackgroundSteps(goal: number, accountId?: string): Promise<string> {
  if (Platform.OS === 'web') throw new Error('Background steps sirf iOS ya Android app me chalega.');
  if (!await requestNotificationPermission()) {
    throw new Error('Notification permission nahi mili. Phone Settings me Oakawol ke notifications allow karo, fir dobara try karo.');
  }
  const health = await getHealthStatus(accountId);
  if (!health.enabled) {
    throw new Error(Platform.OS === 'android'
      ? 'Pehle Health Connect connect karo, fir background steps on karo.'
      : 'Pehle Apple Health connect karo, fir background steps on karo.');
  }

  if (Platform.OS === 'android') {
    const background = await getHealthConnectBackgroundStatus();
    if (background.featureAvailable === false) {
      throw new Error('Is phone ke Health Connect me background read available nahi hai (naya Android/Health Connect chahiye). Steps app khulne par check honge.');
    }
    if (!await requestHealthConnectBackgroundAccess()) {
      throw new Error('Health Connect me background read permission nahi mili. Manage permissions me jaakar allow karo, fir dobara try karo.');
    }
    await writeConfig({ enabled: true, goal, accountId });
    await registerAndroidTask();
    void runBackgroundStepCheck().catch(() => undefined);
    return 'Background steps on ho gaya. App band ho tab bhi Android har 1 ghante ke aas paas steps check karega (exact time Android decide karta hai) aur milestone par cute notification aayega.';
  }

  // iOS
  const result = await enqueueIos(async module => {
    // OTA JS can land on an older IPA whose native module predates
    // background delivery; fail with a clear message, not a TypeError.
    if (typeof module.configureBackgroundTypes !== 'function'
      || typeof module.enableBackgroundDelivery !== 'function'
      || typeof module.subscribeToChanges !== 'function') {
      throw new Error('Is build me Apple Health background delivery nahi hai. Naya IPA lagega, tab tak steps app khulne par check honge.');
    }
    await writeConfig({ enabled: true, goal, accountId });
    iosSubscription?.remove();
    iosSubscription = null;
    // Persist observer types natively so the launch hook re-registers
    // the HKObserverQuery before JS boots on a background wake, then
    // verify background delivery really turned on. Builds without the
    // background-delivery entitlement fail here instead of silently.
    await module.configureBackgroundTypes([STEP_TYPE], module.UpdateFrequency.hourly);
    const delivered = await module.enableBackgroundDelivery(STEP_TYPE, module.UpdateFrequency.hourly)
      .catch(() => false);
    if (!delivered) {
      await module.clearBackgroundTypes().catch(() => false);
      await writeConfig({ enabled: false });
      throw new Error('Is build me Apple Health background delivery on nahi ho payi. Naya IPA lagega jisme ye entitlement ho, tab tak steps app khulne par check honge.');
    }
    subscribeIos(module);
    return true;
  });
  if (!result) {
    throw new Error('Apple Health is build me available nahi hai. iOS development/production build chahiye, Expo Go me nahi chalega.');
  }
  void runBackgroundStepCheck().catch(() => undefined);
  return 'Background steps on ho gaya. App band ho tab bhi Apple Health naye steps par app ko jagayega (lagbhag har 1 ghante, exact time iOS decide karta hai) aur milestone par cute notification aayega. App ko swipe karke force-quit kar diya to iOS dobara kholne tak nahi jagayega.';
}

export async function disableBackgroundSteps(): Promise<string> {
  await writeConfig({ enabled: false });
  if (Platform.OS === 'android') {
    try {
      const BackgroundTask = await import('expo-background-task');
      await BackgroundTask.unregisterTaskAsync(ANDROID_STEP_TASK);
    } catch { /* already unregistered */ }
  }
  if (Platform.OS === 'ios') {
    await enqueueIos(async module => {
      iosSubscription?.remove();
      iosSubscription = null;
      await module.clearBackgroundTypes().catch(() => false);
      await module.disableBackgroundDelivery(STEP_TYPE).catch(() => false);
    }).catch(() => undefined);
  }
  return 'Background steps band ho gaya. Steps ab app khulne par hi check honge.';
}

/**
 * Launch/account/goal sync without any permission prompt. If the user
 * already enabled background steps, refresh the stored goal/account
 * and re-register the platform mechanism so it survives OS cleanup,
 * app updates and account switches.
 */
export async function syncBackgroundSteps(goal: number, accountId?: string): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const config = await readConfig();
    if (!config.enabled) return;
    if (config.goal !== goal || config.accountId !== accountId) {
      await writeConfig({ goal, accountId });
    }
    if (Platform.OS === 'android') {
      await registerAndroidTask().catch(() => undefined);
    } else if (Platform.OS === 'ios' && !iosSubscription) {
      // No live subscription (first enable happened in an older build,
      // or the module-load subscribe raced): re-configure natively,
      // then subscribe so any queued wake event still flushes.
      await enqueueIos(async module => {
        if (iosSubscription) return;
        await module.configureBackgroundTypes([STEP_TYPE], module.UpdateFrequency.hourly);
        subscribeIos(module);
      }).catch(() => undefined);
    }
  } catch { /* background sync is best effort; Settings shows real status */ }
}

/** Full status for Settings. Reads only; never prompts. */
export async function getBackgroundStepsStatus(accountId?: string): Promise<BackgroundStepsStatus> {
  const config = await readConfig();
  const [notificationPermission, health] = await Promise.all([
    getNotificationPermissionState(),
    getHealthStatus(accountId).catch(() => null),
  ]);
  let registered = false;
  let healthBackgroundPermission: boolean | null = null;
  let healthBackgroundFeatureAvailable: boolean | null = null;
  if (Platform.OS === 'android') {
    const [taskRegistered, background] = await Promise.all([
      androidTaskRegistered(),
      getHealthConnectBackgroundStatus().catch(() => null),
    ]);
    registered = taskRegistered;
    healthBackgroundPermission = background?.granted ?? false;
    healthBackgroundFeatureAvailable = background?.featureAvailable ?? null;
  } else if (Platform.OS === 'ios') {
    registered = iosSubscription !== null;
  }
  return {
    platform: Platform.OS,
    supported: Platform.OS === 'ios' || Platform.OS === 'android',
    enabled: config.enabled,
    registered,
    notificationPermission,
    healthConnected: health?.enabled ?? false,
    healthBackgroundPermission,
    healthBackgroundFeatureAvailable,
    lastCheckAt: config.lastCheckAt ?? null,
    lastSteps: config.lastSteps ?? null,
  };
}
