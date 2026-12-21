import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeDailyQuests } from '../src/utils/dailyQuests';
import { geminiStatusStopsRetry, geminiStopError, isGeminiStopError } from '../shared/geminiErrors';
import type { ScannerEstimate } from '../shared/types';

const state = vi.hoisted(() => ({
  os: 'web',
  storage: new Map<string, string>(),
  get: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
  oracle: vi.fn(),
}));
vi.mock('react-native', () => ({ Platform: { get OS() { return state.os; } } }));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: state.get,
  setItemAsync: state.set,
  deleteItemAsync: state.remove,
}));
vi.mock('../src/lib/oracleAuth', () => ({ oracleScannerRequest: state.oracle }));

const read = (path: string) => readFileSync(path, 'utf8');
const geminiKey = 'AIza' + 'A'.repeat(35);
const image = 'AAAA'.repeat(30);
const photoEstimate = {
  food_name: 'Dal rice', serving_description: '1 plate', estimated_calories: 450,
  protein_g: 16, carbs_g: 72, fat_g: 11, fiber_g: 8, sugar_g: 3,
  ingredients: [
    { name: 'Dal', quantity: '1 katori', source: 'typical recipe estimate', estimated_calories: 180, protein_g: 10, carbs_g: 24, fat_g: 5, fiber_g: 6, sugar_g: 2 },
    { name: 'Rice', quantity: '1 plate', source: 'typical recipe estimate', estimated_calories: 270, protein_g: 6, carbs_g: 48, fat_g: 6, fiber_g: 2, sugar_g: 1 },
  ],
  confidence: 'medium',
};
const voiceEstimate = {
  food_name: 'Roti aur dal', serving_description: '2 roti, 1 katori dal', estimated_calories: 420,
  protein_g: 16, carbs_g: 65, fat_g: 11, fiber_g: 8, sugar_g: 2,
  ingredients: [
    { name: 'Roti', quantity: '2 roti', source: 'typical recipe estimate', estimated_calories: 240, protein_g: 6, carbs_g: 44, fat_g: 4, fiber_g: 4, sugar_g: 1 },
    { name: 'Dal', quantity: '1 katori dal', source: 'typical recipe estimate', estimated_calories: 180, protein_g: 10, carbs_g: 21, fat_g: 7, fiber_g: 4, sugar_g: 1 },
  ],
  confidence: 'medium', transcript: '2 roti aur ek katori dal',
};
const geminiAnswer = (value: unknown) => new Response(JSON.stringify({
  candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }],
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  state.os = 'web';
  state.storage.clear();
  state.get.mockImplementation(async (name: string) => state.storage.get(name) ?? null);
  state.set.mockImplementation(async (name: string, value: string) => { state.storage.set(name, value); });
  state.remove.mockImplementation(async (name: string) => { state.storage.delete(name); });
  state.oracle.mockRejectedValue(new Error('Sign in with your Oakawol email account to use the server scanner.'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('round 27 main fixes', () => {
  it('BYOK key tests time out instead of locking settings forever', async () => {
    const settings = await import('../src/lib/scannerSettings');
    expect(settings.KEY_TEST_TIMEOUT_MS).toBe(15000);

    // A stalled Google connection aborts at the deadline and says
    // so in plain English with no dash. The key stays in the header.
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const hanging = vi.fn((_url: string, options: RequestInit) => new Promise<Response>((_resolve, reject) => {
      signals.push(options.signal!);
      options.signal!.addEventListener('abort', () => reject(new Error('aborted')));
    }));
    vi.stubGlobal('fetch', hanging);
    const geminiPending = expect(settings.testGeminiApiKey(geminiKey))
      .rejects.toThrow('Google test timed out. Check your internet and try again.');
    await vi.advanceTimersByTimeAsync(15000);
    await geminiPending;
    expect(hanging).toHaveBeenCalledTimes(1);
    expect(hanging.mock.calls[0]![0]).not.toContain(geminiKey);
    expect((hanging.mock.calls[0]![1] as RequestInit).headers).toMatchObject({ 'x-goog-api-key': geminiKey });
    expect(signals[0]!.aborted).toBe(true);

    const providerPending = expect(settings.testOpenAiConnection({
      key: 'sk-provider-key-123', baseUrl: 'https://provider.example.com/v1', model: 'vision-model',
    })).rejects.toThrow('Provider test timed out. Check the base URL and internet.');
    await vi.advanceTimersByTimeAsync(15000);
    await providerPending;
    expect(hanging).toHaveBeenCalledTimes(2);
    vi.useRealTimers();

    // A fast success clears its timer, so nothing aborts later.
    const fastSignals: AbortSignal[] = [];
    const fast = vi.fn(async (_url: string, options: RequestInit) => {
      fastSignals.push(options.signal!);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }));
    });
    vi.stubGlobal('fetch', fast);
    await settings.testGeminiApiKey(geminiKey);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(fastSignals[0]!.aborted).toBe(false);

    // Auth and quota answers stay exact and single. No retry.
    for (const [status, message] of [
      [403, 'Google rejected this key. Check the key and its API restrictions.'],
      [429, 'This key works but its Gemini quota is unavailable right now.'],
    ] as const) {
      const request = vi.fn().mockResolvedValue(new Response('upstream detail', { status }));
      vi.stubGlobal('fetch', request);
      await expect(settings.testGeminiApiKey(geminiKey)).rejects.toThrow(message);
      expect(request).toHaveBeenCalledTimes(1);
      expect(message).not.toMatch(/[-–—]/);
    }
    const offline = vi.fn().mockRejectedValue(new TypeError('network down'));
    vi.stubGlobal('fetch', offline);
    await expect(settings.testGeminiApiKey(geminiKey))
      .rejects.toThrow('Could not reach Google. Check your internet and try again.');
    expect(offline).toHaveBeenCalledTimes(1);
  });

  it('Gemini photo scan stops on auth quota and connection with the exact reason', async () => {
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('byok', geminiKey);
    const scanner = await import('../src/services/aiMealScanner');

    for (const [status, message] of [
      [403, 'Google could not authorize this scan. Check your AI Studio key and its API permissions in Profile.'],
      [429, 'Your Gemini quota is unavailable. Check your plan or try again later.'],
    ] as const) {
      const request = vi.fn().mockResolvedValue(new Response(geminiKey, { status }));
      vi.stubGlobal('fetch', request);
      await expect(scanner.scanMealPhoto(image)).rejects.toThrow(message);
      // One call only. The fallback model is never billed for an
      // answer that cannot change, and the reason is not masked.
      expect(request).toHaveBeenCalledTimes(1);
    }

    const offline = vi.fn().mockRejectedValue(new TypeError('network down'));
    vi.stubGlobal('fetch', offline);
    await expect(scanner.scanMealPhoto(image))
      .rejects.toThrow('Could not reach the meal scanner. Check your connection and try again.');
    expect(offline).toHaveBeenCalledTimes(1);

    // A transient model failure still falls back to the next model.
    const flaky = vi.fn()
      .mockResolvedValueOnce(new Response('upstream detail', { status: 500 }))
      .mockResolvedValueOnce(geminiAnswer(photoEstimate));
    vi.stubGlobal('fetch', flaky);
    expect(await scanner.scanMealPhoto(image)).toEqual(photoEstimate);
    expect(flaky).toHaveBeenCalledTimes(2);
    expect(state.oracle).not.toHaveBeenCalled();
  });

  it('Gemini voice estimate stops on auth quota and connection with no second bill', async () => {
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('byok', geminiKey);
    const voice = await import('../src/services/voiceMealLogger');

    for (const [status, message] of [
      [401, 'Google could not authorize this estimate. Check your AI Studio key in Profile.'],
      [429, 'Your Gemini quota is unavailable. Check your plan or try again later.'],
    ] as const) {
      const request = vi.fn().mockResolvedValue(new Response(geminiKey, { status }));
      vi.stubGlobal('fetch', request);
      await expect(voice.estimateVoiceMeal({ text: '2 roti aur ek katori dal' })).rejects.toThrow(message);
      expect(request).toHaveBeenCalledTimes(1);
    }

    const offline = vi.fn().mockRejectedValue(new TypeError('network down'));
    vi.stubGlobal('fetch', offline);
    await expect(voice.estimateVoiceMeal({ text: '2 roti aur ek katori dal' }))
      .rejects.toThrow('Could not reach the meal estimator. Check your connection and try again.');
    expect(offline).toHaveBeenCalledTimes(1);

    // A transient failure keeps the existing one retry.
    const flaky = vi.fn()
      .mockResolvedValueOnce(new Response('upstream detail', { status: 500 }))
      .mockResolvedValueOnce(geminiAnswer(voiceEstimate));
    vi.stubGlobal('fetch', flaky);
    expect(await voice.estimateVoiceMeal({ text: '2 roti aur ek katori dal' })).toEqual(voiceEstimate);
    expect(flaky).toHaveBeenCalledTimes(2);
  });

  it('identity and packet search stop early and keep unknown unknown', async () => {
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('byok', geminiKey);
    const scanner = await import('../src/services/aiMealScanner');

    for (const status of [403, 429]) {
      const request = vi.fn().mockResolvedValue(new Response('upstream detail', { status }));
      vi.stubGlobal('fetch', request);
      expect(await scanner.identifyMealPhoto(image)).toBeNull();
      expect(request).toHaveBeenCalledTimes(1);
    }
    const offline = vi.fn().mockRejectedValue(new TypeError('network down'));
    vi.stubGlobal('fetch', offline);
    expect(await scanner.identifyMealPhoto(image)).toBeNull();
    expect(offline).toHaveBeenCalledTimes(1);

    const flaky = vi.fn()
      .mockResolvedValueOnce(new Response('upstream detail', { status: 500 }))
      .mockResolvedValueOnce(geminiAnswer({
        food_type: 'home_meal', food_name: 'Dal rice',
        description: 'That looks like dal rice.', confidence: 'high',
      }));
    vi.stubGlobal('fetch', flaky);
    expect((await scanner.identifyMealPhoto(image))?.foodName).toBe('Dal rice');
    expect(flaky).toHaveBeenCalledTimes(2);

    const packet = {
      food_type: 'packet', food_name: 'Brand Chips', brand: 'Brand',
      serving_description: '1 pack', pack_weight_grams: 50,
      estimated_calories: 140, protein_g: 1, carbs_g: 20, fat_g: 6.5,
      fiber_g: 2, sugar_g: 1, sodium_mg: 100, saturated_fat_g: 2, confidence: 'medium',
    } as ScannerEstimate;
    for (const makeRequest of [
      () => vi.fn().mockResolvedValue(new Response('upstream detail', { status: 429 })),
      () => vi.fn().mockRejectedValue(new TypeError('network down')),
    ]) {
      const request = makeRequest();
      vi.stubGlobal('fetch', request);
      const gated = await scanner.enrichEstimateWithOwnKeyPacketSearch(
        packet, [{ base64: image, mimeType: 'image/jpeg' }], geminiKey, new AbortController().signal, 'photo',
      );
      expect(request).toHaveBeenCalledTimes(1);
      // Search never proved the pack, so exact values stay unknown.
      expect(gated.needs_pack_weight).toBe(true);
      expect(gated.pack_weight_grams).toBeUndefined();
      expect(gated.sodium_mg).toBeUndefined();
      expect(gated.source_badges).toContain('unknown');
    }
    // Transient search failures still try every search model.
    const transient = vi.fn().mockResolvedValue(new Response('upstream detail', { status: 500 }));
    vi.stubGlobal('fetch', transient);
    await scanner.enrichEstimateWithOwnKeyPacketSearch(
      packet, [{ base64: image, mimeType: 'image/jpeg' }], geminiKey, new AbortController().signal, 'photo',
    );
    expect(transient).toHaveBeenCalledTimes(3);
  });

  it('stop helper covers only auth quota and connection', () => {
    expect(isGeminiStopError(geminiStopError('auth', 'x'))).toBe(true);
    expect(isGeminiStopError(geminiStopError('quota', 'x'))).toBe(true);
    expect(isGeminiStopError(geminiStopError('connection', 'x'))).toBe(true);
    expect(isGeminiStopError(new Error('No meal estimate was returned.'))).toBe(false);
    expect(isGeminiStopError(null)).toBe(false);
    expect([400, 401, 403, 429].every(geminiStatusStopsRetry)).toBe(true);
    expect([404, 500, 503].some(geminiStatusStopsRetry)).toBe(false);
  });

  it('steps and quests wording has no visible dash', () => {
    const { quests } = computeDailyQuests({
      calories: 1800, calorieGoal: 2000, protein: 90, proteinGoal: 100,
      waterMl: 2000, waterGoalMl: 2000, mealsLogged: 3,
    });
    expect(quests.find(quest => quest.id === 'balance')?.detail).toContain('85 to 110%');
    for (const quest of quests) {
      for (const line of [quest.title, quest.cropName, quest.detail]) {
        expect(line).not.toMatch(/[-–—]/);
      }
    }
    const steps = read('client/StepsDetailModal.tsx');
    expect(steps).toContain('{timeLabel(session.start)} to {timeLabel(session.end)}');
    expect(steps).not.toContain(' – ');
    expect(steps).not.toContain(' — ');
  });

  it('web health name is generic while Android and iOS stay exact', () => {
    const health = read('src/services/healthKit.ts');
    expect(health).toContain(
      "export const HEALTH_PROVIDER_NAME = Platform.OS === 'android' ? 'Health Connect' : Platform.OS === 'ios' ? 'Apple Health' : 'Health app';",
    );
    expect(health).toContain('Health sync is available in the iOS and Android app.');
    expect(health).not.toContain("'Apple Health is available on iOS.'");

    const card = read('client/NativeIntegrationsCard.tsx');
    expect(card).toContain("Platform.OS === 'ios' ? 'Available in the iOS app with Apple Health enabled.' : 'Available in the iOS and Android app.'");
    // The stored priority value stays canonical for the phone.
    // Only the web label changes.
    expect(card).toContain("const DEFAULT_PRIORITY = Platform.OS === 'android' ? ['Health Connect', 'Phone'] : ['Apple Health', 'Phone'];");
    expect(card).toContain("const sourceLabel = Platform.OS === 'web' && source !== 'Phone' ? HEALTH_PROVIDER_NAME : source;");
    expect(card).toContain('{index + 1}. {sourceLabel}');
  });

  it('Android uses the same BYOK paths with no platform branch', () => {
    for (const path of [
      'src/lib/scannerSettings.ts',
      'src/services/aiMealScanner.ts',
      'src/services/voiceMealLogger.ts',
      'shared/geminiErrors.ts',
      'src/utils/dailyQuests.ts',
    ]) {
      const source = read(path);
      expect(source).not.toContain("Platform.OS === 'android'");
      expect(source).not.toContain("Platform.OS !== 'android'");
    }
  });
});
