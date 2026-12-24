import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diaryValuesEqual } from '../shared/diaryMerge';
import { sameSavedFood } from '../shared/foodHistory';
import type { Food } from '../shared/types';

const read = (path: string) => readFileSync(path, 'utf8');
const food = (patch: Partial<Food>): Food => ({
  id: 'food',
  name: 'Paneer',
  serving: '100 g',
  source: 'manual',
  macros: { calories: 265, protein: 18, carbs: 3.6, fat: 20 },
  ...patch,
});

describe('round eleven main screens track', () => {
  it('saved food gate keeps every exact match path reachable', () => {
    expect(sameSavedFood(
      food({ barcode: '890-123', macros: { calories: 1, protein: 0, carbs: 0, fat: 0 } }),
      food({ name: 'Other name', barcode: '890123', serving: '100g' }),
    )).toBe(true);
    expect(sameSavedFood(
      food({ foodId: 'paneer-1', macros: { calories: 1, protein: 0, carbs: 0, fat: 0 } }),
      food({ name: 'Other name', foodId: ' Paneer-1 ', serving: '100g' }),
    )).toBe(true);
    expect(sameSavedFood(food({}), food({ name: ' paneer ', serving: '100g' }))).toBe(true);
    expect(sameSavedFood(food({}), food({ macros: { calories: 266, protein: 18, carbs: 3.6, fat: 20 } }))).toBe(false);
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('savedCandidates.some(saved => couldMatchSaved(saved, candidate))');
    expect(log).toContain('const liked = isLiked(item);');
    expect(log).not.toContain('color={isLiked(item)');
    const library = read('client/FoodLibrary.tsx');
    expect(library).toContain('const liked=isLiked(food);return');
    expect(library.match(/isLiked\(food\)/g)).toHaveLength(1);
  });

  it('store no-op writes skip diary persist and sync', () => {
    expect(diaryValuesEqual({ fiber: undefined, calories: 100 }, { calories: 100 })).toBe(true);
    const store = read('src/store.tsx');
    expect(store).toContain('diaryValuesEqual(profile, current.profile) && diaryValuesEqual(goals, current.goals) ? current');
    expect(store).toContain('diaryValuesEqual(nextGoals, current.goals) && diaryValuesEqual(nextProfile, current.profile)');
    expect(store).toContain('current.completedDays.includes(date) === complete ? current');
    expect(store).toContain('if (diaryValuesEqual(updated, existing)) return current;');
    expect(store).toContain('current.milestones.some(m => m.id === milestoneId) ?');
    expect(store).toContain('return logsChanged || historyChanged || savedChanged');
    expect(store).toContain('if (currentMutation(result) && result.before !== result.next) { const owner = result.owner; void healthWrite(() => writeWeightToHealth');
    expect(store).toContain('if (!deleted) return;');
    expect(store).toContain('void healthWrite(() => removeWeightFromHealth(date, deleted.weight, owner), owner);');
  });

  it('settings date of birth stays owned by the current account and age saves only on save', () => {
    const settings = read('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('const dobOwnerRef = useRef<string | null>(null);');
    expect(settings).toContain('dobOwnerRef.current = null;');
    expect(settings).toContain('dobOwnerRef.current = ownerKey;');
    expect(settings).toContain('Age from date of birth changes only when Save is pressed');
    expect(settings).not.toContain('ageToSyncFromDob');
    expect(settings).toContain("dobOwnerRef.current = n.user?.id ?? 'guest'; dobDirtyRef.current = true; setDob(value);");
  });

  it('profile late saves do not write form state into the next account', () => {
    const profile = read('client/screens/ProfileScreen.tsx');
    expect(profile).toContain("ownerAtTap?: string");
    expect(profile).toContain("if ((accountRef.current ?? 'guest') !== ownerAtTap) return;");
    expect(profile).toContain("}, 'Journey targets saved.', ownerAtTap);");
    expect(profile).toContain("}, 'Your goals are updated.', ownerAtTap);");
    expect(profile).toContain("if ((accountRef.current ?? 'guest') === ownerAtTap) setWeeklyReport(saved);");
  });

  it('hidden nutrition cards and weekly typing skip repeated work', () => {
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('if (mode !== null || !n.appSettings.fastingTracker) return null;');
    expect(log).toContain('const nutritionDateStrip = mode === null ? <ScrollView');
    expect(log).toContain('const nutritionSummaryCards = mode === null ? <View');
    expect(log).toContain('const nutritionMealCards = mode === null ? MEALS.map');
    expect(log).toContain('const fiberRow = micros.rows.find');
    const weekly = read('client/screens/WeeklyReportScreen.tsx');
    expect(weekly).toContain('const totals = useMemo(() => sumMacros(weekLogs), [weekLogs]);');
    expect(weekly).toContain('const sortedWeights = useMemo(');
    expect(weekly).toContain('const dayMacros = useMemo(');
    expect(weekly).toContain('const ratio = row.ratio(date);');
    expect(weekly).not.toContain('heatColor(row.ratio(date))');
    const today = read('client/screens/TodayScreen.tsx');
    expect(today).toContain('const mealTotals = useMemo(');
    const progress = read('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('const weekWaterLitres = useMemo(');
    expect(progress).toContain('waterLitres={weekWaterLitres}');
  });
});
