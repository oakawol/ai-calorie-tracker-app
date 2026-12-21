import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { isZeroDrinkLog } from '../shared/fasting';
import { healthConnectPermissionState } from '../shared/healthStatus';
import { isTrueZeroDrink } from '../shared/ingredientEstimate';
import {
  openAiBodyWithTokenLimit,
  openAiNeedsCompletionTokenLimit,
  openAiReplyText,
} from '../shared/openAiContent';
import {
  convertNumberDraft,
  convertProfileRawDraft,
  formatHeightDraft,
  heightDraftCm,
  mergeLateLoadedField,
} from '../shared/profileDrafts';
import { createTapGuard } from '../shared/tapGuard';
import type { FoodLog } from '../shared/types';

const state = vi.hoisted(() => ({
  os: 'web',
  storage: new Map<string, string>(),
  get: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
}));
vi.mock('react-native', () => ({ Platform: { get OS() { return state.os; } } }));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: state.get,
  setItemAsync: state.set,
  deleteItemAsync: state.remove,
}));

const source = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');
const geminiKey = 'AIza' + 'A'.repeat(35);
const openAiKey = 'provider-key-123456';

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  state.os = 'web';
  state.storage.clear();
  state.get.mockImplementation(async (name: string) => state.storage.get(name) ?? null);
  state.set.mockImplementation(async (name: string, value: string) => { state.storage.set(name, value); });
  state.remove.mockImplementation(async (name: string) => { state.storage.delete(name); });
});

describe('round32 main', () => {
  it('Android steps off still syncs allowed parts and steps stay unknown', () => {
    const permission = healthConnectPermissionState([
      { accessType: 'read', recordType: 'Weight' },
      { accessType: 'read', recordType: 'SleepSession' },
      { accessType: 'write', recordType: 'Nutrition' },
    ]);
    expect(permission.partial).toBe(true);
    expect(permission.allowed).toContain('weight reading');
    expect(permission.missing).toContain('steps reading');
    expect(permission.message).toContain('Allowed parts still sync');
    const none = healthConnectPermissionState([]);
    expect(none.partial).toBe(false);
    expect(none.allowed).toEqual([]);
    expect(none.message).toContain('permissions are off');

    const connect = source('src/services/healthConnect.ts');
    expect(connect).toContain('Steps reading off is a partial setup, not a disconnect');
    expect(connect).toContain("can('Steps') ? module.aggregateRecord");
    expect(connect).toContain("if (!hasPermission(granted, 'read', 'Weight')) return [];");
    expect(connect).toContain('Steps reading is off in Health Connect, so steps are unknown here');
    expect(connect).toContain('A missing write part keeps its pending delete for later');
    expect(connect).not.toContain("hasPermission(granted, 'read', 'Steps') ? module : null");
    expect(connect).not.toContain('Health Connect steps permission was not allowed');
    const store = source('src/store.tsx');
    expect(store).toContain('A missing write part stops only its own export kind');
    const background = source('src/services/backgroundSteps.ts');
    expect(background).toContain("health.missing?.includes('steps reading')");
    expect(background).toContain('healthStepsConnected');
    expect(source('client/NativeIntegrationsCard.tsx')).toContain('Steps reading off');
  });

  it('slow preview save and bookmark never close a newer draft', () => {
    const screen = source('client/screens/LogScreen.tsx');
    expect(screen).toContain('previewSessionRef.current += 1');
    expect(screen).toContain('A slow save must not close a newer draft');
    expect(screen).toContain('A slow bookmark must not close a newer draft');
    expect(screen).toContain('previewFingerprintRef.current !== fingerprintAtTap');
    expect(screen).toContain('Your newer edits are still here');
    expect(screen).toContain('if (previewSessionRef.current !== sessionAtTap) return;');
    expect(screen).toContain('busySessionRef.current === sessionAtTap');
  });

  it('BYOK test reads body text and token room', async () => {
    const settings = await import('../src/lib/scannerSettings');
    const emptyLength = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ finish_reason: 'length', message: { content: '' } }],
    })));
    vi.stubGlobal('fetch', emptyLength);
    await expect(settings.testOpenAiConnection({
      key: openAiKey, baseUrl: 'https://provider.example.com/v1', model: 'vision-model',
    })).rejects.toThrow('ran out of room before any reply text');
    const body = JSON.parse(emptyLength.mock.calls[0]![1].body);
    expect(body.max_tokens).toBe(512);

    const noText = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ finish_reason: 'stop', message: { content: '' } }],
    })));
    vi.stubGlobal('fetch', noText);
    await expect(settings.testOpenAiConnection({
      key: openAiKey, baseUrl: 'https://provider.example.com/v1', model: 'vision-model',
    })).rejects.toThrow('sent no reply text');

    const geminiEmpty = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [] } }],
    })));
    vi.stubGlobal('fetch', geminiEmpty);
    await expect(settings.testGeminiApiKey(geminiKey))
      .rejects.toThrow('ran out of room before any reply text');
    expect(JSON.parse(geminiEmpty.mock.calls[0]![1].body).generationConfig.maxOutputTokens).toBe(512);

    const geminiOk = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'OK' }] } }],
    })));
    vi.stubGlobal('fetch', geminiOk);
    await expect(settings.testGeminiApiKey(geminiKey)).resolves.toBeUndefined();
    expect(openAiReplyText({ choices: [{ finish_reason: 'length', message: { content: '' } }] }))
      .toEqual({ text: '', ranOut: true });
  });

  it('BYOK endpoint is not doubled and model is not cut short', async () => {
    const settings = await import('../src/lib/scannerSettings');
    expect(settings.validOpenAiBaseUrl('https://provider.example.com/v1/chat/completions'))
      .toBe('https://provider.example.com/v1');
    expect(settings.validOpenAiBaseUrl('https://provider.example.com/v1/chat/completions/chat/completions/'))
      .toBe('https://provider.example.com/v1');
    expect(settings.validOpenAiBaseUrl('https://provider.example.com/chat/completions'))
      .toBe('https://provider.example.com');

    const longModel = 'provider/' + 'm'.repeat(140);
    await settings.saveScannerSettings('openai', '', {
      key: openAiKey,
      baseUrl: 'https://provider.example.com/v1/chat/completions',
      model: longModel,
    });
    const saved = await settings.getScannerSettings();
    expect(saved.openAiBaseUrl).toBe('https://provider.example.com/v1');
    expect(saved.openAiModel).toBe(longModel);
    await expect(settings.saveScannerSettings('openai', '', {
      key: openAiKey,
      baseUrl: 'https://provider.example.com/v1',
      model: 'm'.repeat(settings.MAX_OPENAI_MODEL_LENGTH + 1),
    })).rejects.toThrow('model name is too long');
    expect(source('src/services/voiceMealLogger.ts')).not.toContain('model.trim().slice(0, 120)');
    expect(source('src/lib/scannerSettings.ts')).not.toContain('slice(0, 120)');
  });

  it('BYOK token limit name falls back only on the provider error', async () => {
    expect(openAiNeedsCompletionTokenLimit(400,
      "Unsupported parameter: 'max_tokens' is not supported. Use 'max_completion_tokens'.")).toBe(true);
    expect(openAiNeedsCompletionTokenLimit(400, 'Model not found')).toBe(false);
    expect(openAiNeedsCompletionTokenLimit(401, 'Use max_completion_tokens')).toBe(false);
    expect(openAiBodyWithTokenLimit({ model: 'm', max_tokens: 4 }, 512, true))
      .toEqual({ model: 'm', max_completion_tokens: 512 });

    const settings = await import('../src/lib/scannerSettings');
    const request = vi.fn()
      .mockResolvedValueOnce(new Response(
        "Unsupported parameter max_tokens. Use max_completion_tokens instead.",
        { status: 400 },
      ))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{ finish_reason: 'stop', message: { content: 'OK' } }],
      })));
    vi.stubGlobal('fetch', request);
    await expect(settings.testOpenAiConnection({
      key: openAiKey,
      baseUrl: 'https://provider.example.com/v1/chat/completions',
      model: 'vision-model',
    })).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0]![0]).toBe('https://provider.example.com/v1/chat/completions');
    expect(request.mock.calls[1]![0]).toBe('https://provider.example.com/v1/chat/completions');
    expect(JSON.parse(request.mock.calls[0]![1].body).max_tokens).toBe(512);
    const retryBody = JSON.parse(request.mock.calls[1]![1].body);
    expect(retryBody.max_completion_tokens).toBe(512);
    expect(retryBody.max_tokens).toBeUndefined();

    const scanner = source('src/services/aiMealScanner.ts');
    expect(scanner).toContain('fetchOpenAiChatCompletions');
    expect(scanner).toContain('tokenLimit: 2048');
    expect(source('src/services/voiceMealLogger.ts')).toContain('tokenLimit: 2048');
  });

  it('unknown nutrient preview missing wins over stale values', () => {
    const screen = source('client/screens/LogScreen.tsx');
    expect(screen).toContain('Missing wins from the first paint');
    expect(screen).toContain('Missing wins over both the direct field and the micro');
    expect(screen).toContain('per100WithoutMissing');
    expect(screen).toContain("fiber: missingAtOpen.has('fiber') ? undefined : item.fiber");
    expect(screen).toContain('delete micros.fiber_g');
    expect(screen).not.toContain('direct ?? (missing.has(missingName) ? undefined : micro)');
  });

  it('Settings phone and date of birth late load keeps typed draft', () => {
    expect(mergeLateLoadedField('+91 99999', '+91 11111', true)).toBe('+91 99999');
    expect(mergeLateLoadedField('', '+91 11111', false)).toBe('+91 11111');
    expect(mergeLateLoadedField('2000-01-01', '1999-01-01', true)).toBe('2000-01-01');
    const settings = source('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('phoneDirtyRef.current = true');
    expect(settings).toContain('dobDirtyRef.current = true');
    expect(settings).toContain('mergeLateLoadedField(current, parsed.phone');
    expect(settings).toContain('mergeLateLoadedField(current, parsed.dob');
    expect(settings).toContain('still loading on this device');
  });

  it('height unit switch keeps the same height', () => {
    for (let tenth = 1000; tenth <= 2500; tenth += 1) {
      const cm = tenth / 10;
      const inches = formatHeightDraft(cm, 'in');
      expect(Math.round(heightDraftCm(inches, 'in') * 10) / 10).toBe(cm);
      expect(formatHeightDraft(cm, 'cm')).toBe(String(cm));
    }
    expect(formatHeightDraft(170.4, 'in')).toBe('67.09');
    const settings = source('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('heightInput === formatHeightDraft(n.profile.height, heightUnit)');
    expect(settings).toContain('switching cm');
    expect(source('client/screens/ProfileScreen.tsx')).toContain('formatHeightDraft(p.height');
  });

  it('profile stale raw fields and unit drafts stay honest', () => {
    expect(convertProfileRawDraft('height', '170.4', false, true)).toBe('67.09');
    expect(convertProfileRawDraft('height', '67.09', true, false)).toBe('170.4');
    expect(convertProfileRawDraft('weight', '70', false, true)).toBe('154.3');
    expect(convertProfileRawDraft('age', '30', false, true)).toBe('30');
    expect(convertProfileRawDraft('weight', '', false, true)).toBe('');
    expect(convertNumberDraft('0.5', 2.2046226218, 2)).toBe('1.1');
    expect(convertNumberDraft('2.5', 33.8140226, 1)).toBe('84.5');

    const profile = source('client/screens/ProfileScreen.tsx');
    expect(profile).toContain('A unit switch converts typed drafts');
    expect(profile).toContain('journeyDirtyRef.current.fatLossRate');
    expect(profile).toContain('convertProfileRawDraft(key, value, fromImperial, toImperial)');
    expect(profile).toContain('Per field external sync');
    expect(profile).toContain('delete next[field]');
    expect(profile).toContain('Raw profile text for a field saved here is stale now');
    expect(profile).not.toContain("setRawFields({});\n  // Converted input fields");
  });

  it('saved meal double tap adds once while saving', () => {
    const guard = createTapGuard();
    expect(guard.tryStart('saved:1:lunch')).toBe(true);
    expect(guard.tryStart('saved:1:lunch')).toBe(false);
    expect(guard.tryStart('saved:2:lunch')).toBe(true);
    guard.finish('saved:1:lunch');
    expect(guard.tryStart('saved:1:lunch')).toBe(true);

    const library = source('client/FoodLibrary.tsx');
    expect(library).toContain("instantAdd('saved:'+routine.id+':'+meal");
    expect(library).toContain("disabled={addingKeys.has('saved:'+routine.id+':'+meal)}");
    const screen = source('client/screens/LogScreen.tsx');
    expect(screen).toContain('savedAddGuardRef.current.tryStart(key)');
    expect(screen).toContain('disabled={busy || savedAddingIds.has(routine.id)}');
  });

  it('true zero drink names include lemon water and keep sweet drinks out', () => {
    for (const name of [
      'Lemon water', 'Nimbu water', 'Cucumber infused water', 'Mint water',
      'Jeera water', 'Club soda', 'Plain soda', 'Espresso', 'Americano',
      'Green tea', 'Herbal tea', 'Peppermint tea', 'Tea without sugar',
      'Coffee without sugar', 'Sprite Zero', 'Zero sugar lemonade',
      'Sugar free energy drink', 'Pepsi Black',
    ]) expect(isTrueZeroDrink(name), name).toBe(true);
    for (const name of [
      'Lemonade', 'Nimbu pani', 'Sweet lemon water', 'Lemon tea with honey',
      'Tonic water', 'Coconut water', 'Mango juice', 'Chai without sugar',
      'Coffee with milk', 'Sweet tea', 'Mojito', 'Kombucha',
    ]) expect(isTrueZeroDrink(name), name).toBe(false);

    const zeroLog = (name: string): FoodLog => ({
      id: name, name, serving: '1 glass (250 ml)', source: 'manual',
      date: '2026-12-21', meal: 'breakfast', createdAt: '2026-12-21T07:00:00',
      category: 'Beverage', waterMl: 250,
      macros: { calories: 0, protein: 0, carbs: 0, fat: 0 },
    });
    expect(isZeroDrinkLog(zeroLog('Lemon water'))).toBe(true);
    // Unknown stays unknown. A drink category alone is not proof.
    expect(isZeroDrinkLog(zeroLog('Mango juice'))).toBe(false);
    expect(isZeroDrinkLog(zeroLog('Mystery drink'))).toBe(false);
  });

  it('new words are plain English with no long dashes', () => {
    for (const path of [
      'shared/healthStatus.ts', 'shared/openAiContent.ts',
      'shared/profileDrafts.ts', 'shared/tapGuard.ts',
      'src/lib/openAiChat.ts',
    ]) {
      expect(source(path), path).not.toContain('—');
      expect(source(path), path).not.toContain('–');
    }
  });
});
