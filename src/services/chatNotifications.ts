import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { crossedStepMilestones, highestFreshStepMilestone } from '../../shared/stepMilestones';
import { CALORIE_API_URL, onOracleSessionExpired, oracleSessionToken } from '../lib/oracleAuth';
import type { RoomMessage, RoomMusicInvite } from '../lib/roomChat';
import { parseChatDeepLink } from '../../shared/chatDeepLink';
import { sha256 } from '../../shared/sha256';
import { ackDeliveredPayload, clearPendingDeliveredAcks, ensureChatDeliveredTask, flushPendingDeliveredAcks } from './chatDeliveredTask';
import { isSecretNotificationData, notificationTapRoomId, notificationTapUrl, secretNotificationData, SECRET_NOTIFICATION_TEXT } from '../../shared/secretChat';
import { createPendingChatRoomStore, type PendingChatRoom } from '../../shared/pendingChatRoom';

export type { PendingChatRoom };

export { CHAT_DELIVERED_TASK, flushPendingDeliveredAcks } from './chatDeliveredTask';

export { parseChatDeepLink };

type Notifications = typeof import('expo-notifications');
let loaded: Promise<Notifications> | undefined;
let activeRoomId: string | null = null;
// The visible secret payload carries no room id, so the foreground
// handler cannot match it to the open room. It only needs to know
// a secret chat is open to keep the steps banner out of it.
let activeRoomSecret = false;
let lastRegisteredToken: string | null = null;
let lastRegisteredTokenType: 'native' | 'expo' | null = null;
let lastRegisteredKey: string | null = null;
let lastRegisteredAt = 0;
// The same token is reposted on this cadence even when nothing
// changed. The server can lose the row (prune, dead token cleanup,
// restore) while this process still believes it is registered, and
// the old short circuit then never repaired it. Foreground calls
// from the bridge drive the repost, so no timer runs.
export const PUSH_TOKEN_REPOST_MS = 6 * 60 * 60 * 1000;
// A local banner stays quiet only while the push registration is
// fresh. Past this age the server row may be gone, so the banner
// speaks again instead of trusting a stale registration forever.
export const PUSH_BANNER_SUPPRESS_MS = 24 * 60 * 60 * 1000;
export function pushTokenRepostDue(registeredAt: number, now: number): boolean {
  return !registeredAt || now - registeredAt >= PUSH_TOKEN_REPOST_MS;
}
export function pushRegistrationSuppressesBanner(
  token: string | null,
  registeredAt: number,
  now: number,
): boolean {
  return Boolean(token) && registeredAt > 0 && now - registeredAt < PUSH_BANNER_SUPPRESS_MS;
}
function localBannerSuppressedByPush(): boolean {
  return pushRegistrationSuppressesBanner(lastRegisteredToken, lastRegisteredAt, Date.now());
}
let tokenListenerStarted = false;
let ntfyCompanionConnected = false;

const activeRoomListeners = new Set<(roomId: string | null) => void>();
export function setActiveChatRoom(roomId: string | null, secret = false): void {
  activeRoomSecret = roomId !== null && secret;
  if (activeRoomId === roomId) return;
  activeRoomId = roomId;
  // Room switches keep the same path so presence listeners need
  // this signal instead of a repeating timer.
  activeRoomListeners.forEach(listener => {
    try { listener(roomId); } catch { /* listener only */ }
  });
}
export function getActiveChatRoom(): string | null {
  return activeRoomId;
}
export function subscribeActiveChatRoom(listener: (roomId: string | null) => void): () => void {
  activeRoomListeners.add(listener);
  return () => { activeRoomListeners.delete(listener); };
}
// Pending room from a tap or deep link. Setting it notifies Social
// at once, so a tap while Social is already focused opens the room
// immediately instead of waiting for the next focus or refresh. The
// entry expires and carries the account the bridge stamped. An
// unstamped cold start hold never opens. Secret taps clear it and
// open Home, unchanged.
const pendingChatRoomStore = createPendingChatRoomStore();
export function setPendingChatRoom(roomId: string | null, accountId?: string | null): void {
  pendingChatRoomStore.set(roomId, accountId);
}
export function peekPendingChatRoom(): string | null {
  return pendingChatRoomStore.peek()?.roomId ?? null;
}
export function peekPendingChatRoomEntry(): PendingChatRoom | null {
  return pendingChatRoomStore.peek();
}
export function consumePendingChatRoom(): string | null {
  return pendingChatRoomStore.consume()?.roomId ?? null;
}
export function subscribePendingChatRoom(
  listener: (pending: PendingChatRoom | null) => void,
): () => void {
  return pendingChatRoomStore.subscribe(listener);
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
        const data = notification.request.content.data;
        const roomId = data?.roomId;
        // Secret data has no room id by design, boolean or string
        // flag alike. While a secret chat is open its steps banner
        // stays out of the chat.
        const inOpenRoom = (typeof roomId === 'string' && roomId === activeRoomId)
          || (isSecretNotificationData(data) && activeRoomSecret);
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
async function registerChatNotificationsOnce(options?: { ask?: boolean }, generation = registerGeneration): Promise<{ permission: boolean; push: boolean; reason: ChatPushReason }> {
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
    const registrationKey = sha256(`${session}:${Platform.OS}:${tokenType}:${token}`);
    if (registrationKey === lastRegisteredKey && !pushTokenRepostDue(lastRegisteredAt, Date.now())) {
      return { permission: true, push: true, reason: 'registered' };
    }
    if (generation !== registerGeneration) return { permission: true, push: false, reason: 'server-error' };
    const response = await fetch(`${CALORIE_API_URL}/rooms/push-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
      body: JSON.stringify({ token, platform: Platform.OS, tokenType }),
    }).catch(() => null);
    if (response?.ok) {
      if (generation !== registerGeneration) return { permission: true, push: false, reason: 'server-error' };
      lastRegisteredToken = token;
      lastRegisteredTokenType = tokenType;
      lastRegisteredKey = registrationKey;
      lastRegisteredAt = Date.now();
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
let registerGeneration = 0;
let registerInFlight: Promise<{ permission: boolean; push: boolean; reason: ChatPushReason }> | null = null;
export async function registerChatNotifications(options?: { ask?: boolean }): Promise<{ permission: boolean; push: boolean; reason: ChatPushReason }> {
  if (registerInFlight) {
    if (!options?.ask) return registerInFlight;
    await registerInFlight.catch(() => undefined);
  }
  const generation = registerGeneration;
  const job = (async () => {
    await ensureChatDeliveredTask();
    void flushPendingDeliveredAcks().catch(() => undefined);
    let result = await registerChatNotificationsOnce(options, generation);
    for (const delay of [1500, 4000]) {
      if (generation !== registerGeneration) return result;
      if (result.push || (result.reason !== 'token-error' && result.reason !== 'server-error' && result.reason !== 'no-session')) break;
      await new Promise(resolve => setTimeout(resolve, delay));
      if (generation !== registerGeneration) return result;
      result = await registerChatNotificationsOnce({ ask: false }, generation);
    }
    return result;
  })();
  registerInFlight = job;
  try {
    return await job;
  } finally {
    if (registerInFlight === job) registerInFlight = null;
  }
}

export async function unregisterChatNotifications(knownSession?: string): Promise<void> {
  registerGeneration += 1;
  registerInFlight = null;
  seenMusicInvites.clear();
  await clearPendingDeliveredAcks();
  let token = lastRegisteredToken;
  let tokenType = lastRegisteredTokenType;
  lastRegisteredToken = null;
  lastRegisteredTokenType = null;
  lastRegisteredKey = null;
  lastRegisteredAt = 0;
  if (!token && Platform.OS !== 'web') {
    try {
      const module = await notifications();
      if (await permissionGranted(module, false)) {
        try {
          const native = await module.getDevicePushTokenAsync();
          if (typeof native.data === 'string' && native.data) { token = native.data; tokenType = 'native'; }
        } catch { /* try Expo token below */ }
        if (!token) {
          const projectId = easProjectId();
          if (projectId) {
            const expo = await module.getExpoPushTokenAsync({ projectId });
            if (expo.data) { token = expo.data; tokenType = 'expo'; }
          }
        }
      }
    } catch { /* server logout still closes the session */ }
  }
  if (!token) return;
  // Session expiry passes the expiring token in before it is
  // cleared. Reading storage here would find nothing and the
  // server would keep this device token for a signed out account.
  const session = knownSession ?? await oracleSessionToken().catch(() => null);
  if (!session) return;
  await fetch(`${CALORIE_API_URL}/rooms/push-token`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
    body: JSON.stringify({ token, tokenType }),
  }).catch(() => null);
}

// Runs inside the 401 path before the session token is cleared.
onOracleSessionExpired(async token => {
  await unregisterChatNotifications(token);
});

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

export async function notifyChatMessage(roomName: string, message: RoomMessage, me?: string, options?: { muted?: boolean; mentionNotifications?: boolean; secret?: boolean }): Promise<void> {
  const mentionedEarly = !!me && (message.mentions ?? []).includes(me);
  if (options?.muted && !(mentionedEarly && options.mentionNotifications !== false)) return;
  if (localBannerSuppressedByPush()) return;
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
    const secret = options?.secret === true;
    await module.scheduleNotificationAsync({
      content: {
        title: secret ? SECRET_NOTIFICATION_TEXT : mentioned ? `💬 You were mentioned in ${roomName}` : `💬 ${roomName}`,
        body: secret ? SECRET_NOTIFICATION_TEXT : `${message.senderName}: ${preview}`,
        sound: 'default',
        // No room or message id in the secret payload. The tap can
        // only open Home and can never name the room.
        data: secret
          ? secretNotificationData()
          : { url: '/chat', roomId: message.roomId },
        categoryIdentifier: secret ? 'oakawol-health' : 'oakawol-chat',
      },
      trigger: Platform.OS === 'android' ? { channelId: secret ? 'oakawol-steps' : 'oakawol-chat' } : null,
    });
  } catch { /* notification is best effort */ }
}

const seenMusicInvites = new Set<string>();

// Local heads up while the app is alive but the room is not open.
// Closed app delivery uses the server push path when a token exists.
// The in room card works either way once the room is opened.
export async function notifyMusicInvite(roomId: string, invite: RoomMusicInvite, myUserId?: string, options?: { muted?: boolean; secret?: boolean }): Promise<void> {
  if (options?.muted || localBannerSuppressedByPush()) return;
  if (Platform.OS === 'web' || activeRoomId === roomId || isNtfyCompanionConnected()) return;
  if (myUserId && invite.hostUserId === myUserId) return;
  if (myUserId && [...invite.accepted, ...invite.declined].some(person => person.userId === myUserId)) return;
  if (seenMusicInvites.has(invite.id)) return;
  try {
    const module = await notifications();
    if (!await permissionGranted(module, false)) return;
    const secret = options?.secret === true;
    await module.scheduleNotificationAsync({
      // The secret identifier is generic too. No invite id rides
      // along in the notification request.
      identifier: secret ? `oakawol-steps-${Date.now()}` : `oakawol-music-${invite.id}`,
      content: {
        title: secret ? SECRET_NOTIFICATION_TEXT : `🎵 ${invite.title}`.slice(0, 120),
        body: secret ? SECRET_NOTIFICATION_TEXT : `${invite.hostName} is requesting that you listen to this song together`,
        sound: 'default',
        data: secret
          ? secretNotificationData()
          : { url: '/chat', roomId, musicInviteId: invite.id, thumbnailUrl: invite.thumbnailUrl ?? '' },
        categoryIdentifier: secret ? 'oakawol-health' : 'oakawol-chat',
      },
      trigger: Platform.OS === 'android' ? { channelId: secret ? 'oakawol-steps' : 'oakawol-chat' } : null,
    });
    seenMusicInvites.add(invite.id);
    if (seenMusicInvites.size > 200) {
      const oldest = seenMusicInvites.values().next().value;
      if (oldest !== undefined) seenMusicInvites.delete(oldest);
    }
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
        },
        trigger: Platform.OS === 'android' ? { channelId: 'oakawol-steps' } : null,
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
    },
    trigger: Platform.OS === 'android' ? { channelId: 'oakawol-steps' } : null,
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
      // Secret alerts say only Check your steps. Their tap opens
      // Home only, never Social and never the secret room, and
      // leaves no pending room behind. That holds for the boolean
      // flag, the FCM string 'true', and older data that still
      // carries a chat url or a room id.
      if (isSecretNotificationData(data)) {
        setPendingChatRoom(null);
        onTap(notificationTapUrl(data) ?? '/');
        return;
      }
      const roomId = notificationTapRoomId(data);
      const url = notificationTapUrl(data);
      // Never set the pending room here. An unstamped set notified
      // Social at once and opened the room for whichever account
      // was signed in, before the bridge could stamp the account
      // the tap belongs to. The bridge stamps first, then the
      // listener opens it.
      if (url) onTap(url, roomId);
    };
    const initial = await module.getLastNotificationResponseAsync().catch(() => null);
    if (initial) handle(initial as never);
    const subscription = module.addNotificationResponseReceivedListener(response => handle(response as never));
    return () => subscription.remove();
  } catch {
    return () => undefined;
  }
}
