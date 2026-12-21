import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ageToSyncFromDob, homeNutrientValues, isValidWeightKg } from '../shared/appSettingsLogic';
import { microSummary } from '../shared/microSummary';
import type { FoodLog, Goals } from '../shared/types';

const read = (path: string) => readFileSync(path, 'utf8');
const goals: Goals = { calories: 2000, protein: 120, carbs: 220, fat: 60, fiber: 30, waterMl: 2500 };
const log = (patch: Partial<FoodLog>): FoodLog => ({
  id: 'log',
  name: 'Custom food',
  serving: '1 serving',
  source: 'manual',
  macros: { calories: 100, protein: 5, carbs: 10, fat: 3 },
  date: '2026-12-17',
  meal: 'lunch',
  createdAt: '2026-12-17T06:00:00.000Z',
  ...patch,
});

describe('round eight main track', () => {
  it('empty day micro values are exact zero', () => {
    const summary = microSummary([], []);
    expect(summary.fiberG).toBe(0);
    expect(summary.sugarG).toBe(0);
    expect(summary.vitaminsPct).toBe(0);
    expect(summary.mineralsPct).toBe(0);
    expect(summary.vitaminsPctLabel).toBe('0%');
    expect(summary.coveragePct).toBe(100);
    expect(summary.low).toEqual([]);
    expect(summary.rows.every(row => row.known && row.value === 0 && row.pctLabel === '0%')).toBe(true);
  });

  it('today sodium fiber sugar use micro summary values', () => {
    const entries = [log({ fiber: 2, sugar: 3, sodiumMg: 100 })];
    const micros = { rows: [
      { label: 'Fiber', value: 7, unit: 'g', rda: 30, known: true, coveragePct: 100 },
      { label: 'Sugar', value: 9, unit: 'g', rda: 50, known: true, coveragePct: 100 },
      { label: 'Sodium', value: 700, unit: 'mg', rda: 2300, known: true, coveragePct: 100 },
    ] };
    const values = homeNutrientValues(['Fiber', 'Sugar'], entries, goals, micros.rows);
    expect(values.map(item => item.value)).toEqual([7, 9]);
    const sodium = homeNutrientValues(['Sodium'], entries, goals, micros.rows);
    expect(sodium[0]?.value).toBe(700);
    const empty = homeNutrientValues(['Sodium', 'Fiber'], [], goals, microSummary([], []).rows);
    expect(empty.map(item => item.value)).toEqual([0, 0]);
  });

  it('age sync only returns a changed adult age', () => {
    const birthday = new Date(2026, 11, 21, 8, 0);
    expect(ageToSyncFromDob('2000-12-21', 25, birthday)).toBe(26);
    expect(ageToSyncFromDob('2000-12-21', 26, birthday)).toBeNull();
    expect(ageToSyncFromDob('2015-12-21', 10, birthday)).toBeNull();
    expect(ageToSyncFromDob('bad', 25, birthday)).toBeNull();
  });

  it('valid weight range is shared', () => {
    expect(isValidWeightKg(30)).toBe(true);
    expect(isValidWeightKg(400)).toBe(true);
    expect(isValidWeightKg(29.9)).toBe(false);
    expect(isValidWeightKg(Number.NaN)).toBe(false);
    expect(isValidWeightKg(undefined)).toBe(false);
  });

  it('rounded untouched fields are not patched', () => {
    const profile = read('client/screens/ProfileScreen.tsx');
    expect(profile).toContain('const changed = {');
    expect(profile).toContain('if (changed.rate)');
    expect(profile).toContain('if (changed.weight) patch.targetWeight = targetKg;');
    expect(profile).not.toContain('fiberGoal !== journeySource.fiberGoal || n.profile.fiberGoalG !== undefined');
    expect(profile).toContain('Formula preview only. Save to use this target.');
    expect(profile).toContain('Saved base target.');
    const settings = read('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('const heightChanged = !Number.isFinite(heightCm)');
    expect(settings).toContain('if (heightChanged) patch.height = heightCm;');
    expect(settings).toContain("unset ? 'Not set' : format(safeValue)");
    expect(settings).toContain('if (!bodyFatTouched)');
    const logScreen = read('client/screens/LogScreen.tsx');
    expect(logScreen).toContain('const exactUntouched = multiplier === 1');
    expect(logScreen).toContain('macros: exactMacros');
  });

  it('health steps are keyed and queued', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('healthStepsState.owner === (user?.id ?? null)');
    expect(store).toContain('healthStepsState.date === today');
    expect(store).toContain('healthSyncQueued.current = Boolean(healthSyncQueued.current || manual)');
    expect(store).toContain('setCalendarDate(current => current === localDate() ? current : localDate())');
    expect(store).toContain('ageToSyncFromDob(dob.trim(), currentAge)');
    expect(store).toContain('isValidWeightKg(current.profile.startWeight) ? current.profile.startWeight');
  });

  it('water floor and weekly shared rule are wired', () => {
    const hydration = read('client/HydrationCard.tsx');
    expect(hydration).toContain('export { hasKnownWater, waterIsFloor, weeklyWaterIsFloor }');
    expect(hydration).toContain('Some food water is unknown; total is at least this.');
    const progress = read('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('hasKnownWater(n.waterLogs, weekLogs, dates)');
    expect(progress).toContain('waterTotalMl(weekWaterLogs, logsByDate.get(date) ?? [], date)');
    expect(progress).toContain('waterIsFloor={weeklyWaterIsFloor({');
    const today = read('client/screens/TodayScreen.tsx');
    expect(today).not.toContain('Your total already includes food water');
    expect(today).toContain('Logged water plus known food water count');
  });

  it('journey maintain dot scale matches range segment', () => {
    const journey = read('client/CurrentJourneyCard.tsx');
    expect(journey).toContain('0.5 + (latestWeight - goalWeight) / 1.5625');
    expect(journey).toContain("left: '18%'");
    expect(journey).toContain("left: '82%'");
    expect(journey).toContain('dynamic kcal today');
    const profile = read('client/screens/ProfileScreen.tsx');
    expect(profile).toContain('item.date <= n.todayDate && isValidWeightKg(item.weight)');
    expect(profile).toContain('hasWeight={sortedWeights.length > 0}');
  });
});
