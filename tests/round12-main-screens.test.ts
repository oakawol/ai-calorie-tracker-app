import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fastingGapForDate } from '../shared/fasting';
import type { FoodLog } from '../shared/types';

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

describe('round twelve main screens track', () => {
  it('same day body measurements merge instead of hiding earlier fields', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('const sameDay = current.bodyLogs.filter(entry => entry.date === log.date);');
    expect(store).toContain('if (log.waistCm !== undefined) merged.waistCm = log.waistCm;');
    // An identical measurement is a no-op unless the calculation
    // profile also needs to be updated. Both changes are now committed
    // inside the same store mutation.
    const action = store.slice(store.indexOf('async addBodyLog(log)'), store.indexOf('async addBiomarker(log)'));
    expect(action).toContain('if (sameDay.length === 1 && diaryValuesEqual(merged, sameDay[0])) {');
    expect(action).toContain('return profile === current.profile ? current : { ...current, profile, goals };');
    expect(action).toContain('return { ...current, bodyLogs: placed ? bodyLogs : [...bodyLogs, merged], profile, goals };');
    expect(store).toContain("throw new Error('Body fat should be between 5 and 60 percent.');");
    const progress = read('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('latestBodyPerField(d.bodyLogs, today)');
    expect(read('shared/progressLatest.ts')).toContain('latestBodyPerField');
  });

  it('reminder toggle late result cannot write into the next account', () => {
    const settings = read('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('void setRemindersEnabled(automaticReminders, ownerAtTap, effectiveSettings)');
    expect(settings).toContain('const reminder = await getReminderSettings(ownerAtTap, settings)');
    expect(settings.match(/latestAccountRef\.current !== ownerAtTap/g)?.length).toBeGreaterThanOrEqual(4);
    expect(settings).toContain('const selectedHomeNutrients =');
    expect(settings.match(/HOME_NUTRIENTS\.includes\(item\)/g)).toHaveLength(1);
  });

  it('fasting gap keeps exact result while skipping other dates first', () => {
    const dinner = entry({ id: 'dinner', date: '2026-12-19', createdAt: '2026-12-19T20:00:00' });
    const breakfast = entry({ id: 'bf', date: '2026-12-20', createdAt: '2026-12-20T08:00:00' });
    const backfill = entry({ id: 'backfill', date: '2026-12-19', createdAt: '2026-12-25T23:00:00' });
    const manyOld = Array.from({ length: 500 }, (_, index) => entry({
      id: `old-${index}`,
      date: '2026-11-01',
      createdAt: '2026-11-01T12:00:00',
    }));
    expect(fastingGapForDate([...manyOld, backfill, dinner, breakfast], '2026-12-20')).toBeCloseTo(12);
    const fasting = read('shared/fasting.ts');
    expect(fasting).toContain('if (log.date >= date || log.date < earliest) continue;');
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('const fastingData = useMemo(() => {');
    expect(log).toContain('if (mode !== null || !n.appSettings.fastingTracker) return null;');
    expect(log.match(/sumMacros\(routine\.foods\)/g)).toHaveLength(2);
  });

  it('main screens reuse one sort and one grouping pass', () => {
    const profile = read('client/screens/ProfileScreen.tsx');
    expect(profile.match(/const sortedWeights = useMemo/g)).toHaveLength(1);
    expect(profile).toContain('const journeyPace = useMemo(() => {');
    expect(profile).toContain('const previewPace = useMemo(() => {');
    const progress = read('client/screens/ProgressScreen.tsx');
    expect(progress.match(/\.sort\(\(a, b\) => a\.date\.localeCompare\(b\.date\)\)/g)).toHaveLength(1);
    expect(progress).toContain('const latestWeight = sortedWeights.at(-1);');
    expect(progress).toContain('const latestPhoto = recentPhotos[0];');
    const weekly = read('client/screens/WeeklyReportScreen.tsx');
    expect(weekly).toContain('const weekLogsByDate = useMemo(() => {');
    expect(weekly).not.toContain('weekLogs.filter((log) => log.date === date)');
    expect(weekly).not.toContain('weekLogs.some((log) => log.date === date)');
    expect(weekly).toContain('const mealMoments = useMemo(');
    expect(weekly).toContain('const routineScore = useMemo(');
    const today = read('client/screens/TodayScreen.tsx');
    expect(today).toContain('const byMeal = new Map(totals.map(meal => [meal.id, meal]));');
    const store = read('src/store.tsx');
    expect(store).toContain('diaryValuesEqual(nextProfile, current.profile) && diaryValuesEqual(goals, current.goals) && diaryValuesEqual(weights, current.weights)');
  });
});
