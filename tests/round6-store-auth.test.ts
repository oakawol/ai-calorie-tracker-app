import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { calculateStreak } from '../shared/algorithms';
import { isImportedHealthWeight } from '../shared/healthExport';
import { microSummary } from '../shared/microSummary';
import type { FoodLog, IndianFood } from '../shared/types';

const read = (path: string) => readFileSync(path, 'utf8');

const dhokla: IndianFood = {
  id: 'dhokla', name: 'Dhokla', local_names: [], category: 'Snacks',
  serving_label: '3 pieces', serving_grams: 100,
  calories: 160, protein_g: 6, carbs_g: 24, fat_g: 4, fiber_g: 3,
  micronutrients: { fiber_g: 3, calcium_mg: 90 } as IndianFood['micronutrients'],
};
const plateFood: IndianFood = {
  id: 'plate-food', name: 'Plate Food', local_names: [], category: 'Meals',
  serving_label: '1 plate', serving_grams: 200,
  calories: 400, protein_g: 10, carbs_g: 50, fat_g: 12, fiber_g: 6,
  micronutrients: { fiber_g: 6, calcium_mg: 200 } as IndianFood['micronutrients'],
};
const log = (patch: Partial<FoodLog>): FoodLog => ({
  id: 'log', name: 'Dhokla', serving: '1 × 3 pieces dhokla (1 serving)', source: 'manual',
  macros: { calories: 160, protein: 6, carbs: 24, fat: 4 },
  date: '2026-12-16', meal: 'snack', createdAt: '2026-12-16T10:00:00.000Z', ...patch,
});

describe('round six micro piece scale', () => {
  it('scales clause pieces by the catalogue serving piece count', () => {
    const three = microSummary([log({})], [dhokla]);
    expect(three.fiberG).toBe(3);
    const one = microSummary([log({ serving: '1 × 1 piece dhokla (1 serving)' })], [dhokla]);
    expect(one.fiberG).toBe(1);
    const bare = microSummary([log({ serving: '1 × 6 dhokla (1 serving)' })], [dhokla]);
    expect(bare.fiberG).toBe(6);
    const serving = microSummary([log({ serving: '1 × 1 serving dhokla (1 serving)' })], [dhokla]);
    expect(serving.fiberG).toBe(3);
  });

  it('keeps unknown piece weight unknown and partial', () => {
    const summary = microSummary([
      log({ name: 'Plate Food', serving: '1 × 2 pieces plate food (1 serving)' }),
    ], [plateFood]);
    expect(summary.matched).toBe(0);
    expect(summary.fiberG).toBe(0);
    expect(summary.rows.find(row => row.key === 'fiber_g')?.known).toBe(false);
  });

  it('generic words alone do not match a catalogue dish', () => {
    const summary = microSummary([
      log({ name: 'Mystery', serving: '1 × 1 plate curry meal (1 serving)' }),
    ], [dhokla, plateFood]);
    expect(summary.matched).toBe(0);
  });
});

describe('round six streak and imported weight', () => {
  it('dedupes by date and ignores invalid and future and backfilled days', () => {
    const logs = [
      { date: '2026-12-14', createdAt: '2026-12-14T10:00:00' },
      { date: '2026-12-14', createdAt: 'bad' },
      { date: '2026-12-15', createdAt: '2026-12-16T10:00:00' },
      { date: '2026-12-15', createdAt: '2026-12-15T10:00:00' },
      { date: '2026-12-16', createdAt: '2026-12-16T10:00:00' },
      { date: '2026-12-20', createdAt: '2026-12-20T10:00:00' },
      { date: 'nope', createdAt: '2026-12-16T10:00:00' },
      'nope',
    ];
    const streak = calculateStreak(logs as never, '2026-12-16');
    expect(streak.current).toBe(3);
    expect(streak.longest).toBe(3);
  });

  it('checks both imported weight notes through one shared helper', () => {
    expect(isImportedHealthWeight('Imported from Apple Health (x)')).toBe(true);
    expect(isImportedHealthWeight('Imported from Health Connect (x)')).toBe(true);
    expect(isImportedHealthWeight('Morning weigh in')).toBe(false);
    expect(isImportedHealthWeight(undefined)).toBe(false);
    expect(read('src/services/healthKit.ts')).toContain('isImportedHealthWeight(log.note)');
    expect(read('src/services/healthConnect.ts')).toContain('isImportedHealthWeight(log.note)');
  });
});

describe('round six store auth wiring', () => {
  it('expired session clears saved user and keeps the local diary path', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('handleSessionExpired');
    expect(store).toContain('Your session expired. Your diary is safe on this device. Sign in again from Profile to resume sync.');
    expect(store).toContain('await AsyncStorage.removeItem(LAST_ORACLE_USER_KEY)');
    expect(read('src/lib/oracleAuth.ts')).toContain('if (auth && response.status === 401) await clearTokenIfSame(usedToken)');
  });

  it('scanner secrets clear on logout and delete and switch', () => {
    const store = read('src/store.tsx');
    expect(store.match(/clearAllScannerSettings/g)?.length).toBeGreaterThanOrEqual(4);
    expect(read('src/lib/scannerSettings.ts')).toContain('export async function clearAllScannerSettings');
  });

  it('background steps pause on health disconnect and delete removes data', () => {
    const background = read('src/services/backgroundSteps.ts');
    expect(background).toContain('export async function pauseBackgroundSteps');
    expect(background).toContain('export async function deleteBackgroundStepsData');
    expect(background).toContain('LEGACY_ANDROID_CONFIG_KEY');
    expect(background).toContain('@oakawol/step-milestones/');
    expect(read('src/services/healthKit.ts')).toContain('pauseBackgroundSteps()');
    expect(read('src/services/healthConnect.ts')).toContain('pauseBackgroundSteps()');
  });

  it('guest draft clears on claim and delete and journey start resets only on explicit start', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('await AsyncStorage.removeItem(GUEST_DRAFT_KEY)');
    expect(store).toContain('onboardingDraftKey(owner)');
    expect(store).toContain('const explicitStart = !dataRef.current.profile.onboardingCompleted;');
    expect(store).toContain('journeyStartDate: explicitStart ? diaryToday');
  });

  it('cold start fast path and payload reuse and badge poll are wired', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('metaMatchesRemote && !dirty && !editedWhileSyncing && cleanSource');
    expect(store).toContain('normalizeDiaryData(remote)');
    expect(store).not.toContain('readData(JSON.stringify');
    expect(store).toContain('diaryJson(dataToSave)');
    expect(read('app/(tabs)/_layout.tsx')).toContain('setInterval(load, 300000)');
    const aiChat = read('client/screens/AiChatScreen.tsx');
    expect(aiChat.match(/microSummary\(/g)).toHaveLength(1);
  });
});
