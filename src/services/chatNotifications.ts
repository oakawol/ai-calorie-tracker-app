import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { crossedStepMilestones, highestFreshStepMilestone } from '../../shared/stepMilestones';
import { CALORIE_API_URL, oracleSessionToken } from '../lib/oracleAuth';
import type { RoomMessage, RoomMusicInvite } from '../lib/roomChat';
import { parseChatDeepLink } from '../../shared/chatDeepLink';
import { parseChatDeliveredAck } from '../../shared/chatDeliveredAck';

export { parseChatDeepLink };

type Notifications = typeof import('expo-notifications');
let loaded: Promise<Notifications> | undefined;
let activeRoomId: string | null = null;
let pendingRoomId: string | null = null;
let lastRegisteredToken: string | null = null;
let lastRegisteredTokenType: 'native' | 'expo' | null = null;
let tokenListenerStarted = false;
let ntfyCompanionConnected = false;
let backgroundTaskReady: Promise<void> | undefined;

export const CHAT_DELIVERED_TASK = 'oakawol-chat-delivered';
const PENDING_DELIVERED_KEY = '@oakawol/pending-delivered-acks/v1';

type PendingDelivered = Record<string, number>;

async function readPendingDelivered(): Promise<PendingDelivered> {
  try {
    const parsed = JSON.parse(await AsyncStorage.getItem(PENDING_DELIVERED_KEY) || '{}') as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed as Record<string, unknown>)
      .filter(([, at]) => Number.isFinite(Number(at)) && Number(at) > 0)
      .map(([roomId, at]) => [roomId, Math.floor(Number(at))]));
  } catch {
    return {};
  }
}

async function writePendingDelivered(pending: PendingDelivered): Promise<void> {
  try {
    if (Object.keys(pending).length) await AsyncStorage.setItem(PENDING_DELIVERED_KEY, JSON.stringify(pending));
    else await AsyncStorage.removeItem(PENDING_DELIVERED_KEY);
  } catch { /* the next foreground sync still repairs delivery */ }
}

async function queuePendingDelivered(roomId: string, at: number): Promise<void> {
  const pending = await readPendingDelivered();
  pending[roomId] = Math.max(pending[roomId] || 0, Math.floor(at));
  await writePendingDelivered(pending);
}

async function clearPendingDelivered(roomId: string, at: number): Promise<void> {
  const pending = await readPendingDelivered();
  if ((pending[roomId] || 0) <= at) {
    delete pending[roomId];
    await writePendingDelivered(pending);
  }
}

async function sendDeliveredAck(roomId: string, at: number): Promise<boolean> {
  const session = await oracleSessionToken().catch(() => null);
  if (!session) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${CALORIE_API_URL}/rooms/${roomId}/delivered`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
      body: JSON.stringify({ at: Math.floor(at) }),
      signal: controller.signal,
    }).catch(() => null);
    if (response?.ok) {
      await clearPendingDelivered(roomId, at);
      return true;
    }
    // A room that is gone can never accept this receipt.
    if (response && [400, 403, 404].includes(response.status)) {
      await clearPendingDelivered(roomId, at);
      return true;
    }
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Retries receipts that failed while the app was closed or offline. */
export async function flushPendingDeliveredAcks(): Promise<void> {
  if (Platform.OS === 'web') return;
  const pending = await readPendingDelivered();
  for (const [roomId, at] of Object.entries(pending)) {
    await sendDeliveredAck(roomId, at).catch(() => false);
  }
}

async function ackDeliveredPayload(payload: unknown): Promise<boolean> {
  const ack = parseChatDeliveredAck(payload);
  if (!ack) return false;
  if (await sendDeliveredAck(ack.roomId, ack.createdAt)) return true;
  await new Promise(resolve => setTimeout(resolve, 1200));
  if (await sendDeliveredAck(ack.roomId, ack.createdAt)) return true;
  await queuePendingDelivered(ack.roomId, ack.createdAt);
  return false;
}

/**
 * The server sends a silent data only wake beside the visible alert.
 * Android displays a notification payload without waking a terminated
 * app. The data only wake runs this task headlessly so the sender gets
 * double grey ticks until the room is read. Only room id and message
 * time are read. No message text is used here.
 */
function ensureChatDeliveredTask(): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  backgroundTaskReady ??= (async () => {
    try {
      const TaskManager = await import('expo-task-manager');
      if (!TaskManager.isTaskDefined(CHAT_DELIVERED_TASK)) {
        TaskManager.defineTask(CHAT_DELIVERED_TASK, async ({ data }: { data?: unknown }) => {
          if (!parseChatDeliveredAck(data)) return 1;
          return await ackDeliveredPayload(data).catch(() => false) ? 0 : 2;
        });
      }
      const module = await notifications();
      await module.registerTaskAsync(CHAT_DELIVERED_TASK);
    } catch {
      // Older build without the native task module or a transient
      // registration failure. Clear the cache so the next signed in
      // open or foreground tries registration again.
      backgroundTaskReady = undefined;
    }
  })();
  return backgroundTaskReady;
}

void ensureChatDeliveredTask();

export function setActiveChatRoom(roomId: string | null): void {
  activeRoomId = roomId;
}
export function getActiveChatRoom(): string | null {
  return activeRoomId;
}
export function setPendingChatRoom(roomId: string | null): void { pendingRoomId = roomId; }
export function consumePendingChatRoom(): string | null {
  const roomId = pendingRoomId;
  pendingRoomId = null;
  return roomId;
}

export async function refreshNtfyCompanionStatus(): Promise<boolean> {
  if (Platform.OS !== 'ios') {
    ntfyCompanionConnected = false;
    return false;
  }
  try {
    const session = await oracleSessionToken().catch(() => null);
    if (!session) {
      ntfyCompanionConnected = false;
      return false;
    }
    const response = await fetch(`${CALORIE_API_URL}/rooms/ntfy/status`, {
      headers: { Authorization: `Bearer ${session}` },
    }).catch(() => null);
    if (!response?.ok) return ntfyCompanionConnected;
    const body = await response.json().catch(() => ({})) as { connected?: unknown };
    ntfyCompanionConnected = body.connected === true;
    return ntfyCompanionConnected;
  } catch {
    return ntfyCompanionConnected;
  }
}

export function isNtfyCompanionConnected(): boolean {
  return Platform.OS === 'ios' && ntfyCompanionConnected;
}

export type NtfyCompanionStatus = {
  configured: boolean;
  connected: boolean;
  serverUrl: string;
  createdAt: number | null;
  lastTestAt: number | null;
};

export type NtfyCompanionDetails = NtfyCompanionStatus & {
  topic: string;
  username: string;
  password: string;
};

async function ntfyApi(path: string, method: 'GET' | 'POST' | 'DELETE'): Promise<Record<string, unknown>> {
  const session = await oracleSessionToken().catch(() => null);
  if (!session) throw new Error('Sign in first so your private alerts can connect.');
  const response = await fetch(`${CALORIE_API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${session}`,
      ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(method === 'GET' ? {} : { body: '{}' }),
  }).catch(() => null);
  if (!response) throw new Error('Check your internet and try again.');
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(typeof body.error === 'string' ? body.error : 'Companion alerts could not update. Try again.');
  }
  return body;
}

function ntfyStatusFromBody(body: Record<string, unknown>): NtfyCompanionStatus {
  return {
    configured: body.configured === true,
    connected: body.connected === true,
    serverUrl: typeof body.serverUrl === 'string' ? body.serverUrl : 'https://calorie.oakawol.online',
    createdAt: typeof body.createdAt === 'number' ? body.createdAt : null,
    lastTestAt: typeof body.lastTestAt === 'number' ? body.lastTestAt : null,
  };
}

export async function getNtfyCompanionStatus(): Promise<NtfyCompanionStatus> {
  const status = ntfyStatusFromBody(await ntfyApi('/rooms/ntfy/status', 'GET'));
  ntfyCompanionConnected = Platform.OS === 'ios' && status.connected;
  return status;
}

async function ntfyDetails(path: string): Promise<NtfyCompanionDetails> {
  const body = await ntfyApi(path, 'POST');
  const details = {
    ...ntfyStatusFromBody(body),
    topic: typeof body.topic === 'string' ? body.topic : '',
    username: typeof body.username === 'string' ? body.username : '',
    password: typeof body.password === 'string' ? body.password : '',
  };
  if (!details.topic || !details.username || !details.password) {
    throw new Error('Private details could not load. Try again.');
  }
  ntfyCompanionConnected = Platform.OS === 'ios';
  return details;
}

export function setupNtfyCompanion(): Promise<NtfyCompanionDetails> {
  return ntfyDetails('/rooms/ntfy/setup');
}

export function rotateNtfyCompanion(): Promise<NtfyCompanionDetails> {
  return ntfyDetails('/rooms/ntfy/rotate');
}

export async function sendNtfyTestAlert(): Promise<void> {
  await ntfyApi('/rooms/ntfy/test', 'POST');
}

export async function disconnectNtfyCompanion(): Promise<void> {
  await ntfyApi('/rooms/ntfy', 'DELETE');
  ntfyCompanionConnected = false;
}

async function notifications(): Promise<Notifications> {
  if (Platform.OS === 'web') throw new Error('Notifications are available in the iOS or Android app.');
  loaded ??= import('expo-notifications').then(async module => {
    module.setNotificationHandler({
      handleNotification: async notification => {
        const roomId = notification.request.content.data?.roomId;
        const inOpenRoom = typeof roomId === 'string' && roomId === activeRoomId;
        return {
          shouldPlaySound: !inOpenRoom, shouldSetBadge: !inOpenRoom,
          shouldShowBanner: !inOpenRoom, shouldShowList: !inOpenRoom,
        };
      },
    });
    module.addNotificationReceivedListener(notification => {
      void ackDeliveredPayload(notification.request.content.data).catch(() => false);
    });
    await module.setNotificationCategoryAsync('oakawol-chat', [
      { identifier: 'open-chat', buttonTitle: 'Open chat', options: { opensAppToForeground: true } },
    ]).catch(() => undefined);
    await module.setNotificationCategoryAsync('oakawol-health', []).catch(() => undefined);
    if (Platform.OS === 'android') {
      await module.setNotificationChannelAsync('oakawol-chat', {
        name: 'Chat messages', importance: module.AndroidImportance.MAX, sound: 'default',
        vibrationPattern: [0, 250, 150, 250], lightColor: '#7C3AED', enableVibrate: true,
        lockscreenVisibility: module.AndroidNotificationVisibility.PUBLIC,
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
 * Native FCM and APNs tokens are the primary route. Oracle sends directly
 * to Google and Apple, so no EAS project is required. Expo tokens remain
 * a fallback only when a project id already exists in app config.
 */
function easProjectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined;
  if (typeof extra?.eas?.projectId === 'string' && extra.eas.projectId.length > 0) return extra.eas.projectId;
  const easConfig = (Constants as { easConfig?: { projectId?: unknown } }).easConfig;
  return typeof easConfig?.projectId === 'string' && easConfig.projectId.length > 0 ? easConfig.projectId : undefined;
}

export function getChatPushConfigStatus(): { projectIdConfigured: boolean; nativeDirect: boolean; tokenRegistered: boolean } {
  return { projectIdConfigured: !!easProjectId(), nativeDirect: true, tokenRegistered: !!lastRegisteredToken };
}

export type ChatPushReason =
  | 'registered' | 'web' | 'permission-denied' | 'no-project-id'
  | 'no-session' | 'token-error' | 'server-error' | 'native-setup-missing';

/**
 * Asks for notification permission in the Chat context and registers the
 * native FCM or APNs token with Oracle when the installed build supports
 * push. Expo token registration is only a fallback.
 * Cute local notifications still work while the app is alive, and step
 * milestones work closed-app through backgroundSteps.
 */
async function registerChatNotificationsOnce(options?: { ask?: boolean }): Promise<{ permission: boolean; push: boolean; reason: ChatPushReason }> {
  if (Platform.OS === 'web') return { permission: false, push: false, reason: 'web' };
  try {
    const module = await notifications();
    const permission = await permissionGranted(module, options?.ask !== false);
    if (!permission) return { permission: false, push: false, reason: 'permission-denied' };
    let token = '';
    let tokenType: 'native' | 'expo' = 'native';
    try {
      const native = await module.getDevicePushTokenAsync();
      token = typeof native.data === 'string' ? native.data : '';
    } catch { /* Native setup may be absent in an older build. */ }
    if (!token) {
      const projectId = easProjectId();
      if (!projectId) return { permission: true, push: false, reason: 'native-setup-missing' };
      try {
        token = (await module.getExpoPushTokenAsync({ projectId })).data;
        tokenType = 'expo';
      } catch {
        return { permission: true, push: false, reason: 'token-error' };
      }
    }
    const session = await oracleSessionToken().catch(() => null);
    if (!token || !session) return { permission: true, push: false, reason: 'no-session' };
    const response = await fetch(`${CALORIE_API_URL}/rooms/push-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
      body: JSON.stringify({ token, platform: Platform.OS, tokenType }),
    }).catch(() => null);
    if (response?.ok) {
      lastRegisteredToken = token;
      lastRegisteredTokenType = tokenType;
      if (!tokenListenerStarted) {
        tokenListenerStarted = true;
        module.addPushTokenListener(() => { void registerChatNotifications({ ask: false }); });
      }
      return { permission: true, push: true, reason: 'registered' };
    }
    return { permission: true, push: false, reason: 'server-error' };
  } catch {
    return { permission: false, push: false, reason: 'token-error' };
  }
}

/**
 * Registration retries transient token and server failures. A single
 * silent failure used to leave the phone with no token on the server,
 * so closed app chat alerts never arrived and senders stayed one tick.
 */
export async function registerChatNotifications(options?: { ask?: boolean }): Promise<{ permission: boolean; push: boolean; reason: ChatPushReason }> {
  await ensureChatDeliveredTask();
  void flushPendingDeliveredAcks().catch(() => undefined);
  let result = await registerChatNotificationsOnce(options);
  for (const delay of [1500, 4000]) {
    if (result.push || (result.reason !== 'token-error' && result.reason !== 'server-error' && result.reason !== 'no-session')) break;
    await new Promise(resolve => setTimeout(resolve, delay));
    result = await registerChatNotificationsOnce({ ask: false });
  }
  return result;
}

export async function unregisterChatNotifications(): Promise<void> {
  await writePendingDelivered({});
  const token = lastRegisteredToken;
  const tokenType = lastRegisteredTokenType;
  lastRegisteredToken = null;
  lastRegisteredTokenType = null;
  if (!token) return;
  const session = await oracleSessionToken().catch(() => null);
  if (!session) return;
  await fetch(`${CALORIE_API_URL}/rooms/push-token`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
    body: JSON.stringify({ token, tokenType }),
  }).catch(() => null);
}

/** Sends a real server push to this account devices. Honest result only. */
export async function sendTestChatPush(): Promise<{ attempted: number; accepted: number; reason: string; failures?: Record<string, number> }> {
  const registration = await registerChatNotifications();
  if (!registration.push) return { attempted: 0, accepted: 0, reason: registration.reason };
  const session = await oracleSessionToken().catch(() => null);
  if (!session) return { attempted: 0, accepted: 0, reason: 'no-session' };
  const response = await fetch(`${CALORIE_API_URL}/rooms/push-test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
    body: '{}',
  }).catch(() => null);
  if (!response?.ok) return { attempted: 0, accepted: 0, reason: 'server-error' };
  const body = await response.json().catch(() => ({})) as { attempted?: number; accepted?: number; failures?: Record<string, number> };
  return { attempted: body.attempted ?? 0, accepted: body.accepted ?? 0, reason: 'sent', failures: body.failures };
}

export async function clearChatBadge(): Promise<void> {
  if (Platform.OS === 'web') return;
  try { await (await notifications()).setBadgeCountAsync(0); } catch { /* best effort */ }
}

export async function notifyChatMessage(roomName: string, message: RoomMessage, me?: string): Promise<void> {
  if (Platform.OS === 'web' || activeRoomId === message.roomId || isNtfyCompanionConnected()) return;
  try {
    const module = await notifications();
    if (!await permissionGranted(module, false)) return;
    const preview = message.kind === 'image' ? '📷 Photo sent'
      : message.kind === 'voice' ? '🎤 Voice note received'
      : message.kind === 'document' ? `📄 ${message.fileName || 'Document'} sent`
      : message.kind === 'video' ? '🎬 Video sent'
      : message.text.slice(0, 120);
    const mentioned = !!me && (message.mentions ?? []).includes(me);
    await module.scheduleNotificationAsync({
      content: {
        title: mentioned ? `💬 You were mentioned in ${roomName}` : `💬 ${roomName}`,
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
  if (Platform.OS === 'web' || activeRoomId === roomId || isNtfyCompanionConnected()) return;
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
  'pct-25': { title: '🌱 Small start, big win', body: 'You have reached 25% of your steps goal for today. Your sprite is happy. Keep going.' },
  'pct-50': { title: '🌿 Halfway there', body: 'You have reached 50% of your steps goal. Have a glass of water too.' },
  'pct-75': { title: '🌻 Just a little more', body: 'You have reached 75% of your steps goal. The finish line is in sight.' },
  'pct-100': { title: '🏆 Steps goal complete', body: 'Your steps goal for today is complete. Your sprite is dancing. Smile, you earned it.' },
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
        title: '👣 Your steps keep adding up',
        body: `${steps.toLocaleString()} steps today. Great work. Keep going.`,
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
  if (Platform.OS === 'web') throw new Error('Test notifications work in the iOS and Android app.');
  if (!await requestNotificationPermission()) {
    throw new Error('Allow Oakawol notifications in phone Settings, then try again.');
  }
  const module = await notifications();
  await module.scheduleNotificationAsync({
    identifier: `oakawol-steps-test-${Date.now()}`,
    content: {
      title: '👣 Test notification',
      body: 'Step milestone notifications are working.',
      sound: 'default',
      data: { url: '/', stepMilestone: 'test' }, categoryIdentifier: 'oakawol-health',
      ...(Platform.OS === 'android' ? { channelId: 'oakawol-steps' } : {}),
    },
    trigger: null,
  });
}

export async function addNotificationTapListener(onTap: (url: string, roomId?: string) => void): Promise<() => void> {
  if (Platform.OS === 'web') return () => undefined;
  try {
    const module = await notifications();
    const seen = new Set<string>();
    const handle = (response: { notification: { request: { identifier: string; content: { data?: Record<string, unknown> } } } }) => {
      const identifier = response.notification.request.identifier;
      if (seen.has(identifier)) return;
      seen.add(identifier);
      const data = response.notification.request.content.data;
      const url = data?.url;
      const roomId = typeof data?.roomId === 'string' ? data.roomId : undefined;
      if (roomId) setPendingChatRoom(roomId);
      if (typeof url === 'string' && url.startsWith('/')) onTap(url, roomId);
      else if (roomId) onTap('/chat', roomId);
    };
    const initial = await module.getLastNotificationResponseAsync().catch(() => null);
    if (initial) handle(initial as never);
    const subscription = module.addNotificationResponseReceivedListener(response => handle(response as never));
    return () => subscription.remove();
  } catch {
    return () => undefined;
  }
}
