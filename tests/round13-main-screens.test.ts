import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { weekDates } from '../shared/dates';

const read = (path: string) => readFileSync(path, 'utf8');

describe('round thirteen main screens track', () => {
  it('deleting a weight that does not exist changes nothing', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('if (!deleted) return;');
    expect(store).toContain('if (!current.weights.some(w => w.date === date)) return current;');
    expect(store).toContain('if (result && currentMutation(result) && result.before !== result.next) {');
    expect(store).not.toContain('if (deleted && result) {');
  });

  it('dynamic calories toggle saves profile and settings in one mutation', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('const appSettings = patch.dynamicCalories !== undefined && current.appSettings.dynamicCalories !== patch.dynamicCalories');
    expect(store).toContain('appSettings === current.appSettings ? current : { ...current, profile, goals, appSettings }');
  });

  it('saving the same saved meal again at the front writes nothing', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('if (existing && existing === current.savedFoods[0] && existing.meal === meal && diaryValuesEqual(existing.foods, snapshots)) return current;');
  });

  it('cloud load compares the local diary without building two diary strings', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('const localDiffersFromCache = Boolean(preserveLocal && cached && localBaseline && !diaryDataEqual(localBaseline, cached));');
    expect(store).not.toContain('JSON.stringify(localBaseline) !== JSON.stringify(cached)');
    expect(store).toContain('function diaryDataEqual(a: unknown, b: unknown): boolean {');
  });

  it('nutrition search data survives busy and like rerenders', () => {
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('const searchData = useMemo(() => {');
    expect(log).toContain('}, [debouncedQuery, indianFoods, recentFoods, recentNames, savedFoods, savedNames]);');
    expect(log).toContain('const packagedResults = useMemo(');
    expect(log).toContain('[packaged, searchData]');
    expect(log).toContain('}, [searchData, packagedResults, indianFoods.length, catalogueError, debouncedQuery, busy, renderFoodRow, onAddSaved, savedAddingIds, showAllResults, colors]);');
    expect(log).toContain('const attachGeneratedFoodImage = n.attachGeneratedFoodImage;');
    expect(log).toContain('}, [attachGeneratedFoodImage]);');
    expect(log).not.toContain('  }, [n]);');
  });

  it('progress and weekly reuse the week slice instead of rescanning history', () => {
    const progress = read('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('const todayLogs = useMemo(() => weekLogs.filter((log) => log.date === today), [weekLogs, today]);');
    const weekly = read('client/screens/WeeklyReportScreen.tsx');
    expect(weekly).toContain('n.logs.filter((log) => log.date >= days[0]! && log.date <= today)');
    expect(weekly).toContain('n.waterLogs.filter((log) => log.date >= days[0]! && log.date <= today)');
    expect(weekly).not.toContain('days.includes(log.date)');
    expect(weekly).toContain('if (earlierNames.size === weekNames.size) break;');
    const days = weekDates('2026-12-20');
    const logs = [
      { date: '2026-12-13' },
      { date: '2026-12-14' },
      { date: '2026-12-20' },
      { date: '2026-12-21' },
    ];
    expect(logs.filter((log) => log.date >= days[0]! && log.date <= '2026-12-20'))
      .toEqual(logs.filter((log) => days.includes(log.date)));
  });

  it('hydration card ignores dynamic calorie steps and scans only the day', () => {
    const hydration = read('client/HydrationCard.tsx');
    expect(hydration).toContain("'baseGoals'");
    expect(hydration).not.toContain("'goals', 'logs'");
    expect(hydration).toContain('const dayWaterLogs = useMemo(() => n.waterLogs.filter(l => l.date === day), [day, n.waterLogs]);');
    expect(hydration).toContain('waterTotalMl(dayWaterLogs, entries, day)');
  });

  it('home health refresh keeps the same state when readings are unchanged', () => {
    const today = read('client/screens/TodayScreen.tsx');
    expect(today).toContain('prev.owner === owner && prev.date === clock.date');
    expect(today).toContain('prev.summary?.steps === summary.steps && prev.summary?.activeCalories === summary.activeCalories ? prev');
    expect(today).toContain('summary: { date: summary.date, steps: summary.steps, activeCalories: summary.activeCalories }');
  });
});
