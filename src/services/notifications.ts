import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { sha256 } from '../../shared/sha256';
import { parseReminderPromptState, type ReminderPromptState } from '../../shared/reminderPrompt';

export interface ReminderSettings {
  enabled: boolean; supported: boolean;
  permission: 'granted' | 'denied' | 'undetermined' | 'unsupported';
  scheduledCount: number;
}
type Notifications = typeof import('expo-notifications');
const PREFIX = 'reshape.reminder.v1.';
const CHANNEL = 'reshape-reminders';
const REMINDERS = [
  { key: 'breakfast', hour: 8, title: 'A fresh start', body: 'Take a moment to log your breakfast.', url: '/log' },
  { key: 'lunch', hour: 13, title: 'Your midday check-in', body: 'Remember to log your lunch.', url: '/log' },
  { key: 'dinner', hour: 20, title: 'How was dinner?', body: 'Log your evening meal when you are ready.', url: '/log' },
  { key: 'water-morning', hour: 10, title: 'A little hydration break', body: 'Have some water and update your hydration log.', url: '/' },
  { key: 'water-afternoon', hour: 15, title: 'Time for a sip', body: 'Check in with your hydration for the afternoon.', url: '/' },
  { key: 'water-evening', hour: 18, title: 'Keep your water close', body: 'Take a water break and log what you drink.', url: '/' },
] as const;
const scope = (accountId?: string) => sha256(accountId || 'guest').slice(0, 24);
const settingsKey = (accountId?: string) => `@reshape/reminders/${scope(accountId)}/v1`;
const promptKey = (accountId?: string) => `@oakawol/reminder-prompt/${scope(accountId)}/v1`;
const accountPrefix = (accountId?: string) => `${PREFIX}${scope(accountId)}.`;
let queue: Promise<unknown> = Promise.resolve();
let loaded: Promise<Notifications> | undefined;
function inOrder<T>(operation: () => Promise<T>): Promise<T> {
  const next = queue.catch(() => undefined).then(operation);
  queue = next; return next;
}
async function notifications(): Promise<Notifications> {
  if (Platform.OS === 'web') throw new Error('Local reminders are available in the iOS or Android app.');
  loaded ??= import('expo-notifications').then(module => {
    // Same handler as chatNotifications: whichever module loads last
    // wins globally, so they must not fight. Reminder content itself
    // carries sound: false, so reminders stay quiet.
    module.setNotificationHandler({ handleNotification: async () => ({
      shouldPlaySound: true, shouldSetBadge: true, shouldShowBanner: true, shouldShowList: true,
    }) });
    return module;
  });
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
async function readSettings(accountId?: string): Promise<ReminderSettings> {
  if (Platform.OS === 'web') return { enabled: false, supported: false, permission: 'unsupported', scheduledCount: 0 };
  const module = await notifications();
  const [permission, pending, optedIn] = await Promise.all([module.getPermissionsAsync(), module.getAllScheduledNotificationsAsync(), AsyncStorage.getItem(settingsKey(accountId))]);
  const own = pending.filter(item => item.identifier.startsWith(accountPrefix(accountId)));
  const state = permissionState(module, permission);
  return { enabled: optedIn === 'true' && own.length === REMINDERS.length && state === 'granted', supported: true, permission: state, scheduledCount: own.length };
}
/** Reads existing permission; never opens the system permission prompt. */
export async function getReminderSettings(accountId?: string): Promise<ReminderSettings> {
  await queue.catch(() => undefined); return readSettings(accountId);
}
export async function getReminderPromptState(accountId?: string): Promise<ReminderPromptState | null> {
  return parseReminderPromptState(await AsyncStorage.getItem(promptKey(accountId)));
}
export async function saveReminderPromptState(state: ReminderPromptState, accountId?: string): Promise<void> {
  await AsyncStorage.setItem(promptKey(accountId), JSON.stringify(state));
}
async function cancelOwned(module: Notifications, accountId?: string, allAccounts = false): Promise<void> {
  const pending = await module.getAllScheduledNotificationsAsync();
  for (const item of pending) {
    if (item.identifier.startsWith(allAccounts ? PREFIX : accountPrefix(accountId))) await module.cancelScheduledNotificationAsync(item.identifier);
  }
}
async function schedule(module: Notifications, accountId?: string): Promise<void> {
  if (Platform.OS === 'android') await module.setNotificationChannelAsync(CHANNEL, {
    name: 'Meals and hydration', importance: module.AndroidImportance.DEFAULT, sound: null,
  });
  for (const reminder of REMINDERS) {
    await module.scheduleNotificationAsync({
      identifier: `${accountPrefix(accountId)}${reminder.key}`,
      content: { title: reminder.title, body: reminder.body, sound: false, categoryIdentifier: 'oakawol-health', data: { url: reminder.url, reshapeReminder: true } },
      trigger: { type: module.SchedulableTriggerInputTypes.DAILY, hour: reminder.hour, minute: 0, ...(Platform.OS === 'android' ? { channelId: CHANNEL } : {}) },
    });
  }
}
/** Called only from the explicit reminders toggle. Permission is requested here. */
export function setRemindersEnabled(enabled: boolean, accountId?: string): Promise<ReminderSettings> {
  return inOrder(async () => {
    if (Platform.OS === 'web') {
      if (enabled) throw new Error('Enable reminders in the iOS or Android app.');
      return readSettings(accountId);
    }
    const module = await notifications();
    if (!enabled) {
      await cancelOwned(module, accountId);
      await AsyncStorage.setItem(settingsKey(accountId), 'false');
      return readSettings(accountId);
    }
    if (Platform.OS === 'android') await module.setNotificationChannelAsync(CHANNEL, { name: 'Meals and hydration', importance: module.AndroidImportance.DEFAULT, sound: null });
    let permission = await module.getPermissionsAsync();
    if (permissionState(module, permission) !== 'granted') permission = await module.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: false } });
    if (permissionState(module, permission) !== 'granted') throw new Error('Allow notifications in device Settings to receive meal and water reminders.');
    try {
      // A shared device only schedules reminders for the currently selected account.
      await cancelOwned(module, accountId, true);
      await schedule(module, accountId);
      await AsyncStorage.setItem(settingsKey(accountId), 'true');
    } catch {
      await cancelOwned(module, accountId).catch(() => undefined);
      await AsyncStorage.setItem(settingsKey(accountId), 'false').catch(() => undefined);
      throw new Error('Could not schedule all reminders. Please try enabling reminders again.');
    }
    return readSettings(accountId);
  });
}
/** Restore an existing opt-in on account switch or launch, without prompting. */
export function activateReminderAccount(accountId?: string): Promise<ReminderSettings> {
  return inOrder(async () => {
    if (Platform.OS === 'web') return readSettings(accountId);
    const module = await notifications();
    const optedIn = await AsyncStorage.getItem(settingsKey(accountId)) === 'true';
    const permission = permissionState(module, await module.getPermissionsAsync());
    await cancelOwned(module, accountId, true);
    if (optedIn && permission === 'granted') {
      try { await schedule(module, accountId); } catch {
        await cancelOwned(module, accountId).catch(() => undefined);
        throw new Error('Your reminders could not be restored. Toggle reminders on again in Profile.');
      }
    }
    return readSettings(accountId);
  });
}
