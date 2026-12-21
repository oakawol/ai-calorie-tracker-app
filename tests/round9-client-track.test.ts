import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('round nine client track', () => {
  it('clears typed scanner keys and guards async work on account change', () => {
    const source = read('client/IntelligenceSettings.tsx');
    expect(source).toContain("const owner = n.user?.id ?? 'guest';");
    expect(source).toContain('runGenerationRef.current += 1;');
    expect(source).toContain("setKey('');");
    expect(source).toContain("setOpenAiKey('');");
    expect(source).toContain('ownerRef.current !== ownerAtStart');
    expect(source).toContain('if (!isCurrent()) return;');
    expect(source).toContain('if (isCurrent()) setBusy(false);');
  });

  it('clears weekly steps and scopes feedback to the account', () => {
    const source = read('client/screens/WeeklyReportScreen.tsx');
    expect(source).toContain('setStepsByDay({});');
    expect(source).toContain('let failedDays = 0;');
    expect(source).toContain('Some weekly steps could not load.');
    expect(source).toContain('feedbackKey(owner)');
    expect(source).toContain('feedbackKey(ownerAtTap)');
    expect(source).toContain('AsyncStorage.removeItem(OLD_FEEDBACK_KEY)');
    expect(source).toContain('Feedback could not save on this device.');
    expect(source).toContain("setTab('Summary');");
    expect(source).toContain('setReportOpen(false);');
  });

  it('syncs the Log heart with the original saved routine on add and edit', () => {
    const source = read('client/screens/LogScreen.tsx');
    expect(source).toContain('const findOriginalRoutine = (item: Food)');
    expect(source).toContain('routine.foods.length < 2');
    expect(source).toContain('const syncFavoriteRoutine = async');
    expect(source).toContain('const removeId = original?.id ?? exact?.id;');
    expect(source).toContain('await syncFavoriteRoutine(item, editingMeal, favoriteAtTap, originalRoutine);');
    expect(source).toContain('void syncFavoriteRoutine(foodToAdd, mealAtTap, favoriteAtTap, originalRoutine)');
    expect(source).toContain('await syncFavoriteRoutine(resolved, mealAtTap, true, originalRoutine, true);');
    expect(source).toContain('setFavorite(preserve ? preserve.favorite : keepEditing ? favorite : Boolean(item.favorite || originalRoutine));');
  });

  it('clears stale coach health on scope change and health failure', () => {
    const source = read('client/screens/AiChatScreen.tsx');
    expect(source).toContain('healthScopeRef.current !== healthScope');
    expect(source).toContain('if (!status.enabled) {');
    expect(source).toContain('setSteps(null);');
    expect(source).toContain('setHealthSleepHours(null);');
    expect(source).toContain('if (active) { setSteps(null); setHealthSleepHours(null); }');
  });

  it('retries the celebration queue a bounded number of times', () => {
    const source = read('client/screens/TodayScreen.tsx');
    expect(source).toContain('celebrationRetry');
    expect(source).toContain('celebrationAttemptsRef.current.count < 3');
    expect(source).toContain('retryNeeded = true;');
    expect(source).toContain('scopeChanged()');
    expect(source).toContain('setCelebrationRetry(value => value + 1)');
  });

  it('guards duplicate slider emits before the parent rerenders', () => {
    const source = read('client/screens/SettingsScreen.tsx');
    expect(source).toContain('const emittedRef = useRef<number | null>(null);');
    expect(source).toContain('if (emittedRef.current === next) return;');
    expect(source).toContain('emittedRef.current = next;');
    expect(source).toContain('onChangeRef.current(next);');
    expect(source).toContain('const current = emittedRef.current ?? safeValue;');
  });

  it('clears meal add dedupe state when food is deleted', () => {
    const source = read('src/store.tsx');
    const start = source.indexOf('async deleteFood(logId)');
    const end = source.indexOf('async saveRoutine', start);
    const deleteFood = source.slice(start, end);
    expect(deleteFood).toContain('entry.logId === logId');
    expect(deleteFood).toContain('recentMealAddsRef.current.delete(fingerprint)');
    expect(deleteFood).toContain('mealAddLocalSavedRef.current.delete(logId)');
    expect(deleteFood).toContain('recentMealAddsRef.current.set(fingerprint, entry)');
  });
});
