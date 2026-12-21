import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withoutFailedMeal, type FailedMealRollback } from '../shared/diaryMerge';
import type { FoodHistoryEntry, FoodLog } from '../shared/types';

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

const read = (path: string) => readFileSync(path, 'utf8');
const geminiKey = 'AIza' + 'A'.repeat(35);
const replacementKey = 'AIza' + 'B'.repeat(35);
const openAiKey = 'sk-provider-key-123';
const MODE_KEY = 'reshape.scanner.mode.v1';
const MODE_SOURCE_KEY = 'reshape.scanner.mode-source.v2';
const API_KEY = 'reshape.scanner.gemini-key.v1';
const OPENAI_KEY = 'reshape.scanner.openai-key.v1';

const rawStorage = () => [...state.storage.entries()].sort(([a], [b]) => a.localeCompare(b));

function failSetOnce(key: string) {
  let failed = false;
  state.set.mockImplementation(async (name: string, value: string) => {
    if (!failed && name === key) {
      failed = true;
      throw new Error('secure store write failed');
    }
    state.storage.set(name, value);
  });
}

function failRemoveOnce(key: string) {
  let failed = false;
  state.remove.mockImplementation(async (name: string) => {
    if (!failed && name === key) {
      failed = true;
      throw new Error('secure store delete failed');
    }
    state.storage.delete(name);
  });
}

const log = (id: string, date = '2026-12-20', name = id): FoodLog => ({
  id, name, serving: '1 serving', source: 'manual',
  macros: { calories: 100, protein: 5, carbs: 10, fat: 2 },
  date, meal: 'lunch', createdAt: '2026-12-20T08:00:00.000Z',
});

const history = (id: string, logCount: number): FoodHistoryEntry => ({
  id, name: id, serving: '1 serving', source: 'manual',
  macros: { calories: 100, protein: 5, carbs: 10, fat: 2 },
  lastLoggedAt: '2026-12-20T08:00:00.000Z', logCount,
});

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

describe('round 26 main fixes', () => {
  it('focus reload preserves an unsaved BYOK draft and refreshes saved truth', async () => {
    const settings = await import('../src/lib/scannerSettings');
    const saved = {
      mode: 'proxy' as const,
      hasApiKey: true,
      hasOpenAiKey: false,
      openAiBaseUrl: 'https://saved.example.com/v1',
      openAiModel: 'saved-model',
    };
    const draft = { mode: 'byok' as const, baseUrl: 'https://draft.example.com/v1', model: 'draft-model' };
    // Every edited field survives focus. Saved mode and saved key
    // notes still refresh so the check mark stays honest.
    expect(settings.scannerFocusSync(saved, draft, { mode: true, baseUrl: true, model: true })).toEqual({
      mode: 'byok',
      savedMode: 'proxy',
      hasApiKey: true,
      hasOpenAiKey: false,
      baseUrl: 'https://draft.example.com/v1',
      model: 'draft-model',
    });
    // A clean screen follows saved truth, which is how the other
    // copy of these settings stops going stale.
    expect(settings.scannerFocusSync(saved, draft, { mode: false, baseUrl: false, model: false })).toEqual({
      mode: 'proxy',
      savedMode: 'proxy',
      hasApiKey: true,
      hasOpenAiKey: false,
      baseUrl: 'https://saved.example.com/v1',
      model: 'saved-model',
    });
    // Partial drafts preserve only the edited field.
    const partial = settings.scannerFocusSync(saved, draft, { mode: true, baseUrl: false, model: false });
    expect(partial.mode).toBe('byok');
    expect(partial.baseUrl).toBe('https://saved.example.com/v1');
    expect(partial.model).toBe('saved-model');

    const screen = read('client/IntelligenceSettings.tsx');
    expect(screen).toContain('scannerFocusSync(settings, draftRef.current, dirtyRef.current)');
    expect(screen).toContain('dirtyRef.current.mode = true;');
    expect(screen).toContain('dirtyRef.current.baseUrl = true;');
    expect(screen).toContain('dirtyRef.current.model = true;');
    expect(screen).toContain("dirtyRef.current = { mode: false, baseUrl: false, model: false };");
    // The focus reload never writes typed keys, so an unsaved key
    // draft cannot be wiped by leaving and returning.
    const focusBlock = screen.slice(screen.indexOf('useFocusEffect(useCallback'), screen.indexOf('const adaptive'));
    expect(focusBlock).not.toContain('setKey(');
    expect(focusBlock).not.toContain('setOpenAiKey(');
    // Inputs lock while a save runs, so a late keystroke cannot be
    // cleared by the save that started before it.
    expect(screen.match(/editable=\{!busy\}/g)).toHaveLength(4);
  });

  it('privacy copy names only the mode on screen', async () => {
    const settings = await import('../src/lib/scannerSettings');
    const proxy = settings.scannerPrivacyLines('proxy', 'proxy', false).join(' ');
    expect(proxy).toContain('private server');
    expect(proxy).toContain('No key is needed');
    expect(proxy).toContain('not used by Server scanner');
    expect(proxy).not.toContain('Google');
    expect(proxy).not.toContain('provider');

    const byok = settings.scannerPrivacyLines('byok', 'byok', false).join(' ');
    expect(byok).toContain('sent directly to Google');
    expect(byok).toContain('personal API quota');
    expect(byok).toContain('secure device storage');
    expect(byok).not.toContain('private server');
    expect(byok).not.toContain('provider');

    const openai = settings.scannerPrivacyLines('openai', 'openai', false).join(' ');
    expect(openai).toContain('go only to your provider');
    expect(openai).toContain('sent only to your provider');
    expect(openai).toContain('Voice recording needs Server scanner or your Gemini key.');
    expect(openai).not.toContain('Google');
    expect(openai).not.toContain('private server');

    // Web keys live in memory in every key mode.
    expect(settings.scannerPrivacyLines('byok', 'byok', true).join(' ')).toContain('stays in memory and clears on reload');
    expect(settings.scannerPrivacyLines('openai', 'openai', true).join(' ')).toContain('stays in memory and clears on reload');
    expect(settings.scannerPrivacyLines('proxy', 'proxy', true).join(' ')).toContain('browser memory');

    // An unsaved pick is labelled not active, a saved pick is not.
    expect(settings.scannerPrivacyLines('byok', 'proxy', false).at(-1))
      .toBe('This choice is not active until you save scanner settings.');
    expect(settings.scannerPrivacyLines('byok', 'byok', false).join(' '))
      .not.toContain('not active');

    for (const mode of ['proxy', 'byok', 'openai'] as const) {
      for (const isWeb of [false, true]) {
        for (const line of settings.scannerPrivacyLines(mode, 'proxy', isWeb)) {
          expect(line).not.toMatch(/[-–—]/);
          expect(line).not.toContain('Oracle');
        }
      }
    }

    const screen = read('client/IntelligenceSettings.tsx');
    expect(screen).toContain("scannerPrivacyLines(mode, savedMode, Platform.OS === 'web')");
    expect(screen).not.toContain('Server scanner is selected automatically');
    expect(screen).not.toContain("sent to Google when scanning.'}</Text>");
    const about = read('client/screens/SettingsScreen.tsx');
    expect(about).toContain('Scanner keys you save stay in secure device storage');
    expect(about).toContain('Meal photos go to the scanner saved in AI and scanner settings.');
    expect(about).not.toContain('Your Gemini key stays in secure device storage');
  });

  it('failed meal rollback recompletes only with no later edit to the day', () => {
    const date = '2026-12-20';
    const before = log('a');
    const failed = log('failed');
    const rollback: FailedMealRollback = {
      logId: 'failed',
      historyKey: 'failed-food',
      date,
      wasCompletedDay: true,
      dayLogsBefore: [before],
      reopenedVersion: 2,
    };
    const day = (logs: FoodLog[], version = 2, completed = false) => ({
      logs,
      foodHistory: [history('a', 1), history('failed-food', 1)],
      completedDays: completed ? [date] : [],
      completedDayStates: [{ date, completed, version }],
    });

    // No later edit. The failed meal and its history go, and the
    // day is complete again at a higher version.
    const restored = withoutFailedMeal(day([before, failed]), rollback);
    expect(restored.logs).toEqual([before]);
    expect(restored.foodHistory).toEqual([history('a', 1)]);
    expect(restored.completedDays).toEqual([date]);
    expect(restored.completedDayStates).toEqual([{ date, completed: true, version: 3 }]);

    // A surviving later add, edit or delete on the same day keeps
    // the day open. The failed meal is still removed.
    const laterAdd = withoutFailedMeal(day([before, failed, log('later')]), rollback);
    expect(laterAdd.logs.map(entry => entry.id)).toEqual(['a', 'later']);
    expect(laterAdd.completedDays).toEqual([]);
    expect(laterAdd.completedDayStates).toEqual([{ date, completed: false, version: 2 }]);

    const laterEdit = withoutFailedMeal(day([{ ...before, name: 'edited a' }, failed]), rollback);
    expect(laterEdit.completedDays).toEqual([]);

    const laterDelete = withoutFailedMeal(day([failed]), rollback);
    expect(laterDelete.logs).toEqual([]);
    expect(laterDelete.completedDays).toEqual([]);

    // Confirming and reopening again after the failed add is a
    // later choice. The version moved, so rollback must not undo it.
    const reopenedAgain = withoutFailedMeal(day([before, failed], 4), rollback);
    expect(reopenedAgain.completedDays).toEqual([]);
    expect(reopenedAgain.completedDayStates).toEqual([{ date, completed: false, version: 4 }]);

    // A later edit to another day does not block the restore.
    const otherDay = withoutFailedMeal(day([before, failed, log('other', '2026-12-19')]), rollback);
    expect(otherDay.logs.map(entry => entry.id)).toEqual(['a', 'other']);
    expect(otherDay.completedDays).toEqual([date]);

    // Two failed meals on one day are not later edits for each
    // other. Removing both restores the completed day.
    const second: FailedMealRollback = { ...rollback, logId: 'failed-two', historyKey: 'failed-two-food' };
    const both = {
      logs: [before, failed, log('failed-two')],
      foodHistory: [history('a', 1), history('failed-food', 1), history('failed-two-food', 1)],
      completedDays: [] as string[],
      completedDayStates: [{ date, completed: false, version: 2 }],
    };
    const afterFirst = withoutFailedMeal(both, rollback, ['failed-two']);
    const afterSecond = withoutFailedMeal(afterFirst, second, ['failed']);
    expect(afterSecond.logs).toEqual([before]);
    expect(afterSecond.completedDays).toEqual([date]);

    // A day that was open before the failed add stays open, an
    // unknown reopen version never guesses, and a missing failed
    // meal changes nothing at all.
    expect(withoutFailedMeal(day([before, failed]), { ...rollback, wasCompletedDay: false }).completedDays)
      .toEqual([]);
    expect(withoutFailedMeal(day([before, failed]), { ...rollback, reopenedVersion: null }).completedDays)
      .toEqual([]);
    const untouched = day([before]);
    expect(withoutFailedMeal(untouched, rollback)).toBe(untouched);

    const store = read('src/store.tsx');
    expect(store).toContain('const dayLogsBefore: FoodLog[] = wasCompletedDay');
    expect(store).toContain('const reopenedVersion = wasCompletedDay');
    expect(store).toContain('rollback: { logId: log.id, historyKey: snapshot.id, date, wasCompletedDay, dayLogsBefore, reopenedVersion }');
    expect(store).toContain('next = withoutFailedMeal(next, info.rollback, otherFailedLogIds);');
  });

  it('scanner save rolls every touched key back on Android', async () => {
    state.os = 'android';
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('byok', geminiKey);
    const before = rawStorage();
    // The new key lands, then the mode write fails. The old key and
    // old mode must come back exactly, with no half saved state.
    failSetOnce(MODE_KEY);
    await expect(settings.saveScannerSettings('byok', replacementKey))
      .rejects.toThrow('Could not save scanner settings securely. Please try again.');
    expect(rawStorage()).toEqual(before);
    expect((await settings.getScannerCredentials()).apiKey).toBe(geminiKey);
    expect((await settings.getScannerSettings()).mode).toBe('byok');
    // A retry after the failure saves cleanly.
    await settings.saveScannerSettings('byok', replacementKey);
    expect((await settings.getScannerCredentials()).apiKey).toBe(replacementKey);
  });

  it('provider save and proxy save roll back on iOS', async () => {
    state.os = 'ios';
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('byok', geminiKey);
    await settings.saveScannerSettings('proxy');
    const before = rawStorage();
    // Provider key, base, model and mode land, then the mode source
    // write fails. Every one of them rolls back and the hidden
    // Gemini key stays saved under the server scanner.
    failSetOnce(MODE_SOURCE_KEY);
    await expect(settings.saveScannerSettings('openai', '', {
      key: openAiKey,
      baseUrl: 'https://provider.example.com/v1',
      model: 'vision-model',
    })).rejects.toThrow('Could not save scanner settings securely');
    expect(rawStorage()).toEqual(before);
    expect(await settings.getScannerSettings()).toEqual({
      mode: 'proxy',
      hasApiKey: true,
      hasOpenAiKey: false,
      openAiBaseUrl: 'https://api.openai.com/v1',
      openAiModel: 'gpt-4o-mini',
    });

    // Saving the server scanner over a saved Gemini mode also rolls
    // the mode back when the last write fails.
    await settings.saveScannerSettings('byok', '');
    const byokBefore = rawStorage();
    failSetOnce(MODE_SOURCE_KEY);
    await expect(settings.saveScannerSettings('proxy')).rejects.toThrow('Could not save');
    expect(rawStorage()).toEqual(byokBefore);
    expect((await settings.getScannerSettings()).mode).toBe('byok');
  });

  it('key clear rolls mode and key back together', async () => {
    state.os = 'android';
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('byok', geminiKey);
    const byokBefore = rawStorage();
    // Mode flips to proxy, then the key delete fails. Both restore,
    // so the app never sits on the server scanner with the key the
    // user asked to remove still saved.
    failRemoveOnce(API_KEY);
    await expect(settings.clearScannerApiKey())
      .rejects.toThrow('Could not remove the scanner key. Unlock your device and try again.');
    expect(rawStorage()).toEqual(byokBefore);
    expect((await settings.getScannerSettings()).mode).toBe('byok');
    expect((await settings.getScannerSettings()).hasApiKey).toBe(true);
    await settings.clearScannerApiKey();
    expect((await settings.getScannerSettings()).mode).toBe('proxy');
    expect((await settings.getScannerSettings()).hasApiKey).toBe(false);

    await settings.saveScannerSettings('openai', '', {
      key: openAiKey,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    });
    const openAiBefore = rawStorage();
    failRemoveOnce(OPENAI_KEY);
    await expect(settings.clearOpenAiKey()).rejects.toThrow('Could not remove the scanner key');
    expect(rawStorage()).toEqual(openAiBefore);
    expect((await settings.getScannerSettings()).mode).toBe('openai');
    await settings.clearOpenAiKey();
    expect((await settings.getScannerSettings()).mode).toBe('proxy');

    // Clearing an unused key never touches the saved mode, even
    // when the delete fails.
    await settings.saveScannerSettings('byok', geminiKey);
    await settings.saveScannerSettings('openai', '', {
      key: openAiKey,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    });
    const unusedBefore = rawStorage();
    failRemoveOnce(API_KEY);
    await expect(settings.clearScannerApiKey()).rejects.toThrow('Could not remove');
    expect(rawStorage()).toEqual(unusedBefore);
    expect((await settings.getScannerSettings()).mode).toBe('openai');
  });

  it('account boundary clear removes what it can and restores no secret', async () => {
    state.os = 'ios';
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('openai', '', {
      key: openAiKey,
      baseUrl: 'https://provider.example.com/v1',
      model: 'vision-model',
    });
    await settings.saveScannerSettings('byok', geminiKey);
    failRemoveOnce(API_KEY);
    await expect(settings.clearAllScannerSettings())
      .rejects.toThrow('Could not remove scanner settings. Unlock your device and try again.');
    // Every other delete still ran. Only the failed key remains,
    // and nothing was restored for a tidy state.
    expect(rawStorage()).toEqual([[API_KEY, geminiKey]]);
    expect(state.storage.has(MODE_KEY)).toBe(false);
    expect(state.storage.has(OPENAI_KEY)).toBe(false);
  });

  it('web scanner settings stay in memory with no secure store writes', async () => {
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('byok', geminiKey);
    await settings.clearScannerApiKey();
    expect(state.set).not.toHaveBeenCalled();
    expect(state.remove).not.toHaveBeenCalled();
    expect((await settings.getScannerSettings()).mode).toBe('proxy');
  });

  it('Android uses the same paths with no platform branch', () => {
    for (const path of [
      'src/lib/scannerSettings.ts',
      'client/IntelligenceSettings.tsx',
      'shared/diaryMerge.ts',
    ]) {
      const source = read(path);
      expect(source).not.toContain("Platform.OS === 'android'");
      expect(source).not.toContain("Platform.OS !== 'android'");
      expect(source).not.toContain('Platform.OS == "android"');
    }
  });
});
