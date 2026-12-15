import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { crossedStepMilestones, highestFreshStepMilestone } from '../../shared/stepMilestones';
import { CALORIE_API_URL, oracleSessionToken } from '../lib/oracleAuth';
import type { RoomMessage, RoomMusicInvite } from '../lib/roomChat';

type Notifications = typeof import('expo-notifications');
let loaded: Promise<Notifications> | undefined;
let activeRoomId: string | null = null;

export function setActiveChatRoom(roomId: string | null): void {
  activeRoomId = roomId;
}
export function getActiveChatRoom(): string | null {
  return activeRoomId;
}

async function notifications(): Promise<Notifications> {
  if (Platform.OS === 'web') throw new Error('Notifications are available in the iOS or Android app.');
  loaded ??= import('expo-notifications').then(async module => {
    module.setNotificationHandler({
      handleNotification: async () => ({
        shouldPlaySound: true, shouldSetBadge: true, shouldShowBanner: true, shouldShowList: true,
      }),
    });
    await module.setNotificationCategoryAsync('oakawol-chat', []).catch(() => undefined);
    await module.setNotificationCategoryAsync('oakawol-health', []).catch(() => undefined);
    if (Platform.OS === 'android') {
      await module.setNotificationChannelAsync('oakawol-chat', {
        name: 'Chat messages', importance: module.AndroidImportance.HIGH, sound: 'default',
      }).catch(() => undefined);
      await module.setNotificationChannelAsync('oakawol-steps', {
        name: 'Step milestones', importance: module.AndroidImportance.DEFAULT, sound: 'default',
      }).catch(() => undefined);
    }
    return module;
  });
  return loaded;
}

/** Creates the Android notification channels (no-op on iOS). Safe to call often. */
export async function ensureNotificationChannels(): Promise<void> {
  if (Platform.OS === 'web') return;
  await notifications().catch(() => undefined);
}

export type NotificationPermissionState = 'granted' | 'denied' | 'undetermined' | 'unsupported';

function permissionState(module: Notifications, permission: Awaited<ReturnType<Notifications['getPermissionsAsync']>>): NotificationPermissionState {
  if (permission.granted
    || permission.ios?.status === module.IosAuthorizationStatus.AUTHORIZED
    || permission.ios?.status === module.IosAuthorizationStatus.PROVISIONAL
    || permission.ios?.status === module.IosAuthorizationStatus.EPHEMERAL) return 'granted';
  if (permission.status === 'denied' || permission.ios?.status === module.IosAuthorizationStatus.DENIED) return 'denied';
  return 'undetermined';
}

/** Reads notification permission without prompting. */
export async function getNotificationPermissionState(): Promise<NotificationPermissionState> {
  if (Platform.OS === 'web') return 'unsupported';
  try {
    const module = await notifications();
    return permissionState(module, await module.getPermissionsAsync());
  } catch {
    return 'unsupported';
  }
}

/**
 * Asks for notification permission. Call only from an explicit user tap.
 * Returns false when denied; the user must then allow it in system Settings.
 */
export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const module = await notifications();
    let permission = await module.getPermissionsAsync();
    if (permissionState(module, permission) !== 'granted' && permission.status !== 'denied') {
      permission = await module.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } });
    }
    return permissionState(module, permission) === 'granted';
  } catch {
    return false;
  }
}

async function permissionGranted(module: Notifications, ask: boolean): Promise<boolean> {
  let permission = await module.getPermissionsAsync();
  if (permissionState(module, permission) !== 'granted' && ask && permission.status !== 'denied') {
    permission = await module.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } });
  }
  return permissionState(module, permission) === 'granted';
}

/**
 * Expo push needs an EAS project id in app config (extra.eas.projectId,
 * normally written by `eas init`). Without it getExpoPushTokenAsync can
 * only throw, so registration is skipped and reported honestly instead.
 * The id is public config, not a secret; APNs/FCM credentials live in EAS.
 */
export function getChatPushConfigStatus(): { projectIdConfigured: boolean } {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined;
  return { projectIdConfigured: typeof extra?.eas?.projectId === 'string' && extra.eas.projectId.length > 0 };
}

export type ChatPushReason =
  | 'registered' | 'web' | 'permission-denied' | 'no-project-id'
  | 'no-session' | 'token-error' | 'server-error';

/**
 * Asks for notification permission in the Chat context and registers the
 * Expo push token with Oracle when the installed build supports push.
 * Builds without a push project or entitlement simply skip registration.
 * Cute local notifications still work while the app is alive, and step
 * milestones work closed-app through backgroundSteps.
 */
export async function registerChatNotifications(): Promise<{ permission: boolean; push: boolean; reason: ChatPushReason }> {
  if (Platform.OS === 'web') return { permission: false, push: false, reason: 'web' };
  try {
    const module = await notifications();
    const permission = await permissionGranted(module, true);
    if (!permission) return { permission: false, push: false, reason: 'permission-denied' };
    const extra = Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined;
    const projectId = typeof extra?.eas?.projectId === 'string' ? extra.eas.projectId : undefined;
    if (!projectId) return { permission: true, push: false, reason: 'no-project-id' };
    let token: string;
    try {
      token = (await module.getExpoPushTokenAsync({ projectId })).data;
    } catch {
      return { permission: true, push: false, reason: 'token-error' };
    }
    const session = await oracleSessionToken().catch(() => null);
    if (!token || !session) return { permission: true, push: false, reason: 'no-session' };
    const response = await fetch(`${CALORIE_API_URL}/rooms/push-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
      body: JSON.stringify({ token, platform: Platform.OS }),
    }).catch(() => null);
    return response?.ok
      ? { permission: true, push: true, reason: 'registered' }
      : { permission: true, push: false, reason: 'server-error' };
  } catch {
    return { permission: false, push: false, reason: 'token-error' };
  }
}

export async function notifyChatMessage(roomName: string, message: RoomMessage, me?: string): Promise<void> {
  if (Platform.OS === 'web' || activeRoomId === message.roomId) return;
  try {
    const module = await notifications();
    if (!await permissionGranted(module, false)) return;
    const preview = message.kind === 'image' ? '📷 Photo bheji hai'
      : message.kind === 'voice' ? '🎤 Voice note aaya hai'
      : message.kind === 'document' ? `📄 ${message.fileName || 'Document'} bheja hai`
      : message.kind === 'video' ? '🎬 Video bheja hai'
      : message.text.slice(0, 120);
    const mentioned = !!me && (message.mentions ?? []).includes(me);
    await module.scheduleNotificationAsync({
      content: {
        title: mentioned ? `💬 ${roomName} me tumhe mention kiya` : `💬 ${roomName}`,
        body: `${message.senderName}: ${preview}`,
        sound: 'default',
        data: { url: '/chat', roomId: message.roomId }, categoryIdentifier: 'oakawol-chat',
        ...(Platform.OS === 'android' ? { channelId: 'oakawol-chat' } : {}),
      },
      trigger: null,
    });
  } catch { /* notification is best effort */ }
}

const seenMusicInvites = new Set<string>();

// Local heads up while the app is alive but the room is not open.
// Closed app delivery uses the server push path when a token exists.
// The in room card works either way once the room is opened.
export async function notifyMusicInvite(roomId: string, invite: RoomMusicInvite, myUserId?: string): Promise<void> {
  if (Platform.OS === 'web' || activeRoomId === roomId) return;
  if (myUserId && invite.hostUserId === myUserId) return;
  if (myUserId && [...invite.accepted, ...invite.declined].some(person => person.userId === myUserId)) return;
  if (seenMusicInvites.has(invite.id)) return;
  seenMusicInvites.add(invite.id);
  try {
    const module = await notifications();
    if (!await permissionGranted(module, false)) return;
    await module.scheduleNotificationAsync({
      identifier: `oakawol-music-${invite.id}`,
      content: {
        title: `🎵 ${invite.title}`.slice(0, 120),
        body: `${invite.hostName} is requesting that you listen to this song together`,
        sound: 'default',
        data: { url: '/chat', roomId, musicInviteId: invite.id, thumbnailUrl: invite.thumbnailUrl ?? '' }, categoryIdentifier: 'oakawol-chat',
        ...(Platform.OS === 'android' ? { channelId: 'oakawol-chat' } : {}),
      },
      trigger: null,
    });
  } catch { /* notification is best effort */ }
}

const STEP_COPY: Record<string, { title: string; body: string }> = {
  'pct-25': { title: '🌱 Chhoti shuruaat, badi baat', body: 'Aaj ke steps ka 25% ho gaya. Sprite khush hai, chalte raho.' },
  'pct-50': { title: '🌿 Aadha raasta ho gaya', body: 'Steps goal ka 50% pura. Ek glass paani bhi pi lo.' },
  'pct-75': { title: '🌻 Bas thoda sa aur', body: 'Steps goal ka 75% ho gaya. Finish line dikh rahi hai.' },
  'pct-100': { title: '🏆 Steps goal pura', body: 'Aaj ka steps goal complete. Sprite naach raha hai, tum bhi thoda muskura lo.' },
};

// Foreground sync, the Android task and the iOS HealthKit wake can all
// check in the same process; serialize them so the seen-set read/write
// below cannot race and double-notify. A deterministic notification
// identifier also makes the OS replace any cross-process duplicate.
let milestoneQueue: Promise<unknown> = Promise.resolve();

/**
 * Cute step milestone notification, once per milestone per day.
 * Called when steps sync on app open or foreground, from the Android
 * background task, and from the iOS HealthKit background wake. Only the
 * highest newly crossed milestone is shown so a late first sync never
 * spams a pile of notifications. Milestones are marked seen only after
 * permission is confirmed and the notification is scheduled, so a
 * denied permission does not silently consume today's milestones.
 */
export function checkStepMilestones(steps: number | null, goal: number, accountId?: string): Promise<string | null> {
  const run = milestoneQueue.catch(() => undefined).then(async (): Promise<string | null> => {
    if (Platform.OS === 'web' || steps === null || !Number.isFinite(steps) || steps <= 0) return null;
    const today = new Date();
    const day = `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`;
    const key = `@oakawol/step-milestones/${accountId || 'guest'}/${day}`;
    try {
      const seen = new Set<string>(JSON.parse(await AsyncStorage.getItem(key) || '[]') as string[]);
      const highest = highestFreshStepMilestone(steps, goal, seen);
      if (!highest) return null;
      const module = await notifications();
      if (!await permissionGranted(module, false)) return null;
      const copy = STEP_COPY[highest] ?? {
        title: '👣 Kadam badhte ja rahe hain',
        body: `${steps.toLocaleString()} steps ho gaye aaj. Bahut badhiya, aise hi chalte raho.`,
      };
      await module.scheduleNotificationAsync({
        identifier: `oakawol-steps-${accountId || 'guest'}-${day}-${highest}`,
        content: {
          title: copy.title, body: copy.body, sound: 'default',
          data: { url: '/', stepMilestone: highest }, categoryIdentifier: 'oakawol-health',
          ...(Platform.OS === 'android' ? { channelId: 'oakawol-steps' } : {}),
        },
        trigger: null,
      });
      for (const item of crossedStepMilestones(steps, goal)) seen.add(item);
      await AsyncStorage.setItem(key, JSON.stringify([...seen]));
      return highest;
    } catch {
      return null;
    }
  });
  milestoneQueue = run;
  return run;
}

/**
 * Immediate test notification from an explicit Settings tap. Asks for
 * permission first so the user can verify the whole local-notification
 * path (permission, Android channel, sound) without waiting for steps.
 */
export async function sendTestStepNotification(): Promise<void> {
  if (Platform.OS === 'web') throw new Error('Test notification sirf iOS ya Android app me chalega.');
  if (!await requestNotificationPermission()) {
    throw new Error('Notification permission nahi mili. Phone Settings me Oakawol ke notifications allow karo, fir dobara try karo.');
  }
  const module = await notifications();
  await module.scheduleNotificationAsync({
    identifier: `oakawol-steps-test-${Date.now()}`,
    content: {
      title: '👣 Test notification',
      body: 'Ye dikh gaya matlab step milestone notifications kaam karenge. Sprite khush hai.',
      sound: 'default',
      data: { url: '/', stepMilestone: 'test' }, categoryIdentifier: 'oakawol-health',
      ...(Platform.OS === 'android' ? { channelId: 'oakawol-steps' } : {}),
    },
    trigger: null,
  });
}

export async function addNotificationTapListener(onTap: (url: string) => void): Promise<() => void> {
  if (Platform.OS === 'web') return () => undefined;
  try {
    const module = await notifications();
    const subscription = module.addNotificationResponseReceivedListener(response => {
      const url = response.notification.request.content.data?.url;
      if (typeof url === 'string' && url.startsWith('/')) onTap(url);
    });
    return () => subscription.remove();
  } catch {
    return () => undefined;
  }
}
