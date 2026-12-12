import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export type ScannerMode = 'proxy' | 'byok';
export interface ScannerSettings { mode: ScannerMode; hasApiKey: boolean }

const MODE_KEY = 'reshape.scanner.mode.v1';
const API_KEY = 'reshape.scanner.gemini-key.v1';
const KEY_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
// A browser key stays in this page's memory. It is never written to browser storage.
let browserMode: ScannerMode = 'proxy';
let browserApiKey: string | null = null;
let pendingWrite: Promise<void> = Promise.resolve();

function isApiKey(value: string): boolean {
  return /^AIza[A-Za-z0-9_-]{35}$/.test(value) && !/placeholder|replace|example|your[_-]?key/i.test(value);
}

async function readConfiguration(): Promise<{ mode: ScannerMode; apiKey: string | null }> {
  if (Platform.OS === 'web') return { mode: browserMode, apiKey: browserApiKey };
  try {
    const [mode, apiKey] = await Promise.all([
      SecureStore.getItemAsync(MODE_KEY, KEY_OPTIONS),
      SecureStore.getItemAsync(API_KEY, KEY_OPTIONS),
    ]);
    return { mode: mode === 'byok' ? 'byok' : 'proxy', apiKey: apiKey && isApiKey(apiKey) ? apiKey : null };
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
  const { mode, apiKey } = await readConfiguration();
  return { mode, hasApiKey: apiKey !== null };
}

/** Used only by the scanner transport. Never render or log this value. */
export async function getScannerCredentials(): Promise<{ mode: ScannerMode; apiKey: string | null }> {
  await pendingWrite;
  return readConfiguration();
}

/** A blank key preserves a previously stored key; clearing is an explicit action. */
export async function saveScannerSettings(mode: ScannerMode, apiKey?: string): Promise<void> {
  if (mode !== 'proxy' && mode !== 'byok') throw new Error('Choose a valid meal scanner mode.');
  const newKey = apiKey?.trim();
  if (newKey && !isApiKey(newKey)) throw new Error('Enter a valid Google AI Studio API key.');
  await writeInOrder(async () => {
    const previous = await readConfiguration();
    const nextKey = newKey || previous.apiKey;
    if (mode === 'byok' && !nextKey) throw new Error('Add your Google AI Studio API key to use your own scanner.');
    if (Platform.OS === 'web') {
      browserApiKey = nextKey;
      browserMode = mode;
      return;
    }
    try {
      if (newKey) await SecureStore.setItemAsync(API_KEY, newKey, KEY_OPTIONS);
      await SecureStore.setItemAsync(MODE_KEY, mode, KEY_OPTIONS);
    } catch {
      throw new Error('Could not save scanner settings securely. Please try again.');
    }
  });
}

export async function clearScannerApiKey(): Promise<void> {
  await writeInOrder(async () => {
    if (Platform.OS === 'web') {
      browserMode = 'proxy';
      browserApiKey = null;
      return;
    }
    try {
      await SecureStore.setItemAsync(MODE_KEY, 'proxy', KEY_OPTIONS);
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
