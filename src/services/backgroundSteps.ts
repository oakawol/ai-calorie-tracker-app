import AsyncStorage from '@react-native-async-storage/async-storage';
import { isRunningInExpoGo } from 'expo';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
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
  /** False when health sync is partial and steps reading is off. */
  healthStepsConnected: boolean;
  /** Android Health Connect background-read permission. Null on iOS (no separate permission exists). */
  healthBackgroundPermission: boolean | null;
  /** Android background-read feature availability. Null when not applicable or unknown. */
  healthBackgroundFeatureAvailable: boolean | null;
  lastCheckAt: string | null;
  lastSteps: number | null;
}

/**
 * Config writes are serialized and stamped with an epoch. Turning
 * Background Steps off and deleting account data each start a new
 * epoch, so work that began before them (an enable still registering,
 * a check still reading health, a launch sync) can never write the
 * old enabled config back over the off or deleted state. The later
 * explicit tap always wins, on Android and iOS alike.
 */
let configEpoch = 0;
// A headless start has no active UI account yet and uses its persisted
// owner. Once the signed-in account is known, old wakes are invalidated.
let foregroundOwnerKnown = false;
let foregroundOwner: string | undefined;
export function setBackgroundStepsAccount(accountId?: string): void {
  if (foregroundOwnerKnown && foregroundOwner === accountId) return;
  foregroundOwnerKnown = true;
  foregroundOwner = accountId;
  configEpoch += 1;
}
function validGoal(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && Number.isSafeInteger(Math.round(value)) ? Math.max(1, Math.round(value)) : 8000;
}
let configQueue: Promise<unknown> = Promise.resolve();

function enqueueConfig<T>(work: () => Promise<T>): Promise<T> {
  const run = configQueue.catch(() => undefined).then(work);
  configQueue = run.catch(() => undefined);
  return run;
}

type ConfigRead = { config: BackgroundStepsConfig; legacy: boolean };
const defaultConfig = (): ConfigRead => ({ legacy: false, config: { enabled: false, goal: 8000 } });

async function readConfigRaw(): Promise<ConfigRead> {
  // A bridge/storage failure is neither a missing key nor invalid JSON.
  // It must reject: merging a goal or a completed step check into empty
  // defaults here silently erased an existing user's enabled opt-in.
  const raw = await AsyncStorage.getItem(CONFIG_KEY);
  if (raw) {
    try {
      const saved = JSON.parse(raw) as Partial<BackgroundStepsConfig>;
      return {
        legacy: false,
        config: {
          enabled: saved.enabled === true,
          goal: validGoal(saved.goal),
          accountId: typeof saved.accountId === 'string' && saved.accountId ? saved.accountId : undefined,
          lastCheckAt: saved.lastCheckAt,
          lastSteps: typeof saved.lastSteps === 'number' && Number.isFinite(saved.lastSteps) && saved.lastSteps >= 0 ? saved.lastSteps : null,
        },
      };
    } catch { return defaultConfig(); }
  }
  // Migrate the Android-only config written by earlier builds. It was
  // only written on explicit enable, so it means enabled.
  const legacy = await AsyncStorage.getItem(LEGACY_ANDROID_CONFIG_KEY);
  if (legacy) {
    try {
      const saved = JSON.parse(legacy) as { goal?: number; accountId?: string };
      return {
        legacy: true,
        config: {
          enabled: true,
          goal: validGoal(saved.goal),
          accountId: typeof saved.accountId === 'string' && saved.accountId ? saved.accountId : undefined,
        },
      };
    } catch { return defaultConfig(); }
  }
  return defaultConfig();
}

async function readConfig(): Promise<BackgroundStepsConfig> {
  const epoch = configEpoch;
  const { config, legacy } = await readConfigRaw();
  if (legacy) {
    // Persist the migration through the same queue and epoch guard,
    // so a delete that lands first is never undone by this read.
    void enqueueConfig(async () => {
      if (epoch !== configEpoch) return;
      const current = await readConfigRaw();
      if (current.legacy && epoch === configEpoch) {
        await AsyncStorage.setItem(CONFIG_KEY, JSON.stringify(current.config)).catch(() => undefined);
      }
    }).catch(() => undefined);
  }
  return config;
}

async function writeConfig(
  patch: Partial<BackgroundStepsConfig>,
  epoch: number = configEpoch,
): Promise<BackgroundStepsConfig> {
  return enqueueConfig(async () => {
    // Turning off is intentionally device-wide and supplies a full disabled
    // patch, even if the stored state cannot be read. Other operations merge
    // and must never treat a failed read as an empty configuration.
    const { config } = await readConfigRaw().catch(error => {
      if (patch.enabled === false) return defaultConfig();
      throw error;
    });
    if (epoch !== configEpoch) return config;
    const next = { ...config, ...patch };
    if (next.accountId !== config.accountId) {
      // The registered task is device-wide, but its step history is not.
      // Reset it in the same serialized write that transfers ownership.
      delete next.lastCheckAt;
      next.lastSteps = null;
    }
    await AsyncStorage.setItem(CONFIG_KEY, JSON.stringify(next));
    return next;
  });
}

function configStillCurrent(epoch: number): boolean {
  return epoch === configEpoch;
}

/**
 * One background check: read today's steps and post a deduped milestone.
 * Concurrent wakes (observer event + foreground sync) share one run.
 */
let wakeInFlight: { epoch: number; day: string; promise: Promise<string | null> } | null = null;
export function runBackgroundStepCheck(): Promise<string | null> {
  const epoch = configEpoch;
  const day = localDate();
  if (wakeInFlight?.epoch === epoch && wakeInFlight.day === day) return wakeInFlight.promise;
  const current = () => configStillCurrent(epoch) && localDate() === day;
  const promise = (async () => {
    const config = await readConfig();
    if (!config.enabled || !current()) return null;
    if (foregroundOwnerKnown && foregroundOwner !== config.accountId) return null;
    const health = await getHealthStatus(config.accountId, { stepsOnly: true }).catch(() => null);
    if (!current() || !health || health.available === false) return null;
    if (!health.enabled || health.missing?.includes('steps reading')) {
      await pauseBackgroundStepsMechanism(epoch);
      return null;
    }
    const summary = Platform.OS === 'android'
      ? await readHealthConnectSummary(day, config.accountId, { stepsOnly: true })
      : await readHealthSummary(day, config.accountId, { stepsOnly: true });
    // Off, logout, owner switch or a local date change during the native
    // read wins. Never consume the next day’s notification with yesterday’s steps.
    if (!current()) return null;
    const milestone = await checkStepMilestones(summary.steps, config.goal, config.accountId, current);
    if (!current()) return null;
    await writeConfig(
      { lastCheckAt: new Date().toISOString(), lastSteps: summary.steps },
      epoch,
    ).catch(() => undefined);
    return current() ? milestone : null;
  })();
  wakeInFlight = { epoch, day, promise };
  const clear = () => { if (wakeInFlight?.promise === promise) wakeInFlight = null; };
  void promise.then(clear, clear);
  return promise;
}

// ---------------------------------------------------------------- Android

let androidTaskDefined = false;
let androidQueue: Promise<unknown> = Promise.resolve();

// WorkManager has one device-wide task identifier. Serialize native
// setup, teardown and their config writes so stale unregistration cannot
// overtake a newer enable (including an account change).
function enqueueAndroid<T>(work: () => Promise<T>): Promise<T> {
  const run = androidQueue.catch(() => undefined).then(work);
  androidQueue = run;
  return run;
}

function ensureAndroidTaskDefined(): boolean {
  if (Platform.OS !== 'android' || isRunningInExpoGo()) return false;
  if (androidTaskDefined) return true;
  try {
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
    androidTaskDefined = true;
    return true;
  } catch {
    androidTaskDefined = false;
    return false; // older APK without the native module; foreground checks still work
  }
}

async function registerAndroidTask(): Promise<void> {
  if (!ensureAndroidTaskDefined()) {
    throw new Error('This build does not include the background task module. A new APK or IPA is needed. Until then, steps are checked when the app opens.');
  }
  const status = await BackgroundTask.getStatusAsync();
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) {
    throw new Error('Background tasks are not available on this phone. Steps are checked when the app opens.');
  }
  await ensureNotificationChannels();
  // Re-registering replaces the previous periodic work, so calling this
  // on every launch/account change keeps goal and account fresh and
  // restores the task if the OS dropped it.
  await BackgroundTask.registerTaskAsync(ANDROID_STEP_TASK, { minimumInterval: BACKGROUND_STEP_INTERVAL_MINUTES });
}

async function androidTaskRegistered(): Promise<boolean> {
  if (Platform.OS !== 'android' || isRunningInExpoGo()) return false;
  try {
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
function enqueueIos<T>(work: (module: HealthKitModule) => Promise<T>, shouldLoad?: () => Promise<boolean>): Promise<T | null> {
  const run = iosQueue.catch(() => undefined).then(async () => {
    if (shouldLoad && !await shouldLoad()) return null;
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
  const epoch = configEpoch;
  return enqueueIos(async module => {
    if (iosSubscription || !configStillCurrent(epoch)) return;
    subscribeIos(module);
  }, async () => {
    // Most installs have not enabled background steps. Check the stored
    // opt-in before loading HealthKit solely to create its observer.
    if (iosSubscription || !configStillCurrent(epoch)) return false;
    const config = await readConfig();
    return config.enabled && configStillCurrent(epoch);
  }).then(() => undefined).catch(() => undefined);
}

// Task definition and the iOS subscription must exist from module load,
// including headless/background starts where no screen ever mounts.
// app/_layout.tsx imports this module for exactly that side effect.
if (Platform.OS === 'android' && !isRunningInExpoGo()) ensureAndroidTaskDefined();
if (Platform.OS === 'ios') void ensureIosSubscription();

// ------------------------------------------------------------------- API

/**
 * Enables closed-app step notifications from an explicit Settings tap:
 * notification permission, health connection, then the platform
 * background mechanism. Throws a user-readable English message when a
 * step cannot complete.
 */
export async function enableBackgroundSteps(goal: number, accountId?: string): Promise<string> {
  setBackgroundStepsAccount(accountId);
  goal = validGoal(goal);
  const epoch = configEpoch;
  if (Platform.OS === 'web') throw new Error('Background Steps works in the iOS and Android app.');
  const permission = await requestNotificationPermission();
  if (!configStillCurrent(epoch)) return 'Background Steps is off.';
  if (!permission) {
    throw new Error('Notification permission was not granted. Allow Oakawol notifications in phone Settings, then try again.');
  }
  const health = await getHealthStatus(accountId, { stepsOnly: true });
  if (!configStillCurrent(epoch)) return 'Background Steps is off.';
  if (!health.enabled) {
    throw new Error(Platform.OS === 'android'
      ? 'Connect Health Connect first.'
      : 'Connect Apple Health first.');
  }
  if (health.missing?.includes('steps reading')) {
    throw new Error('Steps reading is off in Health Connect. Open Manage permissions and allow steps, then try again.');
  }

  if (Platform.OS === 'android') {
    const background = await getHealthConnectBackgroundStatus();
    if (!configStillCurrent(epoch)) return 'Background Steps is off.';
    if (background.featureAvailable === false) {
      throw new Error('Background read is unavailable in this Health Connect version.');
    }
    const granted = await requestHealthConnectBackgroundAccess();
    if (!configStillCurrent(epoch)) return 'Background Steps is off.';
    if (!granted) {
      throw new Error('Allow background read in Health Connect, then try again.');
    }
    const result = await enqueueAndroid(async () => {
      if (!configStillCurrent(epoch)) return 'Background Steps is off.';
      const previous = await readConfig();
      if (!configStillCurrent(epoch)) return 'Background Steps is off.';
      await registerAndroidTask();
      if (!configStillCurrent(epoch)) {
        // Off or delete landed while registering. Roll back here, before
        // the newer operation reaches the same native task.
        await unregisterAndroidTask();
        return 'Background Steps is off.';
      }
      try {
        const written = await writeConfig({ enabled: true, goal, accountId }, epoch);
        if (!written.enabled || !configStillCurrent(epoch)) {
          await unregisterAndroidTask();
          return 'Background Steps is off.';
        }
      } catch (error) {
        if (!previous.enabled) await unregisterAndroidTask();
        throw error;
      }
      return 'Background Steps is on.';
    });
    if (result === 'Background Steps is on.') void runBackgroundStepCheck().catch(() => undefined);
    return result;
  }

  // iOS
  const result = await enqueueIos(async module => {
    if (!configStillCurrent(epoch)) return 'stale' as const;
    // OTA JS can land on an older IPA whose native module predates
    // background delivery; fail with a clear message, not a TypeError.
    if (typeof module.configureBackgroundTypes !== 'function'
      || typeof module.enableBackgroundDelivery !== 'function'
      || typeof module.subscribeToChanges !== 'function') {
      throw new Error('This build cannot wake for Apple Health steps. A new IPA is needed.');
    }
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
      throw new Error('Apple Health background delivery could not turn on. A new IPA is needed.');
    }
    if (!configStillCurrent(epoch)) {
      await module.clearBackgroundTypes().catch(() => false);
      await module.disableBackgroundDelivery(STEP_TYPE).catch(() => false);
      return 'stale' as const;
    }
    subscribeIos(module);
    const subscription = iosSubscription as { remove: () => void } | null;
    try {
      const written = await writeConfig({ enabled: true, goal, accountId }, epoch);
      if (!written.enabled || !configStillCurrent(epoch)) {
        subscription?.remove();
        if (iosSubscription === subscription) iosSubscription = null;
        await module.clearBackgroundTypes().catch(() => false);
        await module.disableBackgroundDelivery(STEP_TYPE).catch(() => false);
        return 'stale' as const;
      }
    } catch (error) {
      subscription?.remove();
      iosSubscription = null;
      await module.clearBackgroundTypes().catch(() => false);
      await module.disableBackgroundDelivery(STEP_TYPE).catch(() => false);
      throw error;
    }
    return true;
  });
  if (result === 'stale') return 'Background Steps is off.';
  if (!result) {
    throw new Error('Apple Health is unavailable in this build.');
  }
  void runBackgroundStepCheck().catch(() => undefined);
  return 'Background Steps is on.';
}

export async function disableBackgroundSteps(): Promise<string> {
  // New epoch first, before any await, so in flight work loses even
  // when its write reaches the queue after this one.
  const epoch = ++configEpoch;
  const configWrite = writeConfig(
    { enabled: false, accountId: undefined, lastCheckAt: undefined, lastSteps: null },
    epoch,
  );
  // Reserve the iOS observer queue before waiting for storage. A later
  // Enable can complete its permissions immediately and must never
  // enqueue native setup ahead of this earlier teardown.
  const iosDisable = Platform.OS === 'ios' ? enqueueIos(async module => {
    await configWrite;
    if (!configStillCurrent(epoch)) return;
    iosSubscription?.remove();
    iosSubscription = null;
    await module.clearBackgroundTypes().catch(() => false);
    await module.disableBackgroundDelivery(STEP_TYPE).catch(() => false);
  }).catch(() => undefined) : null;
  const androidDisable = Platform.OS === 'android' ? enqueueAndroid(async () => {
    await configWrite;
    if (!configStillCurrent(epoch)) return;
    await unregisterAndroidTask();
  }) : null;
  // Attach all rejection handlers at once; on a failed storage write
  // Android teardown also rejects and must not become unhandled.
  await Promise.all([configWrite, androidDisable, iosDisable]);
  return 'Background Steps is off.';
}

/**
 * Launch/account/goal sync without any permission prompt. If the user
 * already enabled background steps, refresh the stored goal/account
 * and re-register the platform mechanism so it survives OS cleanup,
 * app updates and account switches.
 */
async function unregisterAndroidTask(): Promise<void> {
  if (Platform.OS !== 'android' || isRunningInExpoGo()) return;
  try {
    await BackgroundTask.unregisterTaskAsync(ANDROID_STEP_TASK);
  } catch { /* already unregistered */ }
}

async function pauseBackgroundStepsMechanism(
  epoch: number = configEpoch,
  disableDelivery = false,
  current: () => boolean = () => configStillCurrent(epoch),
): Promise<void> {
  if (Platform.OS === 'android') {
    await enqueueAndroid(async () => {
      if (!current()) return;
      await unregisterAndroidTask();
    });
  }
  if (Platform.OS === 'ios') {
    await enqueueIos(async module => {
      if (!current()) return;
      iosSubscription?.remove();
      iosSubscription = null;
      await module.clearBackgroundTypes().catch(() => false);
      if (disableDelivery) await module.disableBackgroundDelivery(STEP_TYPE).catch(() => false);
    }).catch(() => undefined);
  }
}

let backgroundSyncGeneration = 0;
let pendingGoalWrites = 0;

let syncFlight: { epoch: number; goal: number; accountId?: string; promise: Promise<void> } | null = null;

export function syncBackgroundSteps(goal: number, accountId?: string): Promise<void> {
  setBackgroundStepsAccount(accountId);
  goal = validGoal(goal);
  const epoch = configEpoch;
  if (syncFlight?.epoch === epoch && syncFlight.goal === goal && syncFlight.accountId === accountId) return syncFlight.promise;
  const promise = syncBackgroundStepsOnce(goal, accountId, epoch);
  const entry = { epoch, goal, accountId, promise };
  syncFlight = entry;
  const clear = () => { if (syncFlight === entry) syncFlight = null; };
  void promise.then(clear, clear);
  return promise;
}

async function syncBackgroundStepsOnce(goal: number, accountId: string | undefined, epoch: number): Promise<void> {
  const generation = ++backgroundSyncGeneration;
  const current = () => configStillCurrent(epoch) && backgroundSyncGeneration === generation;
  const priorGoalWritePending = pendingGoalWrites > 0;
  if (Platform.OS === 'web') return;
  try {
    const config = await readConfig();
    if (!config.enabled || !current()) return;
    // Background steps belong to the account that turned them on. A logout
    // or account switch must not inherit the opt-in, goal or step history.
    if (config.accountId !== accountId) {
      await pauseBackgroundStepsMechanism(epoch, false, current);
      return;
    }
    const health = await getHealthStatus(accountId, { stepsOnly: true }).catch(() => null);
    if (!current()) return;
    // An unavailable native bridge does not prove that the saved user
    // opted out. Keep (or restore) the OS wake so it can retry.
    if (health && health.available !== false && (!health.enabled || health.missing?.includes('steps reading'))) {
      await pauseBackgroundStepsMechanism(epoch, false, current);
      return;
    }
    if (config.goal !== goal || priorGoalWritePending) {
      // A slower health read from an earlier goal must not overwrite a
      // newer tap. If an old native write already started, re-read in
      // the same config queue even when the goal matches the earlier
      // read, so a quick change back to the original goal still wins.
      pendingGoalWrites += 1;
      try {
        await enqueueConfig(async () => {
          const { config: latest } = await readConfigRaw();
          if (!current() || !latest.enabled || latest.accountId !== accountId || latest.goal === goal) return;
          await AsyncStorage.setItem(CONFIG_KEY, JSON.stringify({ ...latest, goal }));
        });
      } finally {
        pendingGoalWrites -= 1;
      }
    }
    if (!current()) return;
    if (Platform.OS === 'android') {
      await enqueueAndroid(async () => {
        if (!current() || await androidTaskRegistered() || !current()) return;
        await registerAndroidTask().catch(() => undefined);
        if (!configStillCurrent(epoch)) {
          // A newer owner with an enabled config uses this same task and
          // interval. Do not unregister their freshly restored task.
          const latest = await readConfig();
          if (!latest.enabled || (foregroundOwnerKnown && foregroundOwner !== latest.accountId)) {
            await unregisterAndroidTask();
          }
        }
      });
    } else if (Platform.OS === 'ios' && !iosSubscription) {
      // No live subscription (first enable happened in an older build,
      // or the module-load subscribe raced): re-configure natively,
      // then subscribe so any queued wake event still flushes.
      await enqueueIos(async module => {
        if (iosSubscription || !current()) return;
        await module.configureBackgroundTypes([STEP_TYPE], module.UpdateFrequency.hourly);
        if (!current()) {
          await module.clearBackgroundTypes().catch(() => false);
          return;
        }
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
    getHealthStatus(accountId, { stepsOnly: true }).catch(() => null),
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
  const ownConfig = config.accountId === accountId;
  return {
    platform: Platform.OS,
    supported: Platform.OS === 'ios' || Platform.OS === 'android',
    enabled: ownConfig && config.enabled && registered,
    registered,
    notificationPermission,
    healthConnected: health?.enabled ?? false,
    healthStepsConnected: Boolean(health?.enabled && !health.missing?.includes('steps reading')),
    healthBackgroundPermission,
    healthBackgroundFeatureAvailable,
    lastCheckAt: ownConfig ? config.lastCheckAt ?? null : null,
    lastSteps: ownConfig ? config.lastSteps ?? null : null,
  };
}

/**
 * Pause only. The saved opt in stays so reconnecting health can resume
 * through the normal sync path without asking again.
 */
export async function pauseBackgroundSteps(accountId?: string): Promise<void> {
  if (foregroundOwnerKnown && foregroundOwner !== accountId) return;
  const epoch = ++configEpoch;
  const config = await readConfig();
  if (!configStillCurrent(epoch) || config.accountId !== accountId) return;
  await pauseBackgroundStepsMechanism(epoch);
}

/**
 * Account delete cleanup. Removes the config and the legacy config and
 * every saved step milestone day for this account and stops the wake
 * mechanism so nothing fires for a deleted account.
 */
export async function deleteBackgroundStepsData(accountId?: string): Promise<void> {
  // New epoch first, before any await, so an in flight enable, check
  // or sync can never recreate the config after the delete below.
  const epoch = ++configEpoch;
  // Retry once when storage is temporarily unavailable. An unverified
  // configuration may belong to a different account, so never remove it
  // as part of an account-specific delete. Stop wakes for the current
  // deleting owner even when its stored configuration cannot be read.
  const config = await readConfig().catch(() => readConfig().catch(() => null));
  const ownConfig = !accountId ? !config?.accountId : config?.accountId === accountId;
  if (ownConfig || (!config && foregroundOwnerKnown && foregroundOwner === accountId)) await pauseBackgroundStepsMechanism(epoch, ownConfig).catch(() => undefined);
  const keys = ownConfig ? [CONFIG_KEY, LEGACY_ANDROID_CONFIG_KEY] : [];
  if (accountId) {
    const prefix = `@oakawol/step-milestones/${accountId}/`;
    const all = await AsyncStorage.getAllKeys().catch(() => [] as string[]);
    for (const key of all) if (key.startsWith(prefix)) keys.push(key);
  }
  // Removal rides the same queue as writes. A write queued before the
  // delete lands first and is then removed, and a stale write queued
  // after it is dropped by the epoch guard.
  await enqueueConfig(async () => {
    let keysToRemove = keys;
    if (epoch !== configEpoch && ownConfig) {
      // A newer explicit enable after the delete owns the config now.
      // Preserve config keys whether it belongs to the same or another
      // account, and still remove milestone keys if reading config fails.
      const current = await readConfigRaw().catch(() => null);
      if (!current || current.config.enabled) {
        keysToRemove = keys.filter(key => key !== CONFIG_KEY && key !== LEGACY_ANDROID_CONFIG_KEY);
      }
    }
    if (keysToRemove.length) await AsyncStorage.multiRemove(keysToRemove).catch(() => undefined);
  }).catch(() => undefined);
}

/**
 * Resume after health reconnect using the saved goal and account. A
 * paused opt in comes back without another Settings tap.
 */
export async function resumeBackgroundSteps(accountId?: string): Promise<void> {
  if (foregroundOwnerKnown && foregroundOwner !== accountId) return;
  const epoch = configEpoch;
  const config = await readConfig().catch(() => null);
  if (!config?.enabled || config.accountId !== accountId || !configStillCurrent(epoch)) return;
  await syncBackgroundSteps(config.goal, config.accountId);
}
