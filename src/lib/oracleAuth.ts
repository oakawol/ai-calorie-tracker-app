import * as SecureStore from 'expo-secure-store';
import { boundedTransport, TransportInterrupted } from './requestDeadline';
import { AppState, Platform } from 'react-native';
import { stripJpegMetadataBase64 } from '../../shared/mealPhoto';
import { sha256 } from '../../shared/sha256';
import { validateEnrichmentProfile, type FoodCompositionIdentity, type EnrichmentProfile } from '../../shared/micronutrientEnrichment';

export const CALORIE_API_URL = (process.env.EXPO_PUBLIC_CALORIE_API_URL || 'https://oakawol.online/calorie-api').replace(/\/+$/, '');
const TOKEN_KEY = 'reshape.oracle.session.v1';
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: Object.prototype.hasOwnProperty.call(SecureStore, 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY')
    ? SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
    : SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
let webToken: string | null = null;
let tokenWriteQueue: Promise<unknown> = Promise.resolve();

// Memory cache for the session token. Every API call used to cross the
// native bridge into secure storage. Now storage is read once per
// session. Writes and clears update memory at once. Going to the
// background marks the cache stale, so the next read is fresh from
// storage and a token changed outside this screen is picked up.
// undefined means unknown. null means known signed out.
let cachedToken: string | null | undefined;
let verifiedTokenOwner: { token: string; owner: string } | null = null;
let tokenGeneration = 0;
let tokenWriteGeneration = 0;
let tokenWritesPending = 0;
let tokenStorageUncertain = false;
let tokenReadInFlight: Promise<string | null> | null = null;

export interface OracleUser { id: string; email: string }

async function readTokenFromStore(): Promise<{ token: string | null; ok: boolean }> {
  if (Platform.OS === 'web') {
    try { return { token: window.localStorage.getItem(TOKEN_KEY), ok: true }; } catch { return { token: webToken, ok: true }; }
  }
  try { return { token: (await SecureStore.getItemAsync(TOKEN_KEY, OPTIONS)) || null, ok: true }; } catch { return { token: null, ok: false }; }
}
async function readToken(): Promise<string | null> {
  const result = await readTokenFromStore();
  if (!result.ok) throw new Error('Session storage unavailable');
  return result.token;
}
async function getToken(): Promise<string | null> {
  if (cachedToken !== undefined) return cachedToken;
  if (tokenWritesPending) { await tokenWriteQueue.catch(() => undefined); return getToken(); }
  if (tokenReadInFlight) return tokenReadInFlight;
  const generation = tokenGeneration;
  const holder: { job?: Promise<string | null> } = {};
  const job = (async () => {
    const { token, ok } = await readTokenFromStore();
    // A failed read is not proof of signed out. Only cache a real read.
    // A write, clear or background trip during the read wins over it.
    if (tokenGeneration === generation) {
      if (ok) cachedToken = token;
      return token;
    }
    if (cachedToken !== undefined) return cachedToken;
    if (tokenReadInFlight === holder.job) tokenReadInFlight = null;
    return getToken();
  })();
  holder.job = job;
  tokenReadInFlight = job;
  const clear = () => { if (tokenReadInFlight === job) tokenReadInFlight = null; };
  void job.then(clear, clear);
  return job;
}
async function writeToken(token: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    webToken = token;
    try {
      if (token) window.localStorage.setItem(TOKEN_KEY, token); else window.localStorage.removeItem(TOKEN_KEY);
      tokenStorageUncertain = false;
    } catch { tokenStorageUncertain = true; /* memory only */ }
    return;
  }
  if (token) await SecureStore.setItemAsync(TOKEN_KEY, token, OPTIONS);
  else {
    try { await SecureStore.deleteItemAsync(TOKEN_KEY, OPTIONS); }
    catch { await SecureStore.setItemAsync(TOKEN_KEY, '', OPTIONS); }
  }
  tokenStorageUncertain = false;
}
function queueTokenWrite(write: () => Promise<void>): Promise<void> {
  tokenWritesPending += 1;
  const pending = tokenWriteQueue.catch(() => undefined).then(write).finally(() => { tokenWritesPending -= 1; });
  tokenWriteQueue = pending;
  return pending;
}
async function setToken(token: string | null): Promise<void> {
  tokenGeneration += 1;
  const generation = ++tokenWriteGeneration;
  cachedToken = token;
  verifiedTokenOwner = null;
  await queueTokenWrite(async () => {
    try { await writeToken(token); }
    catch (error) {
      // Do not fall back to an older account's stored credential after
      // a failed sign-in. Keep the process signed out; attempt erasure.
      tokenStorageUncertain = true;
      if (tokenWriteGeneration === generation) {
        tokenGeneration += 1;
        cachedToken = null;
      }
      try { await writeToken(null); } catch { /* keep the in-memory revocation */ }
      throw error;
    }
  });
}
async function clearTokenIfSame(usedToken: string | null): Promise<void> {
  if (!usedToken) return;
  // A newer token in memory means this clear is for a dead session.
  // Keep the new one and skip storage work.
  if (cachedToken !== undefined && cachedToken !== usedToken) return;
  const writeGeneration = tokenWriteGeneration;
  const pending = queueTokenWrite(async () => {
    // A newer write was queued after this clear. Its intent wins.
    if (tokenWriteGeneration !== writeGeneration) return;
    let shouldClear: boolean;
    try {
      shouldClear = cachedToken !== undefined
        ? cachedToken === usedToken
        : await readToken() === usedToken;
    } catch {
      // Cannot prove a disk token belongs to this old request. Do not
      // erase an unknown credential, but keep the old session revoked
      // in this process until an explicit successful sign-in.
      if (tokenWriteGeneration === writeGeneration && cachedToken === undefined) {
        tokenGeneration += 1;
        cachedToken = null;
        tokenStorageUncertain = true;
      }
      return;
    }
    if (!shouldClear || tokenWriteGeneration !== writeGeneration) return;
    // Already inside the write queue, so write directly here.
    // Calling setToken would queue behind this job and deadlock.
    tokenGeneration += 1;
    cachedToken = null;
    try {
      await writeToken(null);
    } catch {
      // A locked secure store must never resurrect the locally revoked session.
      tokenStorageUncertain = true;
    }
  });
  await pending.catch(() => undefined);
}
// Session expiry hook. A 401 used to clear the token first, so the
// push unregister that ran after it had no session left to delete
// the device token with and the server kept pushing to a signed
// out phone. The chat notification service registers here and runs
// with the expiring token before the clear. Bounded so a hung
// unregister never hangs the request that found the expiry.
let sessionExpiredHandler: ((token: string) => Promise<void>) | null = null;
export function onOracleSessionExpired(handler: ((token: string) => Promise<void>) | null): void {
  sessionExpiredHandler = handler;
}
async function runSessionExpiredHandler(token: string | null): Promise<void> {
  if (!token || !sessionExpiredHandler) return;
  // A newer token in memory means this expiry is for a dead session
  // and the live session must keep its push registration.
  if (cachedToken !== undefined && cachedToken !== token) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      sessionExpiredHandler(token),
      new Promise<void>(resolve => { timer = setTimeout(resolve, 2500); }),
    ]);
  } catch { /* expiry clear still proceeds */ }
  finally { if (timer !== undefined) clearTimeout(timer); }
}
const expiryInFlight = new Map<string, Promise<void>>();
async function expireToken(usedToken: string | null): Promise<void> {
  if (!usedToken || (cachedToken !== undefined && cachedToken !== usedToken)) return;
  const existing = expiryInFlight.get(usedToken);
  if (existing) return existing;
  const job = Promise.resolve().then(async () => {
    await runSessionExpiredHandler(usedToken);
    await clearTokenIfSame(usedToken);
  });
  expiryInFlight.set(usedToken, job);
  try { await job; } finally { if (expiryInFlight.get(usedToken) === job) expiryInFlight.delete(usedToken); }
}
try {
  AppState?.addEventListener?.('change', state => {
    if (state === 'active' || tokenWritesPending || tokenStorageUncertain) return;
    tokenGeneration += 1;
    cachedToken = undefined;
    tokenReadInFlight = null;
  });
} catch { /* No app state in this runtime. Cache still updates on writes. */ }
async function call(path: string, init: RequestInit = {}, auth = false, timeoutMs = 30000, messages?: { timeout: string; network: string }, knownToken?: string): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined) };
  let usedToken: string | null = null;
  let result: { response: Response; body: Record<string, unknown>; validBody: boolean };
  try {
    result = await boundedTransport(async (signal, check) => {
      if (auth) {
        usedToken = knownToken ?? await getToken();
        check();
        if (!usedToken) throw new Error('Sign in again.');
        headers.Authorization = `Bearer ${usedToken}`;
      }
      let response: Response;
      try {
        response = await fetch(`${CALORIE_API_URL}${path}`, { ...init, headers, signal });
        check();
      } catch {
        check();
        throw new Error(messages?.network ?? 'Your message could not reach the Oakawol server. Check your internet and tap Send again.');
      }
      let body: Record<string, unknown> = {};
      let validBody = false;
      try {
        if (response.status === 204) validBody = true;
        else {
          const value: unknown = await response.json();
          check();
          if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
            body = value as Record<string, unknown>;
            validBody = true;
          }
        }
      } catch { check(); /* malformed JSON is handled below */ }
      return { response, body, validBody };
    }, timeoutMs, init.signal);
  } catch (error) {
    if (error instanceof TransportInterrupted) {
      if (error.reason === 'cancelled') throw new Error('AI processing cancelled.');
      throw new Error(messages?.timeout ?? 'AI is taking too long to reply. Tap Send again. Your message will not be duplicated.');
    }
    throw error;
  }
  const { response, body, validBody } = result;
  if (!response.ok) {
    if (auth && response.status === 401) {
      await expireToken(usedToken);
    }
    const error = new Error(typeof body.error === 'string' ? body.error : 'Request failed. Please try again.') as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  if (!validBody) throw new Error('The Oakawol server returned an invalid response. Please try again.');
  return body;
}
export async function oracleSessionToken(timeoutMs?: number, signal?: AbortSignal): Promise<string | null> {
  const read = getToken();
  if (timeoutMs === undefined && !signal) return read;
  const shared = tokenReadInFlight;
  const started = tokenGeneration;
  try {
    return await boundedTransport(() => read, timeoutMs, signal);
  } catch (error) {
    // A native read may never settle. A new socket attempt must not
    // rejoin it indefinitely. Retire only this read; a later credential,
    // different read or pending write remains authoritative.
    if (error instanceof TransportInterrupted && error.reason === 'timeout'
      && shared && tokenReadInFlight === shared && tokenGeneration === started) {
      tokenGeneration += 1;
      tokenReadInFlight = null;
    }
    throw error;
  }
}
const AUTH_MESSAGES = {
  timeout: 'Sign in is taking too long. Check your internet and try again.',
  network: 'Could not reach the Oakawol server. Check your internet and try again.',
};
export async function requestEmailOtp(email: string): Promise<void> {
  await call('/auth/otp/request', { method: 'POST', body: JSON.stringify({ email: email.trim().toLowerCase() }) }, false, 30000, AUTH_MESSAGES);
}
export async function verifyEmailOtp(email: string, code: string): Promise<OracleUser> {
  const body = await call('/auth/otp/verify', { method: 'POST', body: JSON.stringify({ email: email.trim().toLowerCase(), code: code.trim() }) }, false, 30000, AUTH_MESSAGES);
  const user = body.user as OracleUser;
  if (typeof body.token !== 'string' || !body.token || typeof user?.id !== 'string' || !user.id || typeof user.email !== 'string' || !user.email) throw new Error('Sign in could not finish. Please try again.');
  await setToken(body.token);
  await requireExpectedSession(body.token);
  verifiedTokenOwner = { token: body.token, owner: user.id };
  return user;
}
export async function oracleCurrentUser(expectedToken?: string): Promise<OracleUser | null> {
  const usedToken = expectedToken === undefined ? await getToken() : await requireExpectedSession(expectedToken);
  if (!usedToken) return null;
  try {
    const body = await call('/me', {}, true, 30000, AUTH_MESSAGES, usedToken);
    if (expectedToken !== undefined) await requireExpectedSession(expectedToken);
    const user = body.user as OracleUser | undefined;
    if (typeof user?.id !== 'string' || !user.id || typeof user.email !== 'string' || !user.email) {
      throw new Error('The Oakawol server returned an invalid account response. Please try again.');
    }
    if (await getToken() === usedToken) verifiedTokenOwner = { token: usedToken, owner: user.id };
    return user;
  } catch (error) {
    if ((error as { status?: number })?.status === 401) { await clearTokenIfSame(usedToken); return null; }
    throw error;
  }
}
export async function oracleLoadDiary<T>(expectedToken?: string): Promise<{ data: T | null; updatedAt: number | null }> {
  if (expectedToken !== undefined) await requireExpectedSession(expectedToken);
  const body = await call('/diary', {}, true, 30000, undefined, expectedToken);
  if (expectedToken !== undefined) await requireExpectedSession(expectedToken);
  if (body.data === null && body.updatedAt === null) return { data: null, updatedAt: null };
  if (body.data === null || typeof body.data !== 'object' || Array.isArray(body.data) ||
      typeof body.updatedAt !== 'number' || !Number.isSafeInteger(body.updatedAt) || body.updatedAt <= 0) {
    throw new Error('The Oakawol server returned an invalid diary response. Please try again.');
  }
  return { data: body.data as T, updatedAt: body.updatedAt };
}
export async function oracleSaveDiary(data: unknown, baseUpdatedAt?: number | null, dataJson?: string, expectedToken?: string): Promise<number | null> {
  const payload = dataJson ? `{"data":${dataJson},"baseUpdatedAt":${JSON.stringify(baseUpdatedAt ?? null)}}` : JSON.stringify({ data, baseUpdatedAt: baseUpdatedAt ?? null });
  if (expectedToken !== undefined) await requireExpectedSession(expectedToken);
  const body = await call('/diary', { method: 'PUT', body: payload }, true, 30000, undefined, expectedToken);
  if (expectedToken !== undefined) await requireExpectedSession(expectedToken);
  if (typeof body.updatedAt !== 'number' || !Number.isSafeInteger(body.updatedAt) || body.updatedAt <= 0) {
    throw new Error('The Oakawol server returned an invalid diary save response. Please try again.');
  }
  return body.updatedAt;
}
export async function oracleLogout(expectedToken?: string | null, localOnly = false): Promise<void> {
  const activeToken = await getToken();
  if (expectedToken !== undefined && activeToken !== expectedToken) throw new Error('Your account changed. Please try again.');
  const usedToken = activeToken;
  if (usedToken && !localOnly) {
    try { await call('/auth/logout', { method: 'POST', body: '{}' }, true, 30000, undefined, usedToken); } catch { /* clear locally anyway */ }
  }
  await clearTokenIfSame(usedToken);
}

// Private media operations must never adopt a newer account's token while
// waiting for image preparation, retry backoff or transport completion.
async function requireExpectedSession(expectedToken?: string): Promise<string> {
  const token = await getToken();
  if (expectedToken !== undefined && token !== expectedToken) throw new Error('Your account changed. Please try again.');
  if (!token) throw new Error('Sign in again.');
  return token;
}
export async function oracleSessionTokenForOwner(owner: string): Promise<string> {
  const token = await requireExpectedSession();
  if (verifiedTokenOwner?.token !== token) {
    const user = await oracleCurrentUser(token);
    if (user?.id !== owner) throw new Error('Your account changed. Please try again.');
  } else if (verifiedTokenOwner.owner !== owner) throw new Error('Your account changed. Please try again.');
  return requireExpectedSession(token);
}
export async function oracleUploadPhoto(rawBase64: string, expectedToken?: string): Promise<string> {
  const token = await requireExpectedSession(expectedToken);
  let imageBase64: string;
  try { imageBase64 = stripJpegMetadataBase64(rawBase64); }
  catch { throw new Error('That photo could not be saved. Try another photo, or take a fresh camera photo.'); }
  let body: Record<string, unknown>;
  try {
    try {
      body = await call('/photos', { method: 'POST', body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64 }) }, true, 60000, undefined, token);
    } catch (firstError) {
      const status = (firstError as { status?: number })?.status;
      if (status !== undefined && status !== 408 && status !== 429 && status < 500) throw firstError;
      await new Promise(resolve => setTimeout(resolve, 1200));
      await requireExpectedSession(token);
      body = await call('/photos', { method: 'POST', body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64 }) }, true, 60000, undefined, token);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/jpeg|photo/i.test(message) && !/storage is full|too many/i.test(message)) {
      throw new Error('That photo could not be saved. Try another photo, or take a fresh camera photo.');
    }
    throw error;
  }
  await requireExpectedSession(token);
  const photo = body.photo as { id?: string } | undefined;
  if (!photo?.id) throw new Error('Your meal photo could not be saved. Please try again.');
  return photo.id;
}
function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 32768) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
  }
  return btoa(chunks.join(''));
}
// The read callback runs inside the deadline. Returning the raw
// response used to clear the timer at headers and a stalled body
// then hung the download forever.
async function fetchWithTimeout<T>(
  url: string,
  init: RequestInit,
  read: (response: Response, check: () => void) => Promise<T>,
  timeoutMs = 20000,
): Promise<T> {
  return boundedTransport(async (signal, check) => {
    const response = await fetch(url, { ...init, signal });
    check();
    const value = await read(response, check);
    check();
    return value;
  }, timeoutMs, init.signal);
}
export async function oracleDownloadPhotoBytes(photoId: string): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const token = await getToken();
  if (!token) throw new Error('Sign in again.');
  try {
    return await fetchWithTimeout(
      `${CALORIE_API_URL}/photos/${encodeURIComponent(photoId)}`,
      { headers: { Authorization: `Bearer ${token}` } },
      async (response, check) => {
        if (!response.ok) { if (response.status === 401) await expireToken(token); throw new Error('This meal photo is not available.'); }
        const bytes = new Uint8Array(await response.arrayBuffer());
        check();
        return { bytes, mimeType: response.headers.get('content-type')?.split(';')[0] || 'image/jpeg' };
      },
    );
  } catch (error) {
    if (error instanceof Error && error.message === 'This meal photo is not available.') throw error;
    throw new Error('Could not reach the Oakawol server.');
  }
}
export async function oracleDownloadPhotoDataUri(photoId: string): Promise<string> {
  const { bytes, mimeType } = await oracleDownloadPhotoBytes(photoId);
  return `data:${mimeType};base64,${bytesToBase64(bytes)}`;
}
export async function oracleDeletePhoto(photoId: string, expectedToken?: string): Promise<void> {
  if (expectedToken !== undefined) await requireExpectedSession(expectedToken);
  await call(`/photos/${encodeURIComponent(photoId)}`, { method: 'DELETE' }, true, 30000, undefined, expectedToken);
}
export async function oracleDeleteAccount(expectedToken?: string): Promise<void> {
  const usedToken = await requireExpectedSession(expectedToken);
  await call('/account', { method: 'DELETE' }, true, 30000, undefined, usedToken);
  await clearTokenIfSame(usedToken);
}

async function weeklyReportPreference(init: RequestInit, expectedToken: string): Promise<boolean> {
  const token = await requireExpectedSession(expectedToken);
  const body = await call('/reports/weekly/preference', init, true, 30000, undefined, token);
  await requireExpectedSession(token);
  if (typeof body.weeklyReportEmail !== 'boolean') {
    throw new Error('The Oakawol server returned an invalid weekly report setting. Please try again.');
  }
  return body.weeklyReportEmail;
}
export function oracleWeeklyReportPreference(expectedToken: string): Promise<boolean> {
  return weeklyReportPreference({}, expectedToken);
}
export function oracleSetWeeklyReportPreference(enabled: boolean, expectedToken: string): Promise<boolean> {
  return weeklyReportPreference({ method: 'PUT', body: JSON.stringify({ enabled }) }, expectedToken);
}

/** Low priority request; explicit account-bound credential prevents a
 * background request from using another user's token after account switch. */
export async function oracleFoodMicronutrients(identity: FoodCompositionIdentity, token: string, signal?: AbortSignal): Promise<EnrichmentProfile> {
  const body = await call('/food-micronutrients', { method: 'POST', body: JSON.stringify({ identity }), signal }, true, 42000, undefined, token);
  const profile = validateEnrichmentProfile(body.profile, identity.basis);
  if (!profile) throw new Error('Invalid micronutrient estimate.');
  return profile;
}
export async function oracleGenerateFoodSprite(name: string, quantity = '1 serving'): Promise<string> {
  const body = await call('/food-sprite', { method: 'POST', body: JSON.stringify({ name, quantity }) }, true, 120000);
  if (typeof body.key !== 'string' || !/^[a-f0-9]{64}$/.test(body.key)) throw new Error('Food image is not available.');
  return body.key;
}
export async function oracleDownloadFoodSpriteDataUri(key: string): Promise<string> {
  const token = await getToken();
  if (!token) throw new Error('Sign in again.');
  try {
    return await fetchWithTimeout(
      `${CALORIE_API_URL}/food-sprite/${encodeURIComponent(key)}`,
      { headers: { Authorization: `Bearer ${token}` } },
      async (response, check) => {
        if (!response.ok) { if (response.status === 401) await expireToken(token); throw new Error('This food image is not available.'); }
        const mime = response.headers.get('content-type')?.split(';')[0] || 'image/png';
        const bytes = new Uint8Array(await response.arrayBuffer());
        check();
        return `data:${mime};base64,${bytesToBase64(bytes)}`;
      },
    );
  } catch (error) {
    if (error instanceof Error && error.message === 'This food image is not available.') throw error;
    throw new Error('Could not reach the Oakawol server.');
  }
}

/**
 * Server scanner transport. The Gemini key stays on Oracle; the app only
 * sends the meal photo, recording, or text with its Oakawol session token.
 */
export async function oracleScannerRequest(
  path: '/scanner/photo' | '/scanner/voice' | '/scanner/identity' | '/scanner/photo/refinement',
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  let token: string | null = null;
  let result: { response: Response; payload: Record<string, unknown>; validPayload: boolean };
  try {
    result = await boundedTransport(async (requestSignal, check) => {
      token = await getToken();
      check();
      if (!token) {
        throw new Error('Sign in with your Oakawol email account to use the server scanner, or add your own Gemini key in Settings.');
      }
      let response: Response;
      try {
        response = await fetch(`${CALORIE_API_URL}${path}`, {
          method: 'POST',
          signal: requestSignal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(body),
        });
        check();
      } catch {
        check();
        throw new Error('Could not reach the Oakawol server scanner. Check your internet and try again.');
      }
      let payload: Record<string, unknown> = {};
      let validPayload = false;
      try {
        const value: unknown = await response.json();
        check();
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
          payload = value as Record<string, unknown>;
          validPayload = true;
        }
      } catch { check(); /* handled below */ }
      return { response, payload, validPayload };
    }, undefined, signal);
  } catch (error) {
    if (error instanceof TransportInterrupted) throw new Error('Meal scanning timed out. Please try again.');
    throw error;
  }
  const { response, payload, validPayload } = result;
  if (!response.ok) {
    if (response.status === 401) await expireToken(token);
    const error = new Error(typeof payload.error === 'string' && payload.error
      ? payload.error
      : 'The server scanner could not finish. Please try again.') as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  if (!validPayload) throw new Error('The server scanner returned an invalid response. Please try again.');
  return payload;
}

export interface ChatMessage { id: string; role: 'user' | 'assistant'; content: string; createdAt: number; clientMessageId?: string; conversationId?: string }

export type ChatMode = 'fast' | 'smart';
export interface ChatConversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  lastMessage: string | null;
}
export interface ChatImageInput { mimeType: string; dataBase64: string }
export interface OracleSendChatOptions {
  conversationId?: string | null;
  mode?: ChatMode;
  image?: ChatImageInput;
  signal?: AbortSignal;
}
export interface OracleSendChatResult {
  reply: string;
  messages: ChatMessage[];
  conversationId: string | null;
  conversation: ChatConversation | null;
  provider: string | null;
  modeUsed: ChatMode | 'photo' | null;
  smartAvailable: boolean;
  model?: string;
  duplicate?: boolean;
}

/**
 * Coach list cache for conversations and memories. Focus returns,
 * drawer opens and the refresh after every reply used to refetch both
 * lists over the network each time. A list now stays fresh for sixty
 * seconds, concurrent callers share one in flight request, and every
 * change (create, rename, delete, send, memory edit) invalidates the
 * cache so the next read, forced or not, fetches the new list. The
 * generation counter keeps a request that started before a change
 * from being joined after it or from caching its stale result.
 * Keyed by session token hash, so an account switch never serves the
 * previous account's list.
 */
const COACH_LIST_TTL_MS = 60_000;
interface CoachListState<T> {
  cache: { key: string; at: number; value: T } | null;
  inFlight: { key: string; generation: number; forced: boolean; job: Promise<T> } | null;
  generation: number;
}
function createCoachListState<T>(): CoachListState<T> {
  return { cache: null, inFlight: null, generation: 0 };
}
function invalidateCoachList<T>(state: CoachListState<T>): void {
  state.generation += 1;
  state.cache = null;
}
async function coachList<T>(
  state: CoachListState<T>,
  force: boolean,
  load: (token: string, timeoutMs: number) => Promise<T>,
): Promise<T> {
  // Include cold secure-storage reads in the existing request budget.
  // A timed-out read may still warm the token cache, but not dispatch a
  // later request. Fast memory reads need no additional timer.
  const timeoutMs = 30_000;
  const started = performance.now();
  const token = cachedToken !== undefined ? cachedToken
    : await oracleSessionToken(timeoutMs).catch(error => {
      if (error instanceof TransportInterrupted) throw new Error('Coach history took too long to load. Please try again.');
      throw error;
    });
  if (!token) throw new Error('Sign in again.');
  const key = sha256(token).slice(0, 24);
  const inFlight = state.inFlight;
  if (inFlight?.key === key && inFlight.generation === state.generation && (!force || inFlight.forced)) {
    return inFlight.job;
  }
  if (force) {
    state.generation += 1;
    state.cache = null;
  } else if (state.cache?.key === key) {
    const age = Date.now() - state.cache.at;
    if (age >= 0 && age < COACH_LIST_TTL_MS) return state.cache.value;
  }
  const remaining = Math.ceil(timeoutMs - (performance.now() - started));
  if (remaining <= 0) throw new Error('Coach history took too long to load. Please try again.');
  const generation = state.generation;
  const job = (async () => {
    const value = await load(token, remaining);
    if (state.generation === generation) state.cache = { key, at: Date.now(), value };
    return value;
  })();
  state.inFlight = { key, generation, forced: force, job };
  const clear = () => { if (state.inFlight?.job === job) state.inFlight = null; };
  void job.then(clear, clear);
  return job;
}
const conversationsState = createCoachListState<{ conversations: ChatConversation[]; smartAvailable: boolean }>();
const memoriesState = createCoachListState<CoachMemory[]>();

export async function oracleChatHistory(): Promise<ChatMessage[]> {
  const body = await call('/chat/history', {}, true);
  return Array.isArray(body.messages) ? body.messages as ChatMessage[] : [];
}
export async function oracleClearChatHistory(): Promise<void> {
  try {
    await call('/chat/history', { method: 'DELETE' }, true);
  } finally {
    invalidateCoachList(conversationsState);
  }
}
export async function oracleChatConversations(
  options: { force?: boolean } = {},
): Promise<{ conversations: ChatConversation[]; smartAvailable: boolean }> {
  return coachList(conversationsState, options.force === true, async (token, remaining) => {
    const body = await call('/chat/conversations', {}, true, remaining, undefined, token);
    return {
      conversations: Array.isArray(body.conversations) ? body.conversations as ChatConversation[] : [],
      smartAvailable: body.smartAvailable === true,
    };
  });
}
export async function oracleCreateChatConversation(): Promise<ChatConversation> {
  try {
    const body = await call('/chat/conversations', { method: 'POST', body: '{}' }, true);
    const conversation = body.conversation as ChatConversation | undefined;
    if (!conversation?.id) throw new Error('A new chat could not be started. Please try again shortly.');
    return conversation;
  } finally {
    invalidateCoachList(conversationsState);
  }
}
export async function oracleChatConversationMessages(
  id: string,
  options: { limit?: number; before?: number; beforeId?: string } = {},
): Promise<{ conversation: ChatConversation | null; messages: ChatMessage[]; hasMore: boolean; smartAvailable: boolean }> {
  const params = new URLSearchParams();
  params.set('limit', String(options.limit ?? 20));
  if (options.before && options.before > 0) params.set('before', String(Math.floor(options.before)));
  if (options.beforeId) params.set('beforeId', options.beforeId);
  const body = await call(`/chat/conversations/${encodeURIComponent(id)}?${params.toString()}`, {}, true);
  return {
    conversation: (body.conversation as ChatConversation | undefined) ?? null,
    messages: Array.isArray(body.messages) ? body.messages as ChatMessage[] : [],
    hasMore: body.hasMore === true,
    smartAvailable: body.smartAvailable === true,
  };
}
export async function oracleRenameChatConversation(id: string, title: string): Promise<ChatConversation> {
  try {
    const body = await call(`/chat/conversations/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ title }),
    }, true);
    const conversation = body.conversation as ChatConversation | undefined;
    if (!conversation?.id) throw new Error('The name could not be changed. Please try again shortly.');
    return conversation;
  } finally {
    invalidateCoachList(conversationsState);
  }
}
export async function oracleDeleteChatConversation(id: string): Promise<void> {
  try {
    await call(`/chat/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' }, true);
  } finally {
    invalidateCoachList(conversationsState);
  }
}
export async function oracleSendChat(
  message: string,
  context: string,
  sessionId: string,
  clientMessageId: string,
  options: OracleSendChatOptions = {},
): Promise<OracleSendChatResult> {
  try {
    return await oracleSendChatOnce(message, context, sessionId, clientMessageId, options);
  } finally {
    // A send can create a conversation, retitle it, move it to the top
    // and save a coach memory, even when the reply then fails. Both
    // lists must refetch after it, never serve the pre send cache.
    invalidateCoachList(conversationsState);
    invalidateCoachList(memoriesState);
  }
}
async function oracleSendChatOnce(
  message: string,
  context: string,
  sessionId: string,
  clientMessageId: string,
  options: OracleSendChatOptions = {},
): Promise<OracleSendChatResult> {
  const payload: Record<string, unknown> = { message, context, sessionId, clientMessageId };
  if (options.conversationId) payload.conversationId = options.conversationId;
  if (options.mode) payload.mode = options.mode;
  if (options.image) payload.image = options.image;
  const body = await call('/chat', {
    method: 'POST',
    body: JSON.stringify(payload),
    signal: options.signal,
  }, true, 90000);
  if (typeof body.reply !== 'string' || !body.reply.trim()) throw new Error('AI sent an empty reply. Tap Send again. Your message will not be duplicated.');
  const conversation = (body.conversation as ChatConversation | undefined) ?? null;
  const modeUsed = body.modeUsed === 'fast' || body.modeUsed === 'smart' || body.modeUsed === 'photo'
    ? body.modeUsed
    : null;
  return {
    reply: body.reply,
    messages: Array.isArray(body.messages) ? body.messages as ChatMessage[] : [],
    conversationId: typeof body.conversationId === 'string' ? body.conversationId : conversation?.id ?? null,
    conversation,
    provider: typeof body.provider === 'string' ? body.provider : null,
    modeUsed,
    smartAvailable: body.smartAvailable === true,
    model: typeof body.model === 'string' ? body.model : undefined,
    duplicate: body.duplicate === true ? true : undefined,
  };
}
export async function oracleTranscribeChatAudio(mimeType: string, audioBase64: string, signal?: AbortSignal): Promise<string> {
  const body = await call('/chat/transcribe', {
    method: 'POST',
    body: JSON.stringify({ mimeType, audioBase64 }),
    signal,
  }, true, 90000);
  if (typeof body.transcript !== 'string' || !body.transcript.trim()) {
    throw new Error('Nothing was heard. Please speak again.');
  }
  return body.transcript;
}


export interface CoachMemory {
  id: string;
  text: string;
  createdAt: number;
  updatedAt: number;
}
export type OracleCoachMemory = CoachMemory;
export interface CoachMemoryInput { text: string }

function coachMemoryText(input: string | CoachMemoryInput): string {
  const text = (typeof input === 'string' ? input : input?.text ?? '').replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('Write the memory first.');
  if (text.length > 1000) throw new Error('Keep each memory under 1,000 characters.');
  return text;
}

function coachMemoryTimestamp(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function parseCoachMemory(value: unknown): CoachMemory | null {
  if (!value || typeof value !== 'object') return null;
  const memory = value as Record<string, unknown>;
  const text = [memory.text, memory.content, memory.memory]
    .find(candidate => typeof candidate === 'string' && candidate.trim());
  if (typeof memory.id !== 'string' || !memory.id || typeof text !== 'string') return null;
  const createdAt = coachMemoryTimestamp(memory.createdAt);
  return {
    id: memory.id,
    text: text.trim(),
    createdAt,
    updatedAt: coachMemoryTimestamp(memory.updatedAt) || createdAt,
  };
}

function requireCoachMemory(body: Record<string, unknown>): CoachMemory {
  const memory = parseCoachMemory(body.memory ?? body);
  if (!memory) throw new Error('That memory could not be saved. Please try again.');
  return memory;
}

export async function oracleListCoachMemories(
  options: { force?: boolean } = {},
): Promise<CoachMemory[]> {
  return coachList(memoriesState, options.force === true, async (token, remaining) => {
    const body = await call('/chat/memory', {}, true, remaining, undefined, token);
    const memories = Array.isArray(body.memories) ? body.memories : Array.isArray(body.items) ? body.items : [];
    return memories
      .map(parseCoachMemory)
      .filter((memory): memory is CoachMemory => memory !== null);
  });
}

export async function oracleCreateCoachMemory(input: string | CoachMemoryInput): Promise<CoachMemory> {
  const text = coachMemoryText(input);
  try {
    const body = await call('/chat/memory', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }, true);
    return requireCoachMemory(body);
  } finally {
    invalidateCoachList(memoriesState);
  }
}

export async function oracleUpdateCoachMemory(id: string, input: string | CoachMemoryInput): Promise<CoachMemory> {
  if (!id.trim()) throw new Error('That memory is no longer saved.');
  const text = coachMemoryText(input);
  try {
    const body = await call(`/chat/memory/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ text }),
    }, true);
    return requireCoachMemory(body);
  } finally {
    invalidateCoachList(memoriesState);
  }
}

export async function oracleDeleteCoachMemory(id: string): Promise<void> {
  if (!id.trim()) throw new Error('That memory is no longer saved.');
  try {
    await call(`/chat/memory/${encodeURIComponent(id)}`, { method: 'DELETE' }, true);
  } finally {
    invalidateCoachList(memoriesState);
  }
}

export async function oracleUploadProfilePhoto(rawBase64: string, expectedToken?: string): Promise<number> {
  const token = await requireExpectedSession(expectedToken);
  let imageBase64: string;
  // Best effort only. The server strips metadata and crops square itself,
  // so a normal photo must never fail here just because local parsing did.
  try { imageBase64 = stripJpegMetadataBase64(rawBase64); }
  catch { imageBase64 = rawBase64; }
  const body = await call('/profile-photo', { method: 'POST', body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64 }) }, true, 30000, undefined, token);
  await requireExpectedSession(token);
  if (typeof body.updatedAt !== 'number') throw new Error('Your profile photo could not be saved. Please try again.');
  return body.updatedAt;
}

export async function oracleDeleteProfilePhoto(expectedToken?: string): Promise<void> {
  if (expectedToken !== undefined) await requireExpectedSession(expectedToken);
  await call('/profile-photo', { method: 'DELETE' }, true, 30000, undefined, expectedToken);
  if (expectedToken !== undefined) await requireExpectedSession(expectedToken);
}

export async function oracleDownloadProfilePhotoBytes(userId: string, updatedAt: number): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const token = await getToken();
  if (!token) throw new Error('Sign in again.');
  try {
    return await fetchWithTimeout(
      `${CALORIE_API_URL}/profile-photo/${encodeURIComponent(userId)}?v=${encodeURIComponent(String(updatedAt))}`,
      { headers: { Authorization: `Bearer ${token}` } },
      async (response, check) => {
        if (!response.ok) { if (response.status === 401) await expireToken(token); throw new Error('This profile photo is not available.'); }
        const bytes = new Uint8Array(await response.arrayBuffer());
        check();
        return { bytes, mimeType: response.headers.get('content-type')?.split(';')[0] || 'image/jpeg' };
      },
    );
  } catch (error) {
    if (error instanceof Error && error.message === 'This profile photo is not available.') throw error;
    throw new Error('Could not reach the Oakawol server.');
  }
}

export async function oracleDownloadProfilePhotoDataUri(userId: string, updatedAt: number): Promise<string> {
  const { bytes } = await oracleDownloadProfilePhotoBytes(userId, updatedAt);
  return `data:image/jpeg;base64,${bytesToBase64(bytes)}`;
}
