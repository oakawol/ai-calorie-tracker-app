import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mergeDiaryData,
  normalizeCompletedDayData,
  withCompletedDayState,
  type DiaryData,
} from '../shared/diaryMerge';
import type { FoodLog } from '../shared/types';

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
const openAiKey = 'sk-provider-key-123';
const audio = 'AAAA'.repeat(30);
const dalEstimate = {
  food_type: 'home_meal',
  food_name: 'Roti aur dal',
  serving_description: '2 roti, 1 katori dal',
  estimated_calories: 420,
  protein_g: 16,
  carbs_g: 65,
  fat_g: 11,
  fiber_g: 8,
  sugar_g: 2,
  ingredients: [
    { name: 'Roti', quantity: '2 roti', source: 'typical recipe estimate', estimated_calories: 240, protein_g: 6, carbs_g: 44, fat_g: 4, fiber_g: 4, sugar_g: 1 },
    { name: 'Dal', quantity: '1 katori dal', source: 'typical recipe estimate', estimated_calories: 180, protein_g: 10, carbs_g: 21, fat_g: 7, fiber_g: 4, sugar_g: 1 },
  ],
  confidence: 'medium',
};

const log = (id: string, name = id): FoodLog => ({
  id, name, serving: '1 serving', source: 'manual',
  macros: { calories: 100, protein: 5, carbs: 10, fat: 2 },
  date: '2026-12-20', meal: 'lunch', createdAt: '2026-12-20T08:00:00.000Z',
});

const diary = (patch: Partial<DiaryData> = {}): DiaryData => ({
  logs: [],
  weights: [],
  goals: { calories: 2000, protein: 120, carbs: 220, fat: 65 },
  profile: {
    displayName: 'Aviral', age: 25, height: 175, weight: 70, targetWeight: 68,
    sex: 'male', activity: 1.375, goal: 'lose',
  },
  completedDays: [],
  completedDayStates: [],
  foodHistory: [],
  savedFoods: [],
  waterLogs: [],
  coachCheckins: [],
  sleepLogs: [],
  routines: [],
  milestones: [],
  bodyLogs: [],
  biomarkers: [],
  progressPhotos: [],
  appSettings: {
    language: 'English', unitSystem: 'metric', navigationStyle: 'floating',
    soundEffects: true, soundVolume: 0.7, dayCutoffHour: 0, dynamicCalories: true,
    fastingTracker: false, glassSizeMl: 250, waterUnit: 'ml', homeNutrients: [],
    wakingTime: '8:00 AM', sleepingTime: '11:00 PM', reminderFrequency: 3,
    automaticReminders: false, healthSourcePriority: ['Apple Health', 'Health Connect', 'Phone'],
  },
  ...patch,
});

const providerReply = (estimate: unknown) => new Response(JSON.stringify({
  choices: [{ message: { content: JSON.stringify(estimate) } }],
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
  state.oracle.mockRejectedValue(new Error('Server scanner must not be used in this test.'));
});

describe('round 25 main fixes', () => {
  it('OpenAI compatible typed meal goes only to the user provider', async () => {
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('openai', '', {
      key: openAiKey,
      baseUrl: 'https://provider.example.com/v1/',
      model: 'vision-model',
    });
    const request = vi.fn().mockResolvedValue(providerReply(dalEstimate));
    vi.stubGlobal('fetch', request);
    const voice = await import('../src/services/voiceMealLogger');
    const result = await voice.estimateVoiceMeal({ text: '2 roti aur ek katori dal' });
    expect(result.food_name).toBe('Roti aur dal');
    expect(result.transcript).toBe('2 roti aur ek katori dal');
    expect(request).toHaveBeenCalledTimes(1);
    const [url, options] = request.mock.calls[0]!;
    expect(url).toBe('https://provider.example.com/v1/chat/completions');
    expect(url).not.toContain(openAiKey);
    expect(options.headers.Authorization).toBe(`Bearer ${openAiKey}`);
    const body = JSON.parse(options.body);
    expect(body.model).toBe('vision-model');
    expect(body.messages[0].content).toContain('2 roti aur ek katori dal');
    expect(state.oracle).not.toHaveBeenCalled();
  });

  it('OpenAI compatible voice recording fails clearly with no server send', async () => {
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('openai', '', {
      key: openAiKey,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    });
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    const voice = await import('../src/services/voiceMealLogger');
    await expect(voice.transcribeVoiceMeal({ audioBase64: audio, mimeType: 'audio/wav' }))
      .rejects.toThrow(voice.OPENAI_VOICE_RECORDING_ERROR);
    await expect(voice.estimateVoiceMeal({ audioBase64: audio, mimeType: 'audio/wav' }))
      .rejects.toThrow('Nothing was sent to the server');
    expect(request).not.toHaveBeenCalled();
    expect(state.oracle).not.toHaveBeenCalled();
    // English wording with no dash of any kind.
    expect(voice.OPENAI_VOICE_RECORDING_ERROR).not.toMatch(/[-–—]/);
    // The card stops before recording, so no voice is captured for a
    // route that cannot transcribe it.
    const card = read('client/VoiceMealCard.tsx');
    expect(card).toContain("if (settings?.mode === 'openai') throw new Error(OPENAI_VOICE_RECORDING_ERROR);");
    expect(card.indexOf("settings?.mode === 'openai'")).toBeLessThan(card.indexOf('await startRecorded(generation)'));
  });

  it('OpenAI compatible typed meal keeps unknown unknown and gates packets', async () => {
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('openai', '', {
      key: openAiKey,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    });
    const voice = await import('../src/services/voiceMealLogger');
    const unknownEstimate = {
      ...dalEstimate,
      fiber_g: undefined,
      sugar_g: undefined,
      unknown_nutrients: ['fiber', 'sugar'],
      ingredients: dalEstimate.ingredients.map(item => ({
        ...item, fiber_g: undefined, sugar_g: undefined,
      })),
    };
    const request = vi.fn()
      .mockResolvedValueOnce(providerReply(unknownEstimate))
      .mockResolvedValueOnce(providerReply({
        food_type: 'packet',
        food_name: 'Haldiram chips',
        brand: 'Haldiram',
        serving_description: '1 pack',
        needs_pack_weight: true,
        pack_weight_grams: 100,
        estimated_calories: 500,
        protein_g: 5,
        carbs_g: 50,
        fat_g: 30,
        fiber_g: 9,
        sugar_g: 7,
        ingredients: [{
          name: 'Haldiram chips', quantity: '1 pack', source: 'label unknown',
          estimated_calories: 500, protein_g: 5, carbs_g: 50, fat_g: 30,
          fiber_g: 9, sugar_g: 7,
        }],
        confidence: 'high',
      }));
    vi.stubGlobal('fetch', request);
    const home = await voice.estimateVoiceMeal({ text: '2 roti aur ek katori dal' });
    expect(home.fiber_g).toBeUndefined();
    expect(home.sugar_g).toBeUndefined();
    expect(home.unknown_nutrients).toEqual(expect.arrayContaining(['fiber', 'sugar']));
    const packet = await voice.estimateVoiceMeal({ text: '1 pack Haldiram chips' });
    // No packet search on this provider, so invented pack weight and
    // optional nutrients become unknown instead of guessed numbers.
    expect(packet.needs_pack_weight).toBe(true);
    expect(packet.pack_weight_grams).toBeUndefined();
    expect(packet.fiber_g).toBeUndefined();
    expect(packet.sugar_g).toBeUndefined();
    expect(packet.unknown_nutrients).toEqual(['fiber', 'sugar']);
    expect(state.oracle).not.toHaveBeenCalled();
  });

  it('OpenAI compatible provider errors are redacted and not retried', async () => {
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('openai', '', {
      key: openAiKey,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    });
    const request = vi.fn().mockResolvedValue(new Response(openAiKey, { status: 403 }));
    vi.stubGlobal('fetch', request);
    const voice = await import('../src/services/voiceMealLogger');
    const failure = await voice.estimateVoiceMeal({ text: '2 roti aur ek katori dal' })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain('provider rejected');
    expect((failure as Error).message).not.toContain(openAiKey);
    expect(request).toHaveBeenCalledTimes(1);
    expect(state.oracle).not.toHaveBeenCalled();
  });

  it('hidden BYOK fields never block or overwrite the selected mode', async () => {
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('openai', '', {
      key: openAiKey,
      baseUrl: 'https://provider.example.com/v1',
      model: 'vision-model',
    });
    // Saving the server scanner with stale hidden drafts succeeds and
    // keeps the stored provider setup untouched.
    await settings.saveScannerSettings('proxy', 'bad hidden gemini key', {
      key: 'bad key with spaces',
      baseUrl: 'not a url',
      model: '',
    });
    expect(await settings.getScannerSettings()).toEqual({
      mode: 'proxy',
      hasApiKey: false,
      hasOpenAiKey: true,
      openAiBaseUrl: 'https://provider.example.com/v1',
      openAiModel: 'vision-model',
    });
    // Saving a Gemini key ignores hidden provider drafts.
    await settings.saveScannerSettings('byok', geminiKey, {
      key: 'bad key with spaces',
      baseUrl: 'http://insecure.example.com/v1',
      model: '',
    });
    expect((await settings.getScannerSettings()).mode).toBe('byok');
    expect((await settings.getScannerSettings()).openAiModel).toBe('vision-model');
    // Saving the provider ignores a hidden Gemini draft and keeps the
    // stored Gemini key.
    await settings.saveScannerSettings('openai', 'bad hidden gemini key', {
      key: '',
      baseUrl: 'https://provider.example.com/v1',
      model: 'vision-model',
    });
    const saved = await settings.getScannerSettings();
    expect(saved.mode).toBe('openai');
    expect(saved.hasApiKey).toBe(true);
    expect(saved.hasOpenAiKey).toBe(true);
    // The selected fields still validate.
    await expect(settings.saveScannerSettings('byok', 'bad')).rejects.toThrow('valid');
    await expect(settings.saveScannerSettings('openai', '', {
      key: 'bad key with spaces',
      baseUrl: 'https://provider.example.com/v1',
      model: 'vision-model',
    })).rejects.toThrow('valid');
    await expect(settings.saveScannerSettings('openai', '', {
      key: '',
      baseUrl: 'http://insecure.example.com/v1',
      model: 'vision-model',
    })).rejects.toThrow('https');
    await expect(settings.saveScannerSettings('openai', '', {
      key: '',
      baseUrl: 'https://provider.example.com/v1',
      model: '   ',
    })).rejects.toThrow('model');
    // A failed selected save changes nothing.
    expect((await settings.getScannerSettings()).mode).toBe('openai');
  });

  it('remove key saved check follows the saved mode, not the unsaved pick', async () => {
    const settings = await import('../src/lib/scannerSettings');
    // Removing an unused Gemini key must not switch a saved provider
    // setup back to the server scanner.
    await settings.saveScannerSettings('byok', geminiKey);
    await settings.saveScannerSettings('openai', '', {
      key: openAiKey,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    });
    await settings.clearScannerApiKey();
    expect((await settings.getScannerSettings()).mode).toBe('openai');
    expect((await settings.getScannerSettings()).hasApiKey).toBe(false);
    // Removing the saved mode key falls back to the server scanner.
    await settings.clearOpenAiKey();
    expect((await settings.getScannerSettings()).mode).toBe('proxy');
    await settings.saveScannerSettings('byok', geminiKey);
    await settings.clearScannerApiKey();
    expect((await settings.getScannerSettings()).mode).toBe('proxy');

    const screen = read('client/IntelligenceSettings.tsx');
    // The check mark state reads the saved mode captured before removal
    // and then the stored truth, never the unsaved selection alone.
    expect(screen).toContain("const wasSavedMode = savedMode === 'byok';");
    expect(screen).toContain("const wasSavedMode = savedMode === 'openai';");
    expect(screen).toContain('setSavedMode(saved.mode);');
    expect(screen).not.toContain("if (mode === 'byok') { setMode('proxy'); setSavedMode('proxy'); }");
    expect(screen).not.toContain("if (mode === 'openai') { setMode('proxy'); setSavedMode('proxy'); }");
    // Save sends only the selected mode fields.
    expect(screen).toContain("saveScannerSettings(mode, mode === 'byok' ? key : '', mode === 'openai' ? { key: openAiKey, baseUrl, model } : undefined)");
    expect(read('src/lib/scannerSettings.ts')).toContain('Voice recording needs Server scanner or your Gemini key.');
  });

  it('completed day reopen tombstone beats a stale union and recomplete wins', () => {
    const date = '2026-12-20';
    const completed = diary({
      logs: [log('a')],
      completedDays: [date],
      completedDayStates: [{ date, completed: true, version: 1 }],
    });
    // Editing food on the completed day reopens it with a tombstone.
    const reopened = diary({
      logs: [log('a', 'edited a')],
      ...withCompletedDayState(completed, date, false),
    });
    expect(reopened.completedDays).toEqual([]);
    expect(reopened.completedDayStates).toEqual([{ date, completed: false, version: 2 }]);
    // A stale copy still listing the day complete cannot union it back,
    // and the edited log survives the merge.
    const merged = mergeDiaryData(reopened, completed, { ancestor: completed });
    expect(merged.completedDays).toEqual([]);
    expect(merged.completedDayStates).toEqual([{ date, completed: false, version: 2 }]);
    expect(merged.logs[0]?.name).toBe('edited a');
    // The same holds with no ancestor, against a legacy stale copy.
    const legacyStale = diary({ logs: [log('a')], completedDays: [date], completedDayStates: undefined });
    expect(mergeDiaryData(reopened, legacyStale).completedDays).toEqual([]);
    // Confirming again writes a higher version, so the old tombstone
    // cannot block the later completion.
    const recompleted = diary({ logs: [log('a', 'edited a')], ...withCompletedDayState(reopened, date, true) });
    expect(recompleted.completedDayStates).toEqual([{ date, completed: true, version: 3 }]);
    const mergedAgain = mergeDiaryData(recompleted, reopened);
    expect(mergedAgain.completedDays).toEqual([date]);
    expect(mergedAgain.completedDayStates).toEqual([{ date, completed: true, version: 3 }]);
    // Same version with opposite answers reopens, never confirms.
    const tie = mergeDiaryData(
      diary({ completedDays: [], completedDayStates: [{ date, completed: false, version: 2 }] }),
      diary({ completedDays: [date], completedDayStates: [{ date, completed: true, version: 2 }] }),
    );
    expect(tie.completedDays).toEqual([]);
  });

  it('diary merge honours legacy reopen and legacy union safely', () => {
    const date = '2026-12-20';
    // Legacy copies with no states and no ancestor still union.
    const union = mergeDiaryData(
      diary({ completedDays: ['2026-12-18'], completedDayStates: undefined }),
      diary({ completedDays: ['2026-12-19', '2026-12-18'], completedDayStates: undefined }),
    );
    expect(union.completedDays).toEqual(['2026-12-18', '2026-12-19']);
    // An ancestor proves a legacy reopen even with no tombstone.
    const ancestor = diary({ completedDays: [date], completedDayStates: undefined });
    const reopened = mergeDiaryData(
      diary({ completedDays: [], completedDayStates: undefined }),
      diary({ completedDays: [date], completedDayStates: undefined }),
      { ancestor },
    );
    expect(reopened.completedDays).toEqual([]);
    expect(reopened.completedDayStates).toEqual([{ date, completed: false, version: 1 }]);
    // An older build that edited only the visible list reconciles one
    // version past the state it contradicts, in both directions.
    expect(normalizeCompletedDayData([], [{ date, completed: true, version: 3 }]))
      .toEqual({ completedDays: [], completedDayStates: [{ date, completed: false, version: 4 }] });
    expect(normalizeCompletedDayData([date], [{ date, completed: false, version: 4 }]))
      .toEqual({ completedDays: [date], completedDayStates: [{ date, completed: true, version: 5 }] });
    // A missing list derives from states, and bad rows drop out.
    expect(normalizeCompletedDayData(undefined, [
      { date, completed: true, version: 2 },
      { date: '2026-02-31', completed: true, version: 2 },
      { date: '2026-12-19', completed: 'yes', version: 2 },
      { date: '2026-12-18', completed: true, version: -1 },
    ])).toEqual({
      completedDays: [date],
      completedDayStates: [{ date, completed: true, version: 2 }],
    });
    // A no change state keeps both slice identities.
    const current = {
      completedDays: [date],
      completedDayStates: [{ date, completed: true, version: 2 }],
    };
    const same = withCompletedDayState(current, date, true);
    expect(same.completedDays).toBe(current.completedDays);
    expect(same.completedDayStates).toBe(current.completedDayStates);
  });

  it('store and server wiring keep completed day states in step', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('normalizeCompletedDayData(value.completedDays, value.completedDayStates)');
    expect(store).toContain('...withCompletedDayState(current, date, false)');
    expect(store).toContain('...withCompletedDayState(current, deleted.date, false)');
    expect(store).toContain('...withCompletedDayState(current, existing.date, false)');
    expect(store).toContain('...withCompletedDayState(current, date, complete)');
    expect(store).toContain('withoutFailedMeal(next, info.rollback, otherFailedLogIds)');
    const guards = read('server/calorie-api/server-guards.mjs');
    expect(guards).toContain("field: 'completedDayStates'");
    expect(guards).toContain('state.version > 1000000000');
  });

  it('Android uses the same paths with no platform branch', () => {
    for (const path of [
      'src/services/voiceMealLogger.ts',
      'src/lib/scannerSettings.ts',
      'shared/diaryMerge.ts',
      'client/IntelligenceSettings.tsx',
    ]) {
      const source = read(path);
      expect(source).not.toContain("Platform.OS === 'android'");
      expect(source).not.toContain('Platform.OS !== \'android\'');
      expect(source).not.toContain('Platform.OS == "android"');
    }
  });
});
