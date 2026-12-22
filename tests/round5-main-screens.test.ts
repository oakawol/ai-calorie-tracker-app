import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseChatAction, scaleChatFood } from '../shared/chatActions';
import { buildChatContext } from '../shared/chatContext';
import { fastingGapForDate, fastingHoursToday, isFastingEligible } from '../shared/fasting';
import { microSummary } from '../shared/microSummary';
import { resolveWaterGoalMl } from '../shared/nutrition';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import type { Food, FoodLog } from '../shared/types';

const read = (path: string) => readFileSync(path, 'utf8');
const entry = (patch: Partial<FoodLog>): FoodLog => ({
  id: 'log',
  name: 'Meal',
  serving: '1 serving',
  source: 'manual',
  macros: { calories: 100, protein: 5, carbs: 10, fat: 3 },
  date: '2026-12-20',
  meal: 'lunch',
  createdAt: '2026-12-20T07:30:00',
  ...patch,
});

describe('round 5 main screens', () => {
  it('converts coach pounds to kilograms and rejects future weight', () => {
    expect(parseChatAction('log my weight as 150 lb')).toEqual({ kind: 'log_weight', weightKg: 68.039 });
    expect(parseChatAction('log my weight as 150 lbs')).toEqual({ kind: 'log_weight', weightKg: 68.039 });
    expect(parseChatAction('log my weight as 150 pounds')).toEqual({ kind: 'log_weight', weightKg: 68.039 });
    expect(parseChatAction('weight 150 lb')).toEqual({ kind: 'log_weight', weightKg: 68.039 });
    expect(parseChatAction('log my weight tomorrow as 68 kg')).toMatchObject({ kind: 'invalid_action' });
  });

  it('scales grams from per 100g data only when serving weight is unknown', () => {
    const withPer100: Food = {
      id: 'x', name: 'Mix', serving: '1 pack', source: 'search',
      macros: { calories: 999, protein: 99, carbs: 99, fat: 99 },
      nutritionPer100g: { calories: 200, protein: 10, carbs: 20, fat: 5, fiber: 4 },
      micronutrients: { iron_mg: 9 },
    };
    const scaled = scaleChatFood(withPer100, 1, 50);
    expect(scaled.serving).toBe('50 g');
    expect(scaled.servingGrams).toBe(50);
    expect(scaled.macros).toEqual({ calories: 100, protein: 5, carbs: 10, fat: 2.5 });
    expect(scaled.fiber).toBe(2);
    expect(scaled.micronutrients).toBeUndefined();
    const unknown: Food = { ...withPer100, nutritionPer100g: undefined };
    expect(() => scaleChatFood(unknown, 1, 50)).toThrow('serving weight is unknown');
    const chat = read('client/screens/AiChatScreen.tsx');
    expect(chat).toContain('serving weight is unknown so I cannot work out');
    expect(chat).not.toContain('Check the exact nutrition below');
  });

  it('keeps unknown fiber unknown and filters future weights in coach context', () => {
    const context = buildChatContext({
      today: '2026-12-20',
      now: new Date(2026, 11, 20, 12, 0),
      profile: { ...DEFAULT_PROFILE, weight: 70 },
      goals: { ...DEFAULT_GOALS },
      logs: [entry({})],
      waterLogs: [],
      weights: [
        { id: 'past', date: '2026-12-19', weight: 69 },
        { id: 'future', date: '2026-12-25', weight: 60 },
      ],
      sleepLogs: [],
      streak: { current: 1, longest: 1, freezes: 0, freezesUsed: 0, nextFreezeIn: 6, protectedDates: [] },
      steps: null,
      sleepHours: null,
      fiberG: null,
      fiberCoveragePct: 0,
    });
    expect(context).toContain('fiber unknown');
    expect(context).toContain('using known fiber only');
    expect(context).toContain('69 kg (logged 2026-12-19)');
    expect(context).not.toContain('60 kg');
    const partial = buildChatContext({
      today: '2026-12-20',
      profile: { ...DEFAULT_PROFILE },
      goals: { ...DEFAULT_GOALS },
      logs: [entry({ fiber: 5 })],
      waterLogs: [],
      weights: [],
      sleepLogs: [],
      streak: { current: 1, longest: 1, freezes: 0, freezesUsed: 0, nextFreezeIn: 6, protectedDates: [] },
      steps: null,
      sleepHours: null,
      fiberG: 5,
      fiberCoveragePct: 50,
    });
    expect(partial).toContain('fiber at least 5 g with fiber known for 50 percent of foods');
  });

  it('labels partial vitamin and mineral groups with known counts', () => {
    const summary = microSummary([entry({ micronutrients: { vitamin_a_mcg: 450, calcium_mg: 500 } })], []);
    expect(summary.vitaminsPctLabel).toBe('50% partial 1 of 11 known');
    expect(summary.mineralsPctLabel).toBe('50% partial 1 of 5 known');
  });

  it('caps stale fasting beyond the sane limit and uses the cutoff hour', () => {
    const old = entry({ id: 'old', date: '2026-12-17', createdAt: '2026-12-17T20:00:00' });
    const breakfast = entry({ id: 'bf', date: '2026-12-20', createdAt: '2026-12-20T08:00:00' });
    expect(fastingGapForDate([old, breakfast], '2026-12-20')).toBeNull();
    expect(fastingHoursToday([old], '2026-12-20', Date.parse('2026-12-20T10:00:00')).hours).toBeNull();
    const dinner = entry({ id: 'dinner', date: '2026-12-19', createdAt: '2026-12-19T20:00:00' });
    expect(fastingGapForDate([dinner, breakfast], '2026-12-20')).toBeCloseTo(12);
    const afterMidnight = entry({ date: '2026-12-19', createdAt: '2026-12-20T03:00:00' });
    expect(isFastingEligible(afterMidnight, 4)).toBe(true);
    expect(isFastingEligible(afterMidnight, 2)).toBe(false);
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('fastingTargetHours');
    expect(log).toContain('updateAppSettings({ fastingTargetHours: target })');
    expect(log).toContain('n.appSettings.dayCutoffHour');
  });

  it('uses one water goal helper with custom profile goal first', () => {
    const profile = { ...DEFAULT_PROFILE, weight: 68, waterGoalMl: 3100 };
    expect(resolveWaterGoalMl(profile, { ...DEFAULT_GOALS, waterMl: 2500 })).toBe(3100);
    expect(resolveWaterGoalMl({ ...profile, waterGoalMl: undefined }, { ...DEFAULT_GOALS, waterMl: 2600 })).toBe(2600);
    for (const path of [
      'client/screens/TodayScreen.tsx',
      'client/screens/LogScreen.tsx',
      'client/screens/ProfileScreen.tsx',
      'client/screens/ProgressScreen.tsx',
      'client/screens/WeeklyReportScreen.tsx',
      'client/screens/AiChatScreen.tsx',
      'client/HydrationCard.tsx',
      'shared/chatContext.ts',
    ]) {
      expect(read(path)).toContain('resolveWaterGoalMl');
    }
  });

  it('preserves manual goals and recomputes profile after weight delete in store', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('manualGoals: true');
    expect(store).toContain('goalsForProfilePatch');
    expect(store).toContain('goalsForWeightChange');
    expect(store).toContain("date > localDate()");
    expect(store).toContain('latestPastWeight(weights, localDate())');
    expect(store).toContain('removeWeightFromHealth(date, deleted.weight, owner)');
    expect(store).toContain("'dailyStepsGoal'");
    expect(store).toContain("'bodyFatPct'");
    expect(store).toContain('explicitGoalKeys.some(key => key in patch)');
  });

  it('exports iOS meal edits with rising version and deletes zero samples', () => {
    const health = read('src/services/healthKit.ts');
    expect(health).toContain('HKSyncVersion: Date.now()');
    expect(health).not.toContain('HKSyncVersion: 1');
    expect(health).toContain('(!entry.extra && entry.value === 0)');
    expect(health).toContain('deleteObjects(entry.type');
    expect(health).toContain('addWeightTombstone');
    expect(health).toContain('readWeightTombstones');
    const connect = read('src/services/healthConnect.ts');
    expect(connect).toContain('removeWeightFromHealthConnect');
    expect(connect).toContain("deleteRecordsByUuids('Weight'");
  });

  it('names the home zone by goal and shows unknown steps burn', () => {
    const today = read('client/screens/TodayScreen.tsx');
    expect(today).toContain("'Muscle Gain Zone'");
    expect(today).toContain("'Maintenance Zone'");
    expect(today).toContain("steps === null ? 'Unknown'");
  });

  it('fixes body fat slider range and age from date of birth', () => {
    const settings = read('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('min={5} max={60}');
    expect(settings).not.toContain('min={5} max={50}');
    expect(settings).toContain('ageFromDateOfBirth(cleanDob)');
    expect(settings).toContain('patch.age = dobAge');
    expect(settings).toContain('lose weight 1.6 g per kg');
    expect(settings).toContain('maintain weight 1.4 g per kg');
    expect(settings).toContain('capped at 40 percent of daily calories');
  });

  it('only claims background steps on after registration succeeds', () => {
    const background = read('src/services/backgroundSteps.ts');
    const android = background.slice(background.indexOf('const previous = await readConfig();'));
    expect(android.indexOf('await registerAndroidTask();')).toBeLessThan(android.indexOf('await writeConfig({ enabled: true'));
    expect(background).toContain('enabled: ownConfig && config.enabled && registered');
  });

  it('stores card dates and checks fresh records before confirm and undo', () => {
    const chat = read('client/screens/AiChatScreen.tsx');
    expect(chat).toContain('date: today');
    expect(chat).toContain('card.date !== diaryRef.current.todayDate');
    expect(chat).toContain('const fresh = diaryRef.current;');
    expect(chat).toContain('fresh.logs.some(log => log.id === card.foodLogId)');
    expect(chat).toContain('fresh.waterLogs.some(log => log.id === card.waterLogId)');
    expect(chat).toContain('current.weight !== card.weightKg');
  });

  it('uses effective capped goals and completed days in weekly report', () => {
    const weekly = read('client/screens/WeeklyReportScreen.tsx');
    expect(weekly).toContain('n.goalsForDate(date).calories');
    expect(weekly).toContain('n.goalsForDate(date).protein');
    expect(weekly).toContain('completedWeekDays');
    expect(weekly).toContain('completedAvgCalories');
    expect(weekly).not.toContain('n.profile.proteinGoalG ?? n.baseGoals.protein');
  });

  it('uses Android sleep stages and keeps no record steps unknown', () => {
    const connect = read('src/services/healthConnect.ts');
    expect(connect).toContain('asleepStages');
    expect(connect).toContain('record.stages');
    expect(connect).toContain('knownAggregateValue(steps?.COUNT_TOTAL, steps?.dataOrigins)');
    expect(connect).toContain('stepRecords?.records.length ? nonnegative(steps?.COUNT_TOTAL) : null');
    expect(connect).toContain('stepBuckets = skeleton.map(() => null)');
  });
});
