import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { stripJpegMetadataBase64 } from '../../shared/mealPhoto';

export const CALORIE_API_URL = (process.env.EXPO_PUBLIC_CALORIE_API_URL || 'https://oakawol.online/calorie-api').replace(/\/+$/, '');
const TOKEN_KEY = 'reshape.oracle.session.v1';
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
let webToken: string | null = null;

export interface OracleUser { id: string; email: string }

async function getToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    try { return window.localStorage.getItem(TOKEN_KEY); } catch { return webToken; }
  }
  try { return await SecureStore.getItemAsync(TOKEN_KEY, OPTIONS); } catch { return null; }
}
async function setToken(token: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    webToken = token;
    try { token ? window.localStorage.setItem(TOKEN_KEY, token) : window.localStorage.removeItem(TOKEN_KEY); } catch { /* memory only */ }
    return;
  }
  if (token) await SecureStore.setItemAsync(TOKEN_KEY, token, OPTIONS);
  else await SecureStore.deleteItemAsync(TOKEN_KEY, OPTIONS);
}
async function call(path: string, init: RequestInit = {}, auth = false, timeoutMs = 30000): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined) };
  if (auth) {
    const token = await getToken();
    if (!token) throw new Error('Sign in again.');
    headers.Authorization = `Bearer ${token}`;
  }
  let response: Response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try { response = await fetch(`${CALORIE_API_URL}${path}`, { ...init, headers, signal: init.signal ?? controller.signal }); }
  catch {
    if (controller.signal.aborted) throw new Error('AI jawab dene me zyada time le raha hai. Phir se bhejo dabao. Tumhara message dobara nahi banega.');
    throw new Error('Oakawol server tak message nahi pahuncha. Internet check karke Phir se bhejo dabao.');
  } finally { clearTimeout(timer); }
  let body: Record<string, unknown> = {};
  try { body = await response.json() as Record<string, unknown>; } catch { /* empty */ }
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Request failed. Please try again.');
  return body;
}
export async function oracleSessionToken(): Promise<string | null> {
  return getToken();
}
export async function requestEmailOtp(email: string): Promise<void> {
  await call('/auth/otp/request', { method: 'POST', body: JSON.stringify({ email: email.trim().toLowerCase() }) });
}
export async function verifyEmailOtp(email: string, code: string): Promise<OracleUser> {
  const body = await call('/auth/otp/verify', { method: 'POST', body: JSON.stringify({ email: email.trim().toLowerCase(), code: code.trim() }) });
  const user = body.user as OracleUser;
  if (typeof body.token !== 'string' || !user?.id) throw new Error('Sign in could not finish. Please try again.');
  await setToken(body.token);
  return user;
}
export async function oracleCurrentUser(): Promise<OracleUser | null> {
  if (!await getToken()) return null;
  try {
    const body = await call('/me', {}, true);
    return body.user as OracleUser;
  } catch { await setToken(null); return null; }
}
export async function oracleLoadDiary<T>(): Promise<T | null> {
  const body = await call('/diary', {}, true);
  return (body.data as T | null) ?? null;
}
export async function oracleSaveDiary(data: unknown): Promise<void> {
  await call('/diary', { method: 'PUT', body: JSON.stringify({ data }) }, true);
}
export async function oracleLogout(): Promise<void> {
  try { await call('/auth/logout', { method: 'POST', body: '{}' }, true); } catch { /* clear locally anyway */ }
  await setToken(null);
}

export async function oracleUploadPhoto(rawBase64: string): Promise<string> {
  let imageBase64: string;
  try { imageBase64 = stripJpegMetadataBase64(rawBase64); }
  catch { throw new Error('That photo could not be saved. Try another photo, or take a fresh camera photo.'); }
  let body: Record<string, unknown>;
  try {
    body = await call('/photos', { method: 'POST', body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64 }) }, true);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/jpeg|photo/i.test(message) && !/storage is full|too many/i.test(message)) {
      throw new Error('That photo could not be saved. Try another photo, or take a fresh camera photo.');
    }
    throw error;
  }
  const photo = body.photo as { id?: string } | undefined;
  if (!photo?.id) throw new Error('Your meal photo could not be saved. Please try again.');
  return photo.id;
}
const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!, b = bytes[i + 1], c = bytes[i + 2];
    out += BASE64_CHARS[a >> 2];
    out += BASE64_CHARS[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? '=' : BASE64_CHARS[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? '=' : BASE64_CHARS[c & 63];
  }
  return out;
}
export async function oracleDownloadPhotoDataUri(photoId: string): Promise<string> {
  const token = await getToken();
  if (!token) throw new Error('Sign in again.');
  let response: Response;
  try {
    response = await fetch(`${CALORIE_API_URL}/photos/${encodeURIComponent(photoId)}`, { headers: { Authorization: `Bearer ${token}` } });
  } catch { throw new Error('Could not reach the Oakawol server.'); }
  if (!response.ok) throw new Error('This meal photo is not available.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  return `data:image/jpeg;base64,${bytesToBase64(bytes)}`;
}
export async function oracleDeletePhoto(photoId: string): Promise<void> {
  await call(`/photos/${encodeURIComponent(photoId)}`, { method: 'DELETE' }, true);
}
export async function oracleDeleteAccount(): Promise<void> {
  await call('/account', { method: 'DELETE' }, true);
  await setToken(null);
}

export async function oracleWeeklyReportPreference(): Promise<boolean> {
  const body = await call('/reports/weekly/preference', {}, true);
  return body.weeklyReportEmail !== false;
}
export async function oracleSetWeeklyReportPreference(enabled: boolean): Promise<boolean> {
  const body = await call('/reports/weekly/preference', { method: 'PUT', body: JSON.stringify({ enabled }) }, true);
  return body.weeklyReportEmail !== false;
}

export async function oracleGenerateFoodSprite(name: string): Promise<string> {
  const body = await call('/food-sprite', { method: 'POST', body: JSON.stringify({ name }) }, true);
  if (typeof body.key !== 'string' || !/^[a-f0-9]{64}$/.test(body.key)) throw new Error('Cute food image is not available.');
  return body.key;
}
export async function oracleDownloadFoodSpriteDataUri(key: string): Promise<string> {
  const token = await getToken();
  if (!token) throw new Error('Sign in again.');
  let response: Response;
  try {
    response = await fetch(`${CALORIE_API_URL}/food-sprite/${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${token}` } });
  } catch { throw new Error('Could not reach the Oakawol server.'); }
  if (!response.ok) throw new Error('This cute food image is not available.');
  const mime = response.headers.get('content-type')?.split(';')[0] || 'image/png';
  const bytes = new Uint8Array(await response.arrayBuffer());
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

/**
 * Server scanner transport. The Gemini key stays on Oracle; the app only
 * sends the meal photo, recording, or text with its Oakawol session token.
 */
export async function oracleScannerRequest(
  path: '/scanner/photo' | '/scanner/voice',
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  const token = await getToken();
  if (!token) {
    throw new Error('Sign in with your Oakawol email account to use the server scanner, or add your own Gemini key in Settings.');
  }
  let response: Response;
  try {
    response = await fetch(`${CALORIE_API_URL}${path}`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(signal?.aborted
      ? 'Meal scanning timed out. Please try again.'
      : 'Could not reach the Oakawol server scanner. Check your internet and try again.');
  }
  let payload: Record<string, unknown> = {};
  try { payload = await response.json() as Record<string, unknown>; } catch { /* empty */ }
  if (!response.ok) {
    throw new Error(typeof payload.error === 'string' && payload.error
      ? payload.error
      : 'The server scanner could not finish. Please try again.');
  }
  return payload;
}

export interface ChatMessage { id: string; role: 'user' | 'assistant'; content: string; createdAt: number; clientMessageId?: string }

export async function oracleChatHistory(): Promise<ChatMessage[]> {
  const body = await call('/chat/history', {}, true);
  return Array.isArray(body.messages) ? body.messages as ChatMessage[] : [];
}
export async function oracleClearChatHistory(): Promise<void> {
  await call('/chat/history', { method: 'DELETE' }, true);
}
export async function oracleSendChat(message: string, context: string, sessionId: string, clientMessageId: string): Promise<{ reply: string; messages: ChatMessage[] }> {
  const body = await call('/chat', {
    method: 'POST',
    body: JSON.stringify({ message, context, sessionId, clientMessageId }),
  }, true, 90000);
  if (typeof body.reply !== 'string' || !body.reply.trim()) throw new Error('AI se khaali jawab aaya. Phir se bhejo dabao. Tumhara message dobara nahi banega.');
  return { reply: body.reply, messages: Array.isArray(body.messages) ? body.messages as ChatMessage[] : [] };
}
