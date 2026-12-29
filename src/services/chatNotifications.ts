import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { boundedStepMilestoneSeen, crossedStepMilestoneSeenKeys, hasCrossedStepMilestone, highestFreshStepMilestone, stepMilestoneSeenKey } from '../../shared/stepMilestones';
import { runUntilInterrupted } from '../lib/requestDeadline';
import { CALORIE_API_URL, onOracleSessionExpired, oracleSessionToken, oracleSessionTokenForOwner } from '../lib/oracleAuth';
import type { RoomMessage, RoomMusicInvite } from '../lib/roomChat';
import { parseChatDeepLink } from '../../shared/chatDeepLink';
import { sha256 } from '../../shared/sha256';
import { localDate } from '../../shared/dates';
import { ackDeliveredPayload, clearPendingDeliveredAcks, ensureChatDeliveredTask, flushPendingDeliveredAcks } from './chatDeliveredTask';
import { isSecretNotificationData, notificationTapRoomId, notificationTapUrl, secretNotificationData, SECRET_NOTIFICATION_TEXT } from '../../shared/secretChat';
import { createPendingChatRoomStore, type PendingChatRoom } from '../../shared/pendingChatRoom';
import { createTaskChain } from '../../shared/taskChain';
import {
  PUSH_TOKEN_PERSIST_PREFIX,
  parsePersistedPushToken,
  pushTokenPersistKey,
  type PersistedPushToken,
} from '../../shared/pushTokenPersist';

export {
  parsePersistedPushToken,
  pushTokenPersistKey,
  pushTokenPersistScope,
  type PersistedPushToken,
} from '../../shared/pushTokenPersist';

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
let lastRegisteredScope: string | null = null;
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
async function persistRegisteredPushToken(
  session: string,
  token: string,
  tokenType: 'native' | 'expo',
  registeredAt: number,
): Promise<void> {
  const key = pushTokenPersistKey(session);
  try {
    await AsyncStorage.setItem(key, JSON.stringify({ token, tokenType, registeredAt }));
    // One live record per device. Older session scopes are
    // orphans once this session registers the same device.
    const keys = await AsyncStorage.getAllKeys().catch(() => [] as string[]);
    const stale = keys.filter(item => item.startsWith(PUSH_TOKEN_PERSIST_PREFIX) && item !== key);
    if (stale.length) await AsyncStorage.multiRemove(stale).catch(() => undefined);
  } catch { /* in memory registration still stands */ }
}
async function loadPersistedPushToken(session: string): Promise<PersistedPushToken | null> {
  try {
    return parsePersistedPushToken(await AsyncStorage.getItem(pushTokenPersistKey(session)));
  } catch {
    return null;
  }
}
let tokenListenerStarted = false;
let ntfyCompanionConnected = false;
let ntfyOwner: string | undefined;
let notificationOwnerKnown = false;
let ntfyGeneration = 0;

/** The bridge stamps the current UI account before starting status work. */
export function setNtfyCompanionOwner(owner?: string): void {
  if (notificationOwnerKnown && ntfyOwner === owner) return;
  notificationOwnerKnown = true;
  ntfyOwner = owner;
  ntfyGeneration += 1;
  ntfyCompanionConnected = false;
  // Same room/message IDs can be visible to more than one account.
  seenChatBanners.clear();
  seenMusicInvites.clear();
  seenGameBanners.clear();
}

// Push registration, ntfy and push test requests get a deadline
// held through the body read. A hung register fetch used to hold
// the in flight registration forever, so no foreground repost or
// retry ever ran and closed app alerts silently stopped.
export const PUSH_REQUEST_TIMEOUT_MS = 15000;
export const PUSH_TEST_TIMEOUT_MS = 30000;

async function notificationApiFetch(
  url: string,
  init: RequestInit = {},
  timeoutMs = PUSH_REQUEST_TIMEOUT_MS,
): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  return runUntilInterrupted(async (signal, check) => {
    const response = await fetch(url, { ...init, signal });
    check();
    const body = await response.json().catch(() => ({})) as Record<string, unknown>;
    check();
    return { ok: response.ok, status: response.status, body };
  }, timeoutMs, init.signal);
}

function abortableDelay(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise(resolve => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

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

export async function refreshNtfyCompanionStatus(owner?: string): Promise<boolean> {
  if (Platform.OS !== 'ios' || !owner || ntfyOwner !== owner) return false;
  const generation = ntfyGeneration;
  const current = () => ntfyOwner === owner && ntfyGeneration === generation;
  try {
    const session = await oracleSessionTokenForOwner(owner);
    if (!current()) return false;
    const response = await notificationApiFetch(`${CALORIE_API_URL}/rooms/ntfy/status`, {
      headers: { Authorization: `Bearer ${session}` },
    }).catch(() => null);
    if (!current() || await oracleSessionTokenForOwner(owner) !== session || !current()) return false;
    if (!response?.ok) {
      if (response && (response.status === 401 || response.status === 403 || response.status === 404)) {
        ntfyCompanionConnected = false;
      }
      return ntfyCompanionConnected;
    }
    ntfyCompanionConnected = response.body.connected === true;
    return ntfyCompanionConnected;
  } catch {
    return current() && ntfyCompanionConnected;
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

async function ntfyApi(path: string, method: 'GET' | 'POST' | 'DELETE', owner: string): Promise<Record<string, unknown>> {
  const session = await oracleSessionTokenForOwner(owner);
  const generation = ntfyGeneration;
  const current = () => ntfyOwner === owner && ntfyGeneration === generation;
  if (!current()) throw new Error('Your account changed. Please try again.');
  const response = await notificationApiFetch(`${CALORIE_API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${session}`,
      ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(method === 'GET' ? {} : { body: '{}' }),
  }).catch(() => null);
  if (!current() || await oracleSessionTokenForOwner(owner) !== session || !current()) throw new Error('Your account changed. Please try again.');
  if (!response) throw new Error('Check your internet and try again.');
  if (!response.ok) {
    throw new Error(typeof response.body.error === 'string' ? response.body.error : 'Companion alerts could not update. Try again.');
  }
  return response.body;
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

export async function getNtfyCompanionStatus(owner: string): Promise<NtfyCompanionStatus> {
  const status = ntfyStatusFromBody(await ntfyApi('/rooms/ntfy/status', 'GET', owner));
  if (ntfyOwner === owner) ntfyCompanionConnected = Platform.OS === 'ios' && status.connected;
  return status;
}

async function ntfyDetails(path: string, owner: string): Promise<NtfyCompanionDetails> {
  const body = await ntfyApi(path, 'POST', owner);
  const details = {
    ...ntfyStatusFromBody(body),
    topic: typeof body.topic === 'string' ? body.topic : '',
    username: typeof body.username === 'string' ? body.username : '',
    password: typeof body.password === 'string' ? body.password : '',
  };
  if (!details.topic || !details.username || !details.password) {
    throw new Error('Private details could not load. Try again.');
  }
  if (ntfyOwner === owner) ntfyCompanionConnected = Platform.OS === 'ios';
  return details;
}

export function setupNtfyCompanion(owner: string): Promise<NtfyCompanionDetails> {
  return ntfyDetails('/rooms/ntfy/setup', owner);
}

export function rotateNtfyCompanion(owner: string): Promise<NtfyCompanionDetails> {
  return ntfyDetails('/rooms/ntfy/rotate', owner);
}

export async function sendNtfyTestAlert(owner: string): Promise<void> {
  await ntfyApi('/rooms/ntfy/test', 'POST', owner);
}

export async function disconnectNtfyCompanion(owner: string): Promise<void> {
  await ntfyApi('/rooms/ntfy', 'DELETE', owner);
  if (ntfyOwner === owner) ntfyCompanionConnected = false;
}

// Both reminders and chat share one notification handler. In particular
// a reminder initialization must not replace the secret-room rule.
const handlerModules = new WeakSet<object>();
export function installSharedNotificationHandler(module: Notifications): void {
  if (handlerModules.has(module)) return;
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
  handlerModules.add(module);
}
const receiptListenerModules = new WeakSet<object>();
async function notifications(): Promise<Notifications> {
  if (Platform.OS === 'web') throw new Error('Notifications are available in the iOS or Android app.');
  loaded ??= import('expo-notifications').then(async module => {
    installSharedNotificationHandler(module);
    if (!receiptListenerModules.has(module)) {
      module.addNotificationReceivedListener(notification => {
        void ackDeliveredPayload(notification.request.content.data).catch(() => false);
      });
      receiptListenerModules.add(module);
    }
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
  }).catch(error => { loaded = undefined; throw error; });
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
type RegisterAttempt = { controller: AbortController; scope: string | null; blockedScopes?: Set<string> };
type RegisterOnceResult = { permission: boolean; push: boolean; reason: ChatPushReason; retryable?: boolean };

async function registerChatNotificationsOnce(
  options?: { ask?: boolean },
  generation = registerGeneration,
  attempt?: RegisterAttempt,
): Promise<RegisterOnceResult> {
  if (Platform.OS === 'web') return { permission: false, push: false, reason: 'web' };
  const signal = attempt?.controller.signal;
  try {
    const module = await notifications();
    if (signal?.aborted || generation !== registerGeneration) return { permission: false, push: false, reason: 'server-error', retryable: false };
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
    const sessionScope = pushTokenPersistKey(session);
    if (attempt) {
      attempt.scope = sessionScope;
      if (attempt.blockedScopes?.has(sessionScope)) {
        attempt.controller.abort();
        return { permission: true, push: false, reason: 'server-error', retryable: false };
      }
    }
    const registrationKey = sha256(`${session}:${Platform.OS}:${tokenType}:${token}`);
    if (registrationKey === lastRegisteredKey && !pushTokenRepostDue(lastRegisteredAt, Date.now())) {
      return { permission: true, push: true, reason: 'registered' };
    }
    if (signal?.aborted || generation !== registerGeneration) return { permission: true, push: false, reason: 'server-error', retryable: false };
    const response = await notificationApiFetch(`${CALORIE_API_URL}/rooms/push-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
      body: JSON.stringify({ token, platform: Platform.OS, tokenType }),
      signal,
    }).catch(() => null);
    if (response?.ok) {
      if (signal?.aborted || generation !== registerGeneration) return { permission: true, push: false, reason: 'server-error', retryable: false };
      lastRegisteredToken = token;
      lastRegisteredTokenType = tokenType;
      lastRegisteredKey = registrationKey;
      lastRegisteredScope = sessionScope;
      lastRegisteredAt = Date.now();
      await persistRegisteredPushToken(session, token, tokenType, lastRegisteredAt);
      if (!tokenListenerStarted) {
        tokenListenerStarted = true;
        module.addPushTokenListener(() => { void registerChatNotifications({ ask: false }); });
      }
      return { permission: true, push: true, reason: 'registered' };
    }
    if (response && (response.status === 401 || response.status === 403)) {
      return { permission: true, push: false, reason: 'server-error', retryable: false };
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
 *
 * Register and unregister run on one serialized chain in call
 * order. The generation check alone could not stop a register
 * POST already in flight landing after the logout DELETE, which
 * registered the device again for the signed out account, and a
 * fast sign in could register before the old DELETE removed the
 * same device token for the new account. Logout captures its
 * session at call time, so a queued unregister never deletes
 * under the next account session.
 */
let registerGeneration = 0;
let registerInFlight: Promise<{ permission: boolean; push: boolean; reason: ChatPushReason }> | null = null;
const activeRegistrations = new Set<RegisterAttempt>();
const pushRegistrationChain = createTaskChain();

export function registerChatNotifications(options?: { ask?: boolean }): Promise<{ permission: boolean; push: boolean; reason: ChatPushReason }> {
  if (registerInFlight && !options?.ask) return registerInFlight;
  const generation = registerGeneration;
  const attempt: RegisterAttempt = { controller: new AbortController(), scope: null };
  activeRegistrations.add(attempt);
  const job = pushRegistrationChain.enqueue(async () => {
    try {
      if (attempt.controller.signal.aborted || generation !== registerGeneration) {
        return { permission: true, push: false, reason: 'server-error' as ChatPushReason };
      }
      await ensureChatDeliveredTask();
      void flushPendingDeliveredAcks().catch(() => undefined);
      let result = await registerChatNotificationsOnce(options, generation, attempt);
      for (const delay of [1500, 4000]) {
        if (attempt.controller.signal.aborted || generation !== registerGeneration) break;
        if (result.push || result.retryable === false || (result.reason !== 'token-error' && result.reason !== 'server-error' && result.reason !== 'no-session')) break;
        const waited = await abortableDelay(delay, attempt.controller.signal);
        if (!waited || attempt.controller.signal.aborted || generation !== registerGeneration) break;
        result = await registerChatNotificationsOnce({ ask: false }, generation, attempt);
      }
      const { retryable: _retryable, ...publicResult } = result;
      return publicResult;
    } finally {
      activeRegistrations.delete(attempt);
    }
  });
  registerInFlight = job;
  const clear = () => { if (registerInFlight === job) registerInFlight = null; };
  void job.then(clear, clear);
  return job;
}

export function unregisterChatNotifications(knownSession?: string): Promise<void> {
  // Session expiry passes the expiring token in before it is
  // cleared. Capture the session now, at call time: reading it
  // when the queued job runs could find the next account.
  const sessionPromise = knownSession
    ? Promise.resolve<string | null>(knownSession)
    : oracleSessionToken().catch(() => null);
  const knownScope = knownSession ? pushTokenPersistKey(knownSession) : null;
  // An expiry callback can arrive after the same device registered a
  // newer session, including on cold start while that newer session's
  // registration is still in flight and lastRegisteredScope is null.
  // Never abort that fresh registration or delete it.
  if (knownScope && lastRegisteredScope && lastRegisteredScope !== knownScope) {
    return pushRegistrationChain.enqueue(async () => { await clearPendingDeliveredAcks(knownSession); });
  }
  if (knownScope && !lastRegisteredScope && [...activeRegistrations].some(item => item.scope !== null && item.scope !== knownScope)) {
    for (const item of activeRegistrations) {
      if (item.scope === knownScope) item.controller.abort();
    }
    return pushRegistrationChain.enqueue(async () => { await clearPendingDeliveredAcks(knownSession); });
  }
  for (const item of activeRegistrations) {
    if (!knownScope || item.scope === knownScope) {
      item.controller.abort();
    } else if (item.scope === null) {
      item.blockedScopes ??= new Set();
      item.blockedScopes.add(knownScope);
    }
  }
  const unregisterCallGeneration = registerGeneration;
  if (!knownScope) {
    registerGeneration += 1;
    registerInFlight = null;
    seenMusicInvites.clear();
    seenChatBanners.clear();
    seenGameBanners.clear();
  }
  return pushRegistrationChain.enqueue(async () => {
    const session = await sessionPromise;
    if (session) await clearPendingDeliveredAcks(session);
    if (!session) return;
    const scope = pushTokenPersistKey(session);
    if (lastRegisteredScope && lastRegisteredScope !== scope) return;
    // A cold process can also have the newer session's persisted
    // registration, while the old callback still bears a valid token.
    const currentSession = await oracleSessionToken().catch(() => null);
    if (currentSession && currentSession !== session && await loadPersistedPushToken(currentSession)) return;
    if (knownScope && (!currentSession || currentSession === session)) {
      if (registerGeneration === unregisterCallGeneration) registerGeneration += 1;
      registerInFlight = null;
    }
    seenMusicInvites.clear();
    seenChatBanners.clear();
    seenGameBanners.clear();
    let token = lastRegisteredToken;
    let tokenType = lastRegisteredTokenType;
    lastRegisteredToken = null;
    lastRegisteredTokenType = null;
    lastRegisteredKey = null;
    lastRegisteredScope = null;
    lastRegisteredAt = 0;
    // Cold process: no in memory token. The persisted record
    // for this exact session carries it, with no permission
    // read, so a revoked permission cannot strand the server
    // row on logout.
    if (!token && session) {
      const persisted = await loadPersistedPushToken(session);
      if (persisted) {
        token = persisted.token;
        tokenType = persisted.tokenType;
      }
    }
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
    if (!token || !session) return;
    const removed = await notificationApiFetch(`${CALORIE_API_URL}/rooms/push-token`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
      body: JSON.stringify({ token, tokenType }),
    }).catch(() => null);
    // The persisted record goes only once the server confirms
    // the delete. A failed delete keeps it scoped to this
    // session for the next unregister try.
    if (removed?.ok) {
      await AsyncStorage.removeItem(pushTokenPersistKey(session)).catch(() => undefined);
    }
  });
}

// Runs inside the 401 path before the session token is cleared.
onOracleSessionExpired(async token => {
  await unregisterChatNotifications(token);
});

/** Sends a real server push to this account devices. Honest result only. */
export async function sendTestChatPush(): Promise<{ attempted: number; accepted: number; reason: string; failures?: Record<string, number> }> {
  // The permission sheet and registration retries can outlive this
  // account. Pin the test to the bearer the user had when tapping.
  const session = await oracleSessionToken().catch(() => null);
  if (!session) return { attempted: 0, accepted: 0, reason: 'no-session' };
  const registration = await registerChatNotifications();
  if (await oracleSessionToken().catch(() => null) !== session) return { attempted: 0, accepted: 0, reason: 'no-session' };
  if (!registration.push) return { attempted: 0, accepted: 0, reason: registration.reason };
  const response = await notificationApiFetch(`${CALORIE_API_URL}/rooms/push-test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
    body: '{}',
  }, PUSH_TEST_TIMEOUT_MS).catch(() => null);
  if (await oracleSessionToken().catch(() => null) !== session) return { attempted: 0, accepted: 0, reason: 'no-session' };
  const body = response?.body;
  if (!response?.ok || !body || typeof body !== 'object' || Array.isArray(body)) return { attempted: 0, accepted: 0, reason: 'server-error' };
  const attempted = body.attempted, accepted = body.accepted;
  if (typeof attempted !== 'number' || !Number.isSafeInteger(attempted) || attempted < 0 ||
      typeof accepted !== 'number' || !Number.isSafeInteger(accepted) || accepted < 0 || accepted > attempted) {
    return { attempted: 0, accepted: 0, reason: 'server-error' };
  }
  const failures = body.failures && typeof body.failures === 'object' && !Array.isArray(body.failures)
    ? Object.fromEntries(Object.entries(body.failures).filter(([, count]) => typeof count === 'number' && Number.isSafeInteger(count) && count >= 0)) as Record<string, number>
    : undefined;
  return { attempted, accepted, reason: 'sent', failures };
}

export async function clearChatBadge(): Promise<void> {
  if (Platform.OS === 'web') return;
  try { await (await notifications()).setBadgeCountAsync(0); } catch { /* best effort */ }
}

// Message ids already bannered in this process. The socket and a
// room refresh can report the same message, and both used to
// schedule a banner. The claim lands before scheduling, after
// permission is known, with no await between the recheck and the
// claim, so a concurrent duplicate always sees it.
const seenChatBanners = new Set<string>();
const seenMusicInvites = new Set<string>();
const seenGameBanners = new Set<string>();

function bannerOwnerGuard(expectedOwner?: string): () => boolean {
  const generation = ntfyGeneration;
  return () => generation === ntfyGeneration && (!notificationOwnerKnown ||
    (ntfyOwner !== undefined && (expectedOwner === undefined || expectedOwner === ntfyOwner)));
}

function claimSeenBanner(seen: Set<string>, id: string, max: number): boolean {
  if (seen.has(id)) return false;
  seen.add(id);
  while (seen.size > max) {
    const oldest = seen.values().next().value;
    if (oldest === undefined || oldest === id) break;
    seen.delete(oldest);
  }
  return true;
}

export async function notifyChatMessage(roomName: string, message: RoomMessage, me?: string, options?: { muted?: boolean; mentionNotifications?: boolean; secret?: boolean }): Promise<void> {
  const current = bannerOwnerGuard(me);
  if (!current()) return;
  const mentionedEarly = !!me && (message.mentions ?? []).includes(me);
  if (options?.muted && !(mentionedEarly && options.mentionNotifications !== false)) return;
  if (localBannerSuppressedByPush()) return;
  if (Platform.OS === 'web' || activeRoomId === message.roomId || isNtfyCompanionConnected()) return;
  const bannerKey = message.albumId && (message.albumCount ?? 0) > 1 ? `${message.roomId}:${message.userId}:${message.albumId}` : message.id;
  if (seenChatBanners.has(bannerKey)) return;
  try {
    const module = await notifications();
    if (!current() || !await permissionGranted(module, false) || !current()) return;
    // Recheck after the awaits: the room may have opened, push
    // registration may have landed, or a duplicate report may
    // have claimed this message while permission was loading.
    if (activeRoomId === message.roomId || localBannerSuppressedByPush() || isNtfyCompanionConnected()) return;
    if (!claimSeenBanner(seenChatBanners, bannerKey, 500)) return;
    const preview = message.kind === 'image' ? '📷 Photo sent'
      : message.kind === 'voice' ? '🎤 Voice note received'
      : message.kind === 'document' ? `📄 ${message.fileName || 'Document'} sent`
      : message.kind === 'video' ? '🎬 Video sent'
      : (message.text ?? '').slice(0, 120);
    const mentioned = !!me && (message.mentions ?? []).includes(me);
    const secret = options?.secret === true;
    try {
      await module.scheduleNotificationAsync({
        // Stable identifier, so a duplicate report replaces the
        // same banner instead of stacking a second one. The
        // secret identifier is a hash only: no room or message id
        // rides along in the notification request.
        identifier: secret
          ? `oakawol-steps-${sha256(bannerKey).slice(0, 24)}`
          : `oakawol-chat-${bannerKey}`,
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
    } catch {
      if (current()) seenChatBanners.delete(bannerKey);
    }
  } catch { /* notification is best effort */ }
}

// Local heads up while the app is alive but the room is not open.
// Closed app delivery uses the server push path when a token exists.
// The in room card works either way once the room is opened.
export async function notifyMusicInvite(roomId: string, invite: RoomMusicInvite, myUserId?: string, options?: { muted?: boolean; secret?: boolean }): Promise<void> {
  const current = bannerOwnerGuard(myUserId);
  if (!current()) return;
  if (options?.muted || localBannerSuppressedByPush()) return;
  if (Platform.OS === 'web' || activeRoomId === roomId || isNtfyCompanionConnected()) return;
  if (myUserId && invite.hostUserId === myUserId) return;
  if (myUserId && [...invite.accepted, ...invite.declined].some(person => person.userId === myUserId)) return;
  if (seenMusicInvites.has(invite.id)) return;
  try {
    const module = await notifications();
    if (!current() || !await permissionGranted(module, false) || !current()) return;
    // Recheck after the awaits and claim before scheduling, so
    // opening the room or a duplicate invite report during the
    // permission load cannot banner twice or into the open room.
    if (activeRoomId === roomId || localBannerSuppressedByPush() || isNtfyCompanionConnected()) return;
    if (!claimSeenBanner(seenMusicInvites, invite.id, 200)) return;
    const secret = options?.secret === true;
    try {
      await module.scheduleNotificationAsync({
        // Stable identifier: a duplicate replaces the same banner.
        // The secret identifier is a hash only, with no invite id
        // in the notification request, and it never changes per
        // report the way the old time based identifier did.
        identifier: secret
          ? `oakawol-steps-${sha256(invite.id).slice(0, 24)}`
          : `oakawol-music-${invite.id}`,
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
    } catch {
      if (current()) seenMusicInvites.delete(invite.id);
    }
  } catch { /* notification is best effort */ }
}

// Local fallback for a game move when push cannot deliver.
// The same gates as a chat banner apply here. A muted room
// stays quiet. An open room stays quiet. A fresh push
// registration or a connected companion stays quiet because
// that route carries the alert. A secret room says only
// Check your steps and its tap opens Home only.
export async function notifyGameMove(
  roomName: string,
  roomId: string,
  messageId: string,
  notice: { text: string; version: number },
  options?: { muted?: boolean; secret?: boolean },
): Promise<void> {
  const current = bannerOwnerGuard();
  if (!current()) return;
  if (options?.muted || localBannerSuppressedByPush()) return;
  if (Platform.OS === 'web' || activeRoomId === roomId || isNtfyCompanionConnected()) return;
  const version = Number.isFinite(notice.version) ? Math.floor(notice.version) : 0;
  const seenKey = `${messageId}:${version}`;
  if (seenGameBanners.has(seenKey)) return;
  try {
    const module = await notifications();
    if (!current() || !await permissionGranted(module, false) || !current()) return;
    if (activeRoomId === roomId || localBannerSuppressedByPush() || isNtfyCompanionConnected()) return;
    if (!claimSeenBanner(seenGameBanners, seenKey, 500)) return;
    const secret = options?.secret === true;
    try {
      await module.scheduleNotificationAsync({
        // Stable identifier per game version. A duplicate
        // report replaces the same banner. The secret form
        // is a hash only and names no room or game.
        identifier: secret
          ? `oakawol-steps-${sha256(seenKey).slice(0, 24)}`
          : `oakawol-game-${messageId}-${version}`,
        content: {
          title: secret ? SECRET_NOTIFICATION_TEXT : `🎮 ${roomName}`,
          body: secret ? SECRET_NOTIFICATION_TEXT : (notice.text || 'Your move in a game'),
          sound: 'default',
          data: secret
            ? secretNotificationData()
            : { url: '/chat', roomId, messageId },
          categoryIdentifier: secret ? 'oakawol-health' : 'oakawol-chat',
        },
        trigger: Platform.OS === 'android' ? { channelId: secret ? 'oakawol-steps' : 'oakawol-chat' } : null,
      });
    } catch {
      if (current()) seenGameBanners.delete(seenKey);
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
 * Cute step milestone notification once per goal each day.
 * Called when steps sync on app open or foreground, from the Android
 * background task, and from the iOS HealthKit background wake. Only the
 * highest newly crossed milestone is shown so a late first sync never
 * spams a pile of notifications. Milestones are marked seen only after
 * permission is confirmed and the notification is scheduled, so a
 * denied permission does not silently consume today's milestones.
 */
export function checkStepMilestones(steps: number | null, goal: number, accountId?: string, current: () => boolean = () => true): Promise<string | null> {
  // The queued work may start after midnight, even though its steps
  // were sampled for the previous day. Stamp the invocation day now.
  const checkedDay = localDate();
  const currentDay = () => current() && localDate() === checkedDay;
  const run = milestoneQueue.catch(() => undefined).then(async (): Promise<string | null> => {
    if (!currentDay() || Platform.OS === 'web' || steps === null || !hasCrossedStepMilestone(steps, goal)) return null;
    // Keep the deployed, unpadded storage key format for dedupe.
    const day = checkedDay.split('-').map(Number).join('-');
    const key = `@oakawol/step-milestones/${accountId || 'guest'}/${day}`;
    try {
      const storedSeen: unknown = JSON.parse(await AsyncStorage.getItem(key) || '[]');
      const seen = new Set<string>(boundedStepMilestoneSeen(Array.isArray(storedSeen) ? storedSeen : []));
      const highest = highestFreshStepMilestone(steps, goal, seen);
      if (!highest || !currentDay()) return null;
      const module = await notifications();
      if (!currentDay() || !await permissionGranted(module, false) || !currentDay()) return null;
      const copy = STEP_COPY[highest] ?? {
        title: '👣 Your steps keep adding up',
        body: `${steps.toLocaleString()} steps today. Great work. Keep going.`,
      };
      await module.scheduleNotificationAsync({
        identifier: `oakawol-steps-${accountId || 'guest'}-${day}-${stepMilestoneSeenKey(highest, goal)}`,
        content: {
          title: copy.title, body: copy.body, sound: 'default',
          data: { url: '/', stepMilestone: highest }, categoryIdentifier: 'oakawol-health',
        },
        trigger: Platform.OS === 'android' ? { channelId: 'oakawol-steps' } : null,
      });
      if (!currentDay()) return null;
      for (const item of crossedStepMilestoneSeenKeys(steps, goal)) seen.add(item);
      await AsyncStorage.setItem(key, JSON.stringify(boundedStepMilestoneSeen(seen)));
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

// The native last response may survive a listener remount. Remember
// handled or superseded startup responses for this process only, not
// later real live taps. Never clear native state unconditionally: a
// newer tap could arrive between lookup and clear.
const consumedStartupNotificationResponses = new Set<string>();
function rememberNotificationResponse(set: Set<string>, id: string): void {
  if (!id) return;
  set.delete(id);
  set.add(id);
  if (set.size > 256) set.delete(set.values().next().value!);
}

type TapResponse = { notification: { date?: number; request: { identifier: string; content: { data?: Record<string, unknown> } } } };
function responseDeliveryKey(response: TapResponse): string {
  const { request, date } = response.notification;
  // Daily reminders reuse their schedule identifier. Date identifies
  // this delivery, not the tap time; replay and live copies still match.
  return request.identifier && typeof date === 'number' && Number.isFinite(date)
    ? JSON.stringify([request.identifier, date]) : request.identifier;
}

export async function addNotificationTapListener(
  onTap: (url: string, roomId?: string) => void,
  options?: { isCurrent?: () => boolean; shouldReplayInitial?: () => boolean },
): Promise<() => void> {
  if (Platform.OS === 'web') return () => undefined;
  try {
    const module = await notifications();
    if (options?.isCurrent?.() === false) return () => undefined;
    let disposed = false;
    let sawLiveTap = false;
    const seen = new Set<string>();
    const handle = (response: TapResponse, replay = false): boolean => {
      if (disposed || options?.isCurrent?.() === false) return false;
      const identifier = responseDeliveryKey(response);
      if (seen.has(identifier) || (replay && consumedStartupNotificationResponses.has(identifier))) return false;
      rememberNotificationResponse(seen, identifier);
      const data = response.notification.request.content.data;
      // Secret alerts say only Check your steps. Their tap opens
      // Home only, never Social and never the secret room, and
      // leaves no pending room behind. That holds for the boolean
      // flag, the FCM string 'true', and older data that still
      // carries a chat url or a room id.
      if (isSecretNotificationData(data)) {
        rememberNotificationResponse(consumedStartupNotificationResponses, identifier);
        setPendingChatRoom(null);
        onTap(notificationTapUrl(data) ?? '/');
        return true;
      }
      const roomId = notificationTapRoomId(data);
      const url = notificationTapUrl(data);
      // Never set the pending room here. An unstamped set notified
      // Social at once and opened the room for whichever account
      // was signed in, before the bridge could stamp the account
      // the tap belongs to. The bridge stamps first, then the
      // listener opens it.
      if (url) {
        rememberNotificationResponse(consumedStartupNotificationResponses, identifier);
        onTap(url, roomId);
      }
      return Boolean(url);
    };
    // The native last-response lookup can be slow. Subscribe before
    // doing it, so a new tap is not lost while the old response loads.
    // A valid live tap supersedes the startup replay; duplicate
    // identifiers are still handled exactly once.
    const subscription = module.addNotificationResponseReceivedListener(response => {
      if (handle(response as never)) sawLiveTap = true;
    });
    // Return the subscription cleanup immediately, independently of
    // the native lookup. Its eventual response must not navigate an
    // unmounted listener or a bridge with a newer navigation intent.
    void Promise.resolve().then(() => module.getLastNotificationResponseAsync()).then(initial => {
      if (!initial || disposed || options?.isCurrent?.() === false) return;
      if (sawLiveTap || options?.shouldReplayInitial?.() === false) {
        rememberNotificationResponse(consumedStartupNotificationResponses, responseDeliveryKey(initial));
        return;
      }
      handle(initial as never, true);
    }).catch(() => undefined);
    return () => {
      if (disposed) return;
      disposed = true;
      subscription.remove();
    };
  } catch {
    return () => undefined;
  }
}
