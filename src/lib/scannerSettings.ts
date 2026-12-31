import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { MAX_OPENAI_MODEL_LENGTH, openAiReplyText } from '../../shared/openAiContent';
import { discardResponseBody, fetchOpenAiChatCompletions, readScannerReply } from './openAiChat';
import { runUntilInterrupted } from './requestDeadline';
export { MAX_OPENAI_MODEL_LENGTH };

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
    // A query or hash can carry a secret and breaks the path join for
    // chat completions. Reject it instead of storing or sending it.
    if (url.search || url.hash) return null;
    // A pasted full chat endpoint is a common setup. Keeping it
    // would double the ending on every request, so the stored
    // base keeps only the part before that ending, even when the
    // ending was pasted twice.
    let path = url.pathname.replace(/\/+$/, '');
    while (/\/chat\/completions$/i.test(path)) {
      path = path.replace(/\/chat\/completions$/i, '').replace(/\/+$/, '');
    }
    url.pathname = path || '/';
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
      openAiModel: model?.trim() ? model.trim() : DEFAULT_OPENAI_MODEL };
  } catch {
    throw new Error('Scanner settings are unavailable. Unlock your device and try again.');
  }
}

function writeInOrder(action: () => Promise<void>): Promise<void> {
  const operation = pendingWrite.then(action);
  pendingWrite = operation.catch(() => undefined);
  return operation;
}

export interface ScannerDraftDirty {
  mode: boolean;
  baseUrl: boolean;
  model: boolean;
}

/**
 * Focus reload merge for the settings screen. Saved truth always
 * refreshes, so the check mark and saved key notes stay honest, but a
 * field the user edited and has not saved yet keeps the draft value.
 * Typed keys are never part of saved settings, so the screen simply
 * does not touch them on focus and an unsaved key draft survives.
 */
export function scannerFocusSync(
  saved: ScannerSettings,
  draft: { mode: ScannerMode; baseUrl: string; model: string },
  dirty: ScannerDraftDirty,
): { mode: ScannerMode; savedMode: ScannerMode; hasApiKey: boolean; hasOpenAiKey: boolean; baseUrl: string; model: string } {
  return {
    mode: dirty.mode ? draft.mode : saved.mode,
    savedMode: saved.mode,
    hasApiKey: saved.hasApiKey,
    hasOpenAiKey: saved.hasOpenAiKey,
    baseUrl: dirty.baseUrl ? draft.baseUrl : saved.openAiBaseUrl,
    model: dirty.model ? draft.model : saved.openAiModel,
  };
}

/**
 * Privacy copy for the mode on screen. Each mode names only where its
 * own scans go, so the server mode never claims a key goes to Google
 * and the provider mode never claims Google receives anything. An
 * unsaved pick says plainly that it is not active yet.
 */
export function scannerPrivacyLines(mode: ScannerMode, savedMode: ScannerMode, isWeb: boolean): string[] {
  const lines = mode === 'proxy'
    ? [
        'Server scanner runs on your private server and needs your Oakawol email sign in. No key is needed for it.',
        isWeb
          ? 'Meal photos, typed meals and voice recordings go to your private server for scanning. Saved keys stay in this browser memory until you remove them or reload and are not used by Server scanner.'
          : 'Meal photos, typed meals and voice recordings go to your private server for scanning. Saved keys stay on this device until you remove them and are not used by Server scanner.',
      ]
    : mode === 'byok'
      ? [
          'No Gemini key is built into this app. Get a free key from Google AI Studio, then paste it here.',
          'With your own key, meal photos, typed meals and voice recordings are sent directly to Google and use your personal API quota.',
          isWeb
            ? 'In this browser, your key stays in memory and clears on reload.'
            : 'Your key stays in secure device storage and is sent to Google when scanning.',
        ]
      : [
          'Works with OpenAI, OpenRouter, Groq, Together and other OpenAI compatible APIs. Pick a model that supports images and JSON replies. The test button checks text only and does not prove photo support.',
          'Photos and typed meals go only to your provider. Voice recording needs Server scanner or your Gemini key.',
          isWeb
            ? 'In this browser, your key stays in memory and clears on reload.'
            : 'Your key stays in secure device storage and is sent only to your provider when scanning.',
        ];
  if (mode !== savedMode) lines.push('This choice is not active until you save scanner settings.');
  return lines;
}

interface SecureEntry {
  key: string;
  value: string | null;
}

/**
 * All or nothing secure store write for one save or clear. Every
 * touched key is snapshotted raw first, then written in caller order.
 * Save puts the mode last as the commit point. Clear puts the mode
 * first, so a crash mid clear leaves the safe server scanner with a
 * key still to remove, never a key mode with no key. If any write
 * throws, every
 * attempted key is restored to its raw previous value in reverse
 * order, including the write that threw because it may have landed.
 * Restoring raw values keeps legacy and hidden mode setup exact.
 */
async function writeSecureEntriesWithRollback(entries: SecureEntry[], failureMessage: string): Promise<void> {
  let previous: (string | null)[];
  try {
    previous = await Promise.all(entries.map(entry => SecureStore.getItemAsync(entry.key, KEY_OPTIONS)));
  } catch {
    throw new Error(failureMessage);
  }
  const attempted: number[] = [];
  try {
    for (let index = 0; index < entries.length; index += 1) {
      attempted.push(index);
      const entry = entries[index]!;
      if (entry.value === null) await SecureStore.deleteItemAsync(entry.key, KEY_OPTIONS);
      else await SecureStore.setItemAsync(entry.key, entry.value, KEY_OPTIONS);
    }
  } catch {
    for (const index of [...attempted].reverse()) {
      try {
        const old = previous[index] ?? null;
        if (old === null) await SecureStore.deleteItemAsync(entries[index]!.key, KEY_OPTIONS);
        else await SecureStore.setItemAsync(entries[index]!.key, old, KEY_OPTIONS);
      } catch {
        // Best effort per key. Keep restoring the rest so one stuck
        // key cannot leave every other key half saved.
      }
    }
    throw new Error(failureMessage);
  }
}

type ScannerConfiguration = Awaited<ReturnType<typeof readConfiguration>>;
let reading: { writes: Promise<void>; promise: Promise<ScannerConfiguration | null> } | null = null;

// Identity and the full estimate start together. Share only their current native
// read, never a settled key, a failed read, or a read from before a settings write.
function readForWrites(writes: Promise<void>): Promise<ScannerConfiguration | null> {
  if (reading?.writes === writes) return reading.promise;
  const promise = runUntilInterrupted(async (_signal, check) => {
    await writes;
    check(); // A stuck write must not dispatch a late keychain read after the deadline.
    if (writes !== pendingWrite) return null;
    return readConfiguration();
  }, 15000, undefined, 'Scanner settings are unavailable. Unlock your device and try again.');
  const flight = { writes, promise };
  reading = flight;
  const clear = () => { if (reading === flight) reading = null; };
  void promise.then(clear, clear);
  return promise;
}

async function readStableConfiguration(): Promise<ScannerConfiguration> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const writes = pendingWrite;
    try {
      const config = await readForWrites(writes);
      if (config && writes === pendingWrite) return config;
    } catch (error) {
      if (writes === pendingWrite) throw error;
    }
  }
  throw new Error('Scanner settings changed. Please try again.');
}

export async function getScannerSettings(): Promise<ScannerSettings> {
  const config = await readStableConfiguration();
  return { mode: config.mode, hasApiKey: config.apiKey !== null, hasOpenAiKey: config.openAiKey !== null, openAiBaseUrl: config.openAiBaseUrl, openAiModel: config.openAiModel };
}

/** Used only by the scanner transport. Never render or log this value. */
export async function getScannerCredentials(): Promise<{ mode: ScannerMode; apiKey: string | null; openAiKey: string | null; openAiBaseUrl: string; openAiModel: string }> {
  return { ...await readStableConfiguration() };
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
    if (mode === 'openai' && !nextBase) throw new Error('Enter an https OpenAI compatible base URL with no query or hash part.');
    // A long model name is never cut short in silence. Cutting it
    // would save a different model than the one typed.
    const nextModel = mode === 'openai'
      ? (openAi?.model ?? previous.openAiModel).trim()
      : previous.openAiModel;
    if (mode === 'openai' && nextModel.length > MAX_OPENAI_MODEL_LENGTH) {
      throw new Error('That model name is too long. Check the full model name and try again.');
    }
    if (mode === 'openai' && !nextOpenAiKey) throw new Error('Add your OpenAI compatible API key.');
    if (mode === 'openai' && !nextModel) throw new Error('Enter a vision model name.');
    if (Platform.OS === 'web') {
      browserApiKey = nextKey;
      browserOpenAi = { key: nextOpenAiKey, baseUrl: nextBase || DEFAULT_OPENAI_BASE, model: nextModel || DEFAULT_OPENAI_MODEL };
      browserMode = mode;
      browserModeChosen = true;
      return;
    }
    // Credentials and provider fields land first and the mode lands
    // last. A failed write rolls every touched key back, so a new key
    // can never linger under the old mode and a new mode can never
    // point at half saved provider fields.
    const entries: SecureEntry[] = [];
    if (newKey) entries.push({ key: API_KEY, value: newKey });
    if (newOpenAiKey) entries.push({ key: OPENAI_KEY, value: newOpenAiKey });
    if (mode === 'openai') {
      entries.push({ key: OPENAI_BASE, value: nextBase! });
      entries.push({ key: OPENAI_MODEL, value: nextModel || DEFAULT_OPENAI_MODEL });
    }
    entries.push({ key: MODE_KEY, value: mode });
    entries.push({ key: MODE_SOURCE_KEY, value: 'manual' });
    await writeSecureEntriesWithRollback(entries, 'Could not save scanner settings securely. Please try again.');
  });
}

export async function clearScannerApiKey(): Promise<void> {
  await writeInOrder(async () => {
    if (Platform.OS === 'web') {
      if (browserMode === 'byok') { browserMode = 'proxy'; browserModeChosen = false; }
      browserApiKey = null;
      return;
    }
    // Only fall back to the server scanner when the Gemini key was the
    // active mode. Removing an unused key must not silently switch an
    // OpenAI compatible setup back to proxy. Mode and key clear as one
    // unit, so a failed delete cannot strand the app on the server
    // scanner with the key the user asked to remove still saved.
    let config: Awaited<ReturnType<typeof readConfiguration>>;
    try {
      config = await readConfiguration();
    } catch {
      throw new Error('Could not remove the scanner key. Unlock your device and try again.');
    }
    const entries: SecureEntry[] = [];
    if (config.mode === 'byok') {
      entries.push({ key: MODE_KEY, value: 'proxy' });
      entries.push({ key: MODE_SOURCE_KEY, value: null });
    }
    entries.push({ key: API_KEY, value: null });
    await writeSecureEntriesWithRollback(entries, 'Could not remove the scanner key. Unlock your device and try again.');
  });
}


export const KEY_TEST_TIMEOUT_MS = 15000;

// Keep transport failures distinct from local credential and draft errors.
async function reachProvider<T>(request: () => Promise<T>, failureMessage: string): Promise<T> {
  try { return await request(); } catch { throw new Error(failureMessage); }
}

export const GEMINI_KEY_TEST_SUCCESS = 'Gemini key works for a text reply. Photo scanning uses this same key and still needs Gemini quota for the photo.';
export const OPENAI_TEST_SUCCESS = 'Text connection works. This test did not send a photo. Photo scanning still needs a model that supports images and JSON replies.';

export async function testGeminiApiKey(apiKey?: string): Promise<void> {
  return runUntilInterrupted((signal, check) => testGeminiWithinDeadline(apiKey, signal, check),
    KEY_TEST_TIMEOUT_MS, undefined, 'Google test timed out. Check your internet and try again.');
}

async function testGeminiWithinDeadline(apiKey: string | undefined, signal: AbortSignal, check: () => void): Promise<void> {
  const candidate = apiKey?.trim() || (await getScannerCredentials()).apiKey;
  check(); // The keychain may have resolved after this test already timed out.
  if (!candidate || !isApiKey(candidate)) throw new Error('Enter a valid Google AI Studio API key first.');
  // Room for thinking tokens plus the short reply. A tiny cap
  // could end before any text and still look like a pass when
  // only the status was checked, so the body text decides.
  const response = await reachProvider(() => fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': candidate },
    body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with OK.' }] }], generationConfig: { maxOutputTokens: 512 } }),
  }), 'Could not reach Google. Check your internet and try again.');
  if (signal.aborted || !response.ok) discardResponseBody(response);
  check(); // Native fetch can return headers after abort.
  const { status } = response;
  let payload: unknown = null;
  if (response.ok) {
    try {
      const text = await readScannerReply(response, signal);
      check();
      payload = JSON.parse(text);
    } catch { /* incomplete or oversized replies cannot confirm a working connection */ }
  }
  check();
  if (status === 400 || status === 401 || status === 403) throw new Error('Google rejected this key. Check the key and its API restrictions.');
  if (status === 429) throw new Error('This key works but its Gemini quota is unavailable right now.');
  if (status < 200 || status >= 300) throw new Error('Gemini test failed. Please try again later.');
  const candidates = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>).candidates : null;
  const first = Array.isArray(candidates) ? candidates[0] : null;
  const content = first && typeof first === 'object' && !Array.isArray(first)
    ? (first as Record<string, unknown>).content : null;
  const parts = content && typeof content === 'object' && !Array.isArray(content)
    ? (content as Record<string, unknown>).parts : null;
  const text = Array.isArray(parts)
    ? parts.map(part => part && typeof part === 'object' && !Array.isArray(part)
      && (part as Record<string, unknown>).thought !== true
      && typeof (part as Record<string, unknown>).text === 'string'
      ? (part as Record<string, unknown>).text as string : '').join('').trim()
    : '';
  const finishReason = first && typeof first === 'object' && !Array.isArray(first)
    ? (first as Record<string, unknown>).finishReason : null;
  if (!text && finishReason === 'MAX_TOKENS') {
    throw new Error('The Gemini test ran out of room before any reply text. Try the test again.');
  }
  if (!text) throw new Error('Gemini sent no reply text for this test. Try the test again.');
}

export async function clearOpenAiKey(): Promise<void> {
  await writeInOrder(async () => {
    if (Platform.OS === 'web') { browserOpenAi = { ...browserOpenAi, key: null }; if (browserMode === 'openai') { browserMode = 'proxy'; browserModeChosen = false; } return; }
    // Same unit clear as the Gemini key. Removing an unused provider
    // key keeps the saved mode, and a failed delete rolls the mode
    // back instead of stranding a saved key under the server scanner.
    let config: Awaited<ReturnType<typeof readConfiguration>>;
    try {
      config = await readConfiguration();
    } catch {
      throw new Error('Could not remove the scanner key. Unlock your device and try again.');
    }
    const entries: SecureEntry[] = [];
    if (config.mode === 'openai') {
      entries.push({ key: MODE_KEY, value: 'proxy' });
      entries.push({ key: MODE_SOURCE_KEY, value: null });
    }
    entries.push({ key: OPENAI_KEY, value: null });
    await writeSecureEntriesWithRollback(entries, 'Could not remove the scanner key. Unlock your device and try again.');
  });
}
export async function testOpenAiConnection(input?: { key?: string; baseUrl?: string; model?: string }): Promise<void> {
  return runUntilInterrupted((signal, check) => testOpenAiWithinDeadline(input, signal, check),
    KEY_TEST_TIMEOUT_MS, undefined, 'Provider test timed out. Check the base URL and internet.');
}

async function testOpenAiWithinDeadline(
  input: { key?: string; baseUrl?: string; model?: string } | undefined, signal: AbortSignal, check: () => void,
): Promise<void> {
  const typedKey = input?.key?.trim();
  // All three draft fields are supplied when testing a newly entered provider.
  // No saved values are needed in that case (including when storage is locked).
  const config = !typedKey || input?.baseUrl === undefined || input.model === undefined ? await getScannerCredentials() : null;
  check();
  const key = typedKey || config?.openAiKey;
  const base = input?.baseUrl !== undefined ? validOpenAiBaseUrl(input.baseUrl) : config?.openAiBaseUrl;
  const model = (input?.model ?? config?.openAiModel ?? '').trim();
  if (!key || !validOpenAiKey(key)) throw new Error('Enter a valid OpenAI compatible API key first.');
  if (!base) throw new Error('Enter an https OpenAI compatible base URL with no query or hash part.');
  if (!model) throw new Error('Enter a vision model name.');
  if (model.length > MAX_OPENAI_MODEL_LENGTH) throw new Error('That model name is too long. Check the full model name and try again.');
  // Room for thinking tokens plus the short reply, and the body
  // text decides the pass. An empty reply that ran out of room
  // is not a working connection.
  // One hard deadline covers headers, body and the optional compatibility retry.
  const response = await reachProvider(() => fetchOpenAiChatCompletions({
    baseUrl: base,
    key,
    body: { model, messages: [{ role: 'user', content: 'Reply with OK.' }] },
    tokenLimit: 512,
    signal,
  }), 'Could not reach that provider. Check the base URL and internet.');
  check();
  if ([400, 401, 403, 404].includes(response.status)) throw new Error('Provider rejected the key, model or base URL.');
  if (response.status === 429) throw new Error('This key works but provider quota is unavailable right now.');
  if (!response.ok) throw new Error('Provider test failed. Please try again later.');
  let payload: unknown = null;
  try { payload = JSON.parse(response.text); } catch { payload = null; }
  const reply = openAiReplyText(payload);
  if (!reply.text && reply.ranOut) {
    throw new Error('The provider test ran out of room before any reply text. Try a model with more output room.');
  }
  if (!reply.text) throw new Error('The provider sent no reply text for this test. Check the model name and try again.');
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
    // No rollback here on purpose. This clear guards an account
    // boundary, so removing as many secrets as possible beats
    // restoring them for a tidy state. Every delete is attempted
    // even when an earlier one fails, then the failure is reported.
    let failed = false;
    for (const key of [MODE_KEY, MODE_SOURCE_KEY, API_KEY, OPENAI_KEY, OPENAI_BASE, OPENAI_MODEL]) {
      try {
        await SecureStore.deleteItemAsync(key, KEY_OPTIONS);
      } catch {
        failed = true;
      }
    }
    if (failed) throw new Error('Could not remove scanner settings. Unlock your device and try again.');
  });
}
