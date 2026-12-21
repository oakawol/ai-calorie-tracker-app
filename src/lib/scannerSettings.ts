import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export type ScannerMode = 'proxy' | 'byok' | 'openai';
export interface ScannerSettings { mode: ScannerMode; hasApiKey: boolean; hasOpenAiKey: boolean; openAiBaseUrl: string; openAiModel: string }

const MODE_KEY = 'reshape.scanner.mode.v1';
const MODE_SOURCE_KEY = 'reshape.scanner.mode-source.v2';
const API_KEY = 'reshape.scanner.gemini-key.v1';
const OPENAI_KEY = 'reshape.scanner.openai-key.v1';
const OPENAI_BASE = 'reshape.scanner.openai-base.v1';
const OPENAI_MODEL = 'reshape.scanner.openai-model.v1';
export const DEFAULT_OPENAI_BASE = 'https://api.openai.com/v1';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const KEY_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
// A browser key stays in this page's memory. It is never written to browser storage.
let browserMode: ScannerMode = 'proxy';
let browserModeChosen = false;
let browserApiKey: string | null = null;
let browserOpenAi = { key: null as string | null, baseUrl: DEFAULT_OPENAI_BASE, model: DEFAULT_OPENAI_MODEL };
let pendingWrite: Promise<void> = Promise.resolve();

function isApiKey(value: string): boolean {
  const key = value.trim();
  return /^(AIza[A-Za-z0-9_-]{35}|AQ\.[A-Za-z0-9_-]{20,})$/.test(key) && !/placeholder|replace|example|your[_-]?key/i.test(key);
}

export function validOpenAiBaseUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    const local = ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
    if (url.username || url.password) return null;
    return url.toString().replace(/\/+$/, '');
  } catch { return null; }
}
function validOpenAiKey(value: string): boolean { return value.length >= 8 && value.length <= 500 && !/\s/.test(value); }
async function readConfiguration(): Promise<{ mode: ScannerMode; apiKey: string | null; openAiKey: string | null; openAiBaseUrl: string; openAiModel: string }> {
  if (Platform.OS === 'web') return { mode: browserModeChosen ? browserMode : 'proxy', apiKey: browserApiKey, openAiKey: browserOpenAi.key, openAiBaseUrl: browserOpenAi.baseUrl, openAiModel: browserOpenAi.model };
  try {
    const [mode, modeSource, apiKey, openAiKey, base, model] = await Promise.all([
      SecureStore.getItemAsync(MODE_KEY, KEY_OPTIONS),
      SecureStore.getItemAsync(MODE_SOURCE_KEY, KEY_OPTIONS),
      SecureStore.getItemAsync(API_KEY, KEY_OPTIONS),
      SecureStore.getItemAsync(OPENAI_KEY, KEY_OPTIONS),
      SecureStore.getItemAsync(OPENAI_BASE, KEY_OPTIONS),
      SecureStore.getItemAsync(OPENAI_MODEL, KEY_OPTIONS),
    ]);
    return { mode: modeSource === 'manual' && (mode === 'byok' || mode === 'openai') ? mode : 'proxy', apiKey: apiKey && isApiKey(apiKey) ? apiKey : null,
      openAiKey: openAiKey && validOpenAiKey(openAiKey) ? openAiKey : null,
      openAiBaseUrl: (base && validOpenAiBaseUrl(base)) || DEFAULT_OPENAI_BASE,
      openAiModel: model?.trim() ? model.trim().slice(0, 120) : DEFAULT_OPENAI_MODEL };
  } catch {
    throw new Error('Scanner settings are unavailable. Unlock your device and try again.');
  }
}

function writeInOrder(action: () => Promise<void>): Promise<void> {
  const operation = pendingWrite.then(action);
  pendingWrite = operation.catch(() => undefined);
  return operation;
}

export async function getScannerSettings(): Promise<ScannerSettings> {
  await pendingWrite;
  const config = await readConfiguration();
  return { mode: config.mode, hasApiKey: config.apiKey !== null, hasOpenAiKey: config.openAiKey !== null, openAiBaseUrl: config.openAiBaseUrl, openAiModel: config.openAiModel };
}

/** Used only by the scanner transport. Never render or log this value. */
export async function getScannerCredentials(): Promise<{ mode: ScannerMode; apiKey: string | null; openAiKey: string | null; openAiBaseUrl: string; openAiModel: string }> {
  await pendingWrite;
  return readConfiguration();
}

/** A blank key preserves a previously stored key; clearing is an explicit action. */
export async function saveScannerSettings(mode: ScannerMode, apiKey?: string, openAi?: { key?: string; baseUrl?: string; model?: string }): Promise<void> {
  if (mode !== 'proxy' && mode !== 'byok' && mode !== 'openai') throw new Error('Choose a valid meal scanner mode.');
  // Only the selected mode fields are validated and saved. The settings
  // screen keeps typed drafts for the hidden modes, and a stale or half
  // typed hidden field must never block saving the mode the user picked
  // or overwrite the stored setup for a mode they did not pick.
  const newKey = mode === 'byok' ? apiKey?.trim() : undefined;
  if (newKey && !isApiKey(newKey)) throw new Error('Enter a valid Google AI Studio API key.');
  const newOpenAiKey = mode === 'openai' ? openAi?.key?.trim() : undefined;
  if (newOpenAiKey && !validOpenAiKey(newOpenAiKey)) throw new Error('Enter a valid OpenAI compatible API key.');
  await writeInOrder(async () => {
    const previous = await readConfiguration();
    const nextKey = newKey || previous.apiKey;
    if (mode === 'byok' && !nextKey) throw new Error('Add your Google AI Studio API key to use your own scanner.');
    const nextOpenAiKey = newOpenAiKey || previous.openAiKey;
    const nextBase = mode === 'openai' && openAi?.baseUrl !== undefined
      ? validOpenAiBaseUrl(openAi.baseUrl)
      : previous.openAiBaseUrl;
    if (mode === 'openai' && !nextBase) throw new Error('Enter an https OpenAI compatible base URL.');
    const nextModel = mode === 'openai'
      ? (openAi?.model ?? previous.openAiModel).trim().slice(0, 120)
      : previous.openAiModel;
    if (mode === 'openai' && !nextOpenAiKey) throw new Error('Add your OpenAI compatible API key.');
    if (mode === 'openai' && !nextModel) throw new Error('Enter a vision model name.');
    if (Platform.OS === 'web') {
      browserApiKey = nextKey;
      browserOpenAi = { key: nextOpenAiKey, baseUrl: nextBase || DEFAULT_OPENAI_BASE, model: nextModel || DEFAULT_OPENAI_MODEL };
      browserMode = mode;
      browserModeChosen = true;
      return;
    }
    try {
      if (newKey) await SecureStore.setItemAsync(API_KEY, newKey, KEY_OPTIONS);
      if (newOpenAiKey) await SecureStore.setItemAsync(OPENAI_KEY, newOpenAiKey, KEY_OPTIONS);
      if (mode === 'openai') {
        await SecureStore.setItemAsync(OPENAI_BASE, nextBase!, KEY_OPTIONS);
        await SecureStore.setItemAsync(OPENAI_MODEL, nextModel || DEFAULT_OPENAI_MODEL, KEY_OPTIONS);
      }
      await SecureStore.setItemAsync(MODE_KEY, mode, KEY_OPTIONS);
      await SecureStore.setItemAsync(MODE_SOURCE_KEY, 'manual', KEY_OPTIONS);
    } catch {
      throw new Error('Could not save scanner settings securely. Please try again.');
    }
  });
}

export async function clearScannerApiKey(): Promise<void> {
  await writeInOrder(async () => {
    if (Platform.OS === 'web') {
      if (browserMode === 'byok') { browserMode = 'proxy'; browserModeChosen = false; }
      browserApiKey = null;
      return;
    }
    try {
      // Only fall back to the server scanner when the Gemini key was the
      // active mode. Removing an unused key must not silently switch an
      // OpenAI compatible setup back to proxy.
      const config = await readConfiguration();
      if (config.mode === 'byok') {
        await SecureStore.setItemAsync(MODE_KEY, 'proxy', KEY_OPTIONS);
        await SecureStore.deleteItemAsync(MODE_SOURCE_KEY, KEY_OPTIONS);
      }
      await SecureStore.deleteItemAsync(API_KEY, KEY_OPTIONS);
    } catch {
      throw new Error('Could not remove the scanner key. Unlock your device and try again.');
    }
  });
}


export async function testGeminiApiKey(apiKey?: string): Promise<void> {
  const candidate = apiKey?.trim() || (await getScannerCredentials()).apiKey;
  if (!candidate || !isApiKey(candidate)) throw new Error('Enter a valid Google AI Studio API key first.');
  let response: Response;
  try {
    response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': candidate },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with OK.' }] }], generationConfig: { maxOutputTokens: 4 } }),
    });
  } catch {
    throw new Error('Could not reach Google. Check your internet and try again.');
  }
  if (response.status === 400 || response.status === 401 || response.status === 403) throw new Error('Google rejected this key. Check the key and its API restrictions.');
  if (response.status === 429) throw new Error('This key works but its Gemini quota is unavailable right now.');
  if (!response.ok) throw new Error('Gemini test failed. Please try again later.');
}

export async function clearOpenAiKey(): Promise<void> {
  await writeInOrder(async () => {
    if (Platform.OS === 'web') { browserOpenAi = { ...browserOpenAi, key: null }; if (browserMode === 'openai') { browserMode = 'proxy'; browserModeChosen = false; } return; }
    const config = await readConfiguration();
    if (config.mode === 'openai') { await SecureStore.setItemAsync(MODE_KEY, 'proxy', KEY_OPTIONS); await SecureStore.deleteItemAsync(MODE_SOURCE_KEY, KEY_OPTIONS); }
    await SecureStore.deleteItemAsync(OPENAI_KEY, KEY_OPTIONS);
  });
}
export async function testOpenAiConnection(input?: { key?: string; baseUrl?: string; model?: string }): Promise<void> {
  const config = await getScannerCredentials();
  const key = input?.key?.trim() || config.openAiKey;
  const base = input?.baseUrl ? validOpenAiBaseUrl(input.baseUrl) : config.openAiBaseUrl;
  const model = (input?.model ?? config.openAiModel).trim();
  if (!key || !validOpenAiKey(key)) throw new Error('Enter a valid OpenAI compatible API key first.');
  if (!base) throw new Error('Enter an https OpenAI compatible base URL.');
  if (!model) throw new Error('Enter a vision model name.');
  let response: Response;
  try {
    response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply with OK.' }], max_tokens: 4 }),
    });
  } catch { throw new Error('Could not reach that provider. Check the base URL and internet.'); }
  if ([400, 401, 403, 404].includes(response.status)) throw new Error('Provider rejected the key, model or base URL.');
  if (response.status === 429) throw new Error('This key works but provider quota is unavailable right now.');
  if (!response.ok) throw new Error('Provider test failed. Please try again later.');
}

/**
 * Account boundary clear. Keys belong to whoever entered them so logout
 * and account switch and delete all remove every scanner secret and the
 * saved mode. The next person starts on the server scanner.
 */
export async function clearAllScannerSettings(): Promise<void> {
  await writeInOrder(async () => {
    browserMode = 'proxy';
    browserModeChosen = false;
    browserApiKey = null;
    browserOpenAi = { key: null, baseUrl: DEFAULT_OPENAI_BASE, model: DEFAULT_OPENAI_MODEL };
    if (Platform.OS === 'web') return;
    try {
      await Promise.all([
        SecureStore.deleteItemAsync(MODE_KEY, KEY_OPTIONS),
        SecureStore.deleteItemAsync(MODE_SOURCE_KEY, KEY_OPTIONS),
        SecureStore.deleteItemAsync(API_KEY, KEY_OPTIONS),
        SecureStore.deleteItemAsync(OPENAI_KEY, KEY_OPTIONS),
        SecureStore.deleteItemAsync(OPENAI_BASE, KEY_OPTIONS),
        SecureStore.deleteItemAsync(OPENAI_MODEL, KEY_OPTIONS),
      ]);
    } catch {
      throw new Error('Could not remove scanner settings. Unlock your device and try again.');
    }
  });
}
