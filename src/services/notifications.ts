import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { sha256 } from '../../shared/sha256';
import { parseReminderPromptState, type ReminderPromptState } from '../../shared/reminderPrompt';
import { reminderPlan } from '../../shared/appSettingsLogic';
import type { AppSettingsState } from '../../shared/types';
import { installSharedNotificationHandler } from './chatNotifications';

export type ReminderScheduleSettings = Pick<AppSettingsState, 'wakingTime' | 'sleepingTime' | 'reminderFrequency'>;
const DEFAULT_SCHEDULE: ReminderScheduleSettings = { wakingTime: '8:00 AM', sleepingTime: '11:00 PM', reminderFrequency: 3 };

export interface ReminderSettings {
  enabled: boolean; supported: boolean;
  permission: 'granted' | 'denied' | 'undetermined' | 'unsupported';
  scheduledCount: number;
}
type Notifications = typeof import('expo-notifications');
const PREFIX = 'reshape.reminder.v1.';
const CHANNEL = 'reshape-reminders';
const planFor = (settings?: ReminderScheduleSettings) => reminderPlan(settings?.wakingTime ?? DEFAULT_SCHEDULE.wakingTime, settings?.reminderFrequency ?? DEFAULT_SCHEDULE.reminderFrequency, settings?.sleepingTime ?? DEFAULT_SCHEDULE.sleepingTime);
const scope = (accountId?: string) => sha256(accountId || 'guest').slice(0, 24);
const settingsKey = (accountId?: string) => `@reshape/reminders/${scope(accountId)}/v1`;
const promptKey = (accountId?: string) => `@oakawol/reminder-prompt/${scope(accountId)}/v1`;
const accountPrefix = (accountId?: string) => `${PREFIX}${scope(accountId)}.`;
let queue: Promise<unknown> = Promise.resolve();
let loaded: Promise<Notifications> | undefined;
let activeReminderOwner: string | undefined;
let reminderOwnerKnown = false;
let ownerGeneration = 0;
function ownerGuard(accountId?: string): () => boolean {
  const generation = ownerGeneration;
  return () => generation === ownerGeneration && (!reminderOwnerKnown || activeReminderOwner === accountId);
}
function assertReminderOwner(current: () => boolean): void {
  if (!current()) throw new Error('Your account changed. Please try again.');
}
function inOrder<T>(operation: () => Promise<T>): Promise<T> {
  const next = queue.catch(() => undefined).then(operation);
  queue = next; return next;
}
// Waking time and frequency wheels can fire many reschedules in a row.
// They coalesce into one cancel and schedule pass with the latest
// values after a short quiet window. The settings themselves are
// already saved by the caller, and launch activation restores them,
// so a kill inside the window loses nothing.
const RESCHEDULE_DEBOUNCE_MS = 400;
interface PendingReschedule {
  timer: ReturnType<typeof setTimeout>;
  accountId?: string;
  settings: ReminderScheduleSettings;
  promise: Promise<ReminderSettings>;
  resolve: (value: ReminderSettings | PromiseLike<ReminderSettings>) => void;
  reject: (reason?: unknown) => void;
}
let pendingReschedule: PendingReschedule | null = null;
/** An explicit toggle or account activation supersedes a queued reschedule. */
function supersedePendingReschedule(result: Promise<ReminderSettings>): void {
  if (!pendingReschedule) return;
  clearTimeout(pendingReschedule.timer);
  const pending = pendingReschedule;
  pendingReschedule = null;
  if (reminderOwnerKnown && pending.accountId !== activeReminderOwner) pending.reject(new Error('Your account changed. Please try again.'));
  else pending.resolve(result);
}
async function notifications(): Promise<Notifications> {
  if (Platform.OS === 'web') throw new Error('Local reminders are available in the iOS or Android app.');
  loaded ??= import('expo-notifications').then(module => {
    installSharedNotificationHandler(module);
    return module;
  }).catch(error => { loaded = undefined; throw error; });
  return loaded;
}
function permissionState(module: Notifications, permission: Awaited<ReturnType<Notifications['getPermissionsAsync']>>): ReminderSettings['permission'] {
  if (Platform.OS === 'ios') {
    const status = permission.ios?.status;
    if (status === module.IosAuthorizationStatus.AUTHORIZED || status === module.IosAuthorizationStatus.PROVISIONAL || status === module.IosAuthorizationStatus.EPHEMERAL) return 'granted';
    if (status === module.IosAuthorizationStatus.DENIED) return 'denied';
  }
  return permission.granted ? 'granted' : permission.status === 'denied' ? 'denied' : 'undetermined';
}
type SavedNotification = Awaited<ReturnType<Notifications['getAllScheduledNotificationsAsync']>>[number];
type PlannedReminder = ReturnType<typeof planFor>[number];

function matchesDailyTrigger(trigger: SavedNotification['trigger'], reminder: PlannedReminder): boolean {
  if (!trigger || typeof trigger !== 'object') return false;
  // The Expo union also includes one-off and channel-only triggers.
  const value = trigger as unknown as Record<string, unknown>;
  if (value.type === 'daily') return value.hour === reminder.hour && value.minute === reminder.minute;
  if (value.type !== 'calendar' || value.repeats !== true) return false;
  const components = value.dateComponents && typeof value.dateComponents === 'object'
    ? value.dateComponents as Record<string, unknown> : value;
  if (components.hour !== reminder.hour || components.minute !== reminder.minute) return false;
  // iOS represents a DAILY input as a recurring calendar trigger.
  // A weekly, monthly, or one-time notification is not the right plan.
  return components.year == null && components.month == null && components.day == null
    && components.weekday == null && components.weekdayOrdinal == null && components.weekOfMonth == null
    && components.weekOfYear == null && (components.second == null || components.second === 0);
}
function matchesPlan(own: SavedNotification[], plan: PlannedReminder[], prefix: string): boolean {
  return own.length === plan.length && plan.every(reminder => {
    const identifier = `${prefix}${reminder.key}`;
    return own.some(item => item.identifier === identifier && matchesDailyTrigger(item.trigger, reminder));
  });
}
async function readSettings(accountId?: string, settings?: ReminderScheduleSettings): Promise<ReminderSettings> {
  if (Platform.OS === 'web') return { enabled: false, supported: false, permission: 'unsupported', scheduledCount: 0 };
  const module = await notifications();
  const [permission, pending, optedIn] = await Promise.all([module.getPermissionsAsync(), module.getAllScheduledNotificationsAsync(), AsyncStorage.getItem(settingsKey(accountId))]);
  const prefix = accountPrefix(accountId);
  const own = pending.filter(item => item.identifier.startsWith(prefix));
  const state = permissionState(module, permission);
  const plan = planFor(settings);
  // A zero length plan schedules nothing, so it can never read as on.
  // Zero scheduled matching a zero plan used to report enabled with
  // no reminder ever coming. The device opt in stays saved, so a
  // waking time that fits again restores the schedule on reschedule.
  return { enabled: optedIn === 'true' && plan.length > 0 && matchesPlan(own, plan, prefix) && state === 'granted', supported: true, permission: state, scheduledCount: own.length };
}
/** Reads existing permission; never opens the system permission prompt. */
export async function getReminderSettings(accountId?: string, settings?: ReminderScheduleSettings): Promise<ReminderSettings> {
  // A coalesced reschedule is real pending work: reading before it
  // lands would report the old schedule against the new plan.
  const current = ownerGuard(accountId);
  for (;;) {
    while (pendingReschedule) await pendingReschedule.promise.catch(() => undefined);
    const observedQueue = queue;
    await observedQueue.catch(() => undefined);
    assertReminderOwner(current);
    if (observedQueue !== queue || pendingReschedule) continue;
    const snapshot = await readSettings(accountId, settings);
    assertReminderOwner(current);
    // A toggle can finish while a native read still holds the earlier
    // list/opt-in. Re-read after that write instead of syncing a stale
    // enabled flag back into the profile from Settings.
    if (observedQueue === queue && !pendingReschedule) return snapshot;
  }
}
export async function getReminderPromptState(accountId?: string): Promise<ReminderPromptState | null> {
  return parseReminderPromptState(await AsyncStorage.getItem(promptKey(accountId)));
}
export async function saveReminderPromptState(state: ReminderPromptState, accountId?: string): Promise<void> {
  await AsyncStorage.setItem(promptKey(accountId), JSON.stringify(state));
}
async function cancelOwned(module: Notifications, accountId?: string, allAccounts = false): Promise<void> {
  const pending = await module.getAllScheduledNotificationsAsync();
  const prefix = allAccounts ? PREFIX : accountPrefix(accountId);
  for (const item of pending) {
    if (item.identifier.startsWith(prefix)) await module.cancelScheduledNotificationAsync(item.identifier);
  }
}
async function schedule(module: Notifications, accountId: string | undefined, settings: ReminderScheduleSettings | undefined, current: () => boolean): Promise<void> {
  assertReminderOwner(current);
  if (Platform.OS === 'android') await module.setNotificationChannelAsync(CHANNEL, {
    name: 'Meals and hydration', importance: module.AndroidImportance.DEFAULT, sound: null,
  });
  const prefix = accountPrefix(accountId);
  for (const reminder of planFor(settings)) {
    assertReminderOwner(current);
    await module.scheduleNotificationAsync({
      identifier: `${prefix}${reminder.key}`,
      content: { title: reminder.title, body: reminder.body, sound: false, categoryIdentifier: 'oakawol-health', data: { url: reminder.url, reshapeReminder: true } },
      trigger: { type: module.SchedulableTriggerInputTypes.DAILY, hour: reminder.hour, minute: reminder.minute, ...(Platform.OS === 'android' ? { channelId: CHANNEL } : {}) },
    });
    assertReminderOwner(current);
  }
}
/** Reconcile on launch without cancelling an already correct schedule. */
async function reconcileSchedule(module: Notifications, accountId: string | undefined, settings: ReminderScheduleSettings | undefined, current: () => boolean): Promise<void> {
  assertReminderOwner(current);
  const pending = await module.getAllScheduledNotificationsAsync();
  assertReminderOwner(current);
  const prefix = accountPrefix(accountId);
  const own = pending.filter(item => item.identifier.startsWith(prefix));
  for (const item of pending) {
    assertReminderOwner(current);
    if (item.identifier.startsWith(PREFIX) && !item.identifier.startsWith(prefix)) {
      await module.cancelScheduledNotificationAsync(item.identifier);
    }
  }
  assertReminderOwner(current);
  if (matchesPlan(own, planFor(settings), prefix)) return;
  for (const item of own) {
    assertReminderOwner(current);
    await module.cancelScheduledNotificationAsync(item.identifier);
  }
  await schedule(module, accountId, settings, current);
}
/** Called only from the explicit reminders toggle. Permission is requested here. */
export function setRemindersEnabled(enabled: boolean, accountId?: string, settings?: ReminderScheduleSettings): Promise<ReminderSettings> {
  const current = ownerGuard(accountId);
  if (!current()) return Promise.reject(new Error('Your account changed. Please try again.'));
  const result = inOrder(async () => {
    if (enabled) assertReminderOwner(current);
    if (Platform.OS === 'web') {
      if (enabled) throw new Error('Enable reminders in the iOS or Android app.');
      return readSettings(accountId, settings);
    }
    const module = await notifications();
    if (!enabled) {
      await cancelOwned(module, accountId);
      await AsyncStorage.setItem(settingsKey(accountId), 'false');
      return readSettings(accountId, settings);
    }
    // Turning on with no time that fits would schedule nothing and
    // still claim reminders are on. Say so before asking permission.
    if (planFor(settings).length === 0) {
      throw new Error('No reminder time fits in your day. Change your waking time first.');
    }
    if (Platform.OS === 'android') await module.setNotificationChannelAsync(CHANNEL, { name: 'Meals and hydration', importance: module.AndroidImportance.DEFAULT, sound: null });
    assertReminderOwner(current);
    let permission = await module.getPermissionsAsync();
    assertReminderOwner(current);
    if (permissionState(module, permission) !== 'granted') permission = await module.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: false } });
    assertReminderOwner(current);
    if (permissionState(module, permission) !== 'granted') throw new Error('Allow notifications in device Settings to receive meal and water reminders.');
    try {
      // A shared device only schedules reminders for the currently selected account.
      await reconcileSchedule(module, accountId, settings, current);
      assertReminderOwner(current);
      await AsyncStorage.setItem(settingsKey(accountId), 'true');
    } catch {
      await cancelOwned(module, accountId).catch(() => undefined);
      assertReminderOwner(current);
      await AsyncStorage.setItem(settingsKey(accountId), 'false').catch(() => undefined);
      throw new Error('Could not schedule all reminders. Please try enabling reminders again.');
    }
    return readSettings(accountId, settings);
  });
  supersedePendingReschedule(result);
  return result;
}
/** Reschedule an existing opt in after waking time or frequency changes. */
export function rescheduleReminders(accountId: string | undefined, settings: ReminderScheduleSettings): Promise<ReminderSettings> {
  if (!ownerGuard(accountId)()) return Promise.reject(new Error('Your account changed. Please try again.'));
  const flush = () => {
    const pending = pendingReschedule;
    if (!pending) return;
    pendingReschedule = null;
    activateReminderAccountNow(pending.accountId, pending.settings).then(pending.resolve, pending.reject);
  };
  if (pendingReschedule) {
    // Latest values win and every coalesced caller settles with the
    // single pass that actually runs.
    pendingReschedule.accountId = accountId;
    pendingReschedule.settings = settings;
    clearTimeout(pendingReschedule.timer);
    pendingReschedule.timer = setTimeout(flush, RESCHEDULE_DEBOUNCE_MS);
    return pendingReschedule.promise;
  }
  let resolve!: PendingReschedule['resolve'];
  let reject!: PendingReschedule['reject'];
  const promise = new Promise<ReminderSettings>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  pendingReschedule = {
    timer: setTimeout(flush, RESCHEDULE_DEBOUNCE_MS),
    accountId,
    settings,
    promise,
    resolve,
    reject,
  };
  return promise;
}
function activateReminderAccountNow(accountId?: string, settings?: ReminderScheduleSettings): Promise<ReminderSettings> {
  const current = ownerGuard(accountId);
  return inOrder(async () => {
    assertReminderOwner(current);
    if (Platform.OS === 'web') return readSettings(accountId, settings);
    const module = await notifications();
    const optedIn = await AsyncStorage.getItem(settingsKey(accountId)) === 'true';
    const permission = permissionState(module, await module.getPermissionsAsync());
    assertReminderOwner(current);
    if (optedIn && permission === 'granted') {
      try { await reconcileSchedule(module, accountId, settings, current); } catch {
        await cancelOwned(module, accountId).catch(() => undefined);
        assertReminderOwner(current);
        throw new Error('Your reminders could not be restored. Toggle reminders on again in Profile.');
      }
    } else {
      await cancelOwned(module, accountId, true);
    }
    return readSettings(accountId, settings);
  });
}
/** Restore an existing opt-in on account switch or launch, without prompting. */
export function activateReminderAccount(accountId?: string, settings?: ReminderScheduleSettings): Promise<ReminderSettings> {
  // Stamp the switch at call time, not when its native work can finally
  // get past an older account's system permission request.
  if (!reminderOwnerKnown || activeReminderOwner !== accountId) {
    reminderOwnerKnown = true;
    activeReminderOwner = accountId;
    ownerGeneration += 1;
  }
  const result = activateReminderAccountNow(accountId, settings);
  supersedePendingReschedule(result);
  return result;
}
