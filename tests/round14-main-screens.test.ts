import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { calculateWeeklySummary } from '../shared/nutrition';
import { DEFAULT_GOALS } from '../shared/seed';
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

describe('round fourteen main screens track', () => {
  it('deleting food finds the deleted day once and keeps untouched slices', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('const deleted = current.logs.find(log => log.id === logId);');
    expect(store).not.toContain('day !== current.logs.find(log => log.id === logId)?.date');
    expect(store).toContain('foodHistory: historyChanged ? foodHistory : current.foodHistory,');
    expect(store).toContain('current.completedDays.includes(deleted.date) ? current.completedDays.filter(day => day !== deleted.date) : current.completedDays');
    expect(store).toContain('current.completedDays.includes(date) ? current.completedDays.filter(day => day !== date) : current.completedDays');
    expect(store).toContain('current.completedDays.includes(existing.date) ? current.completedDays.filter(day => day !== existing.date) : current.completedDays');
  });

  it('generated image attach keeps history and saved identity when only the log changes', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('let logsChanged = false;');
    expect(store).toContain('let historyChanged = false;');
    expect(store).toContain('let savedChanged = false;');
    expect(store).toContain('foodHistory: historyChanged ? foodHistory : current.foodHistory');
    expect(store).toContain('savedFoods: savedChanged ? savedFoods : current.savedFoods');
  });

  it('same sleep and same settings values write nothing', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('if (sameDay.length === 1 && diaryValuesEqual({ ...log, id: sameDay[0]!.id }, sameDay[0])) return current;');
    expect(store).toContain('id: sameDay[0]?.id ?? id()');
    expect(store).toContain('diaryValuesEqual(dataRef.current.appSettings[key as keyof AppSettingsState], value)');
    expect(store).toContain('diaryValuesEqual(current.appSettings[key as keyof AppSettingsState], value)');
    expect(store).not.toContain('Object.is(dataRef.current.appSettings[key as keyof AppSettingsState], value)');
  });

  it('home nutrition and progress water totals reuse the day slice', () => {
    const today = read('client/screens/TodayScreen.tsx');
    expect(today).toContain('const dayWaterLogs = useMemo(() => n.waterLogs.filter(l => l.date === today), [n.waterLogs, today]);');
    expect(today).toContain('waterTotalMl(dayWaterLogs, entries, today)');
    expect(today).not.toContain('waterTotalMl(n.waterLogs, entries, today)');
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('const dayWaterLogs = useMemo(() => n.waterLogs.filter(l => l.date === n.selectedDate), [n.selectedDate, n.waterLogs]);');
    expect(log).toContain('waterTotalMl(dayWaterLogs, entries, n.selectedDate)');
    const progress = read('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('const todayWaterLogs = useMemo(() => n.waterLogs.filter((log) => log.date === today), [n.waterLogs, today]);');
    expect(progress).toContain('waterTotalMl(todayWaterLogs, todayLogs, today)');
  });

  it('progress weekly summary reads the week slice with the same result', () => {
    const progress = read('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('calculateWeeklySummary(weekLogs, n.baseGoals, today)');
    expect(progress).not.toContain('calculateWeeklySummary(n.logs, n.baseGoals, today)');
    const logs = [
      entry({ id: 'old', date: '2026-12-01', macros: { calories: 900, protein: 40, carbs: 90, fat: 30 } }),
      entry({ id: 'week-a', date: '2026-12-14' }),
      entry({ id: 'week-b', date: '2026-12-20', macros: { calories: 250, protein: 20, carbs: 20, fat: 8 } }),
      entry({ id: 'future', date: '2026-12-21', macros: { calories: 700, protein: 30, carbs: 70, fat: 20 } }),
    ];
    const weekLogs = logs.filter((log) => log.date >= '2026-12-14' && log.date <= '2026-12-20');
    expect(calculateWeeklySummary(weekLogs, DEFAULT_GOALS, '2026-12-20'))
      .toEqual(calculateWeeklySummary(logs, DEFAULT_GOALS, '2026-12-20'));
  });

  it('weekly and profile weight sorts skip the extra copy', () => {
    expect(read('client/screens/WeeklyReportScreen.tsx')).toContain('const sortedWeights = useMemo(() => n.weights');
    expect(read('client/screens/ProfileScreen.tsx')).toContain('const sortedWeights = useMemo(() => n.weights');
  });
});
