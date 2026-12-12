import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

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
async function call(path: string, init: RequestInit = {}, auth = false): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined) };
  if (auth) {
    const token = await getToken();
    if (!token) throw new Error('Sign in again.');
    headers.Authorization = `Bearer ${token}`;
  }
  let response: Response;
  try { response = await fetch(`${CALORIE_API_URL}${path}`, { ...init, headers }); }
  catch { throw new Error('Could not reach the Oakawol server. Check your internet and try again.'); }
  let body: Record<string, unknown> = {};
  try { body = await response.json() as Record<string, unknown>; } catch { /* empty */ }
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Request failed. Please try again.');
  return body;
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
