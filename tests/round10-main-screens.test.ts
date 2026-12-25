import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { microSummary } from '../shared/microSummary';
import type { FoodLog } from '../shared/types';

const read = (path: string) => readFileSync(path, 'utf8');

describe('round ten main screens track', () => {
  it('weekly fiber stays unknown when no logged food knows fiber', () => {
    const entry: FoodLog = {
      id: 'log',
      name: 'Custom food',
      serving: '1 serving',
      source: 'manual',
      macros: { calories: 100, protein: 5, carbs: 10, fat: 3 },
      date: '2026-12-20',
      meal: 'lunch',
      createdAt: '2026-12-20T06:00:00.000Z',
      missingNutrients: ['fiber'],
    };
    const fiber = microSummary([entry], []).rows.find(row => row.key === 'fiber_g');
    expect(fiber?.known).toBe(false);
    const source = read('client/screens/WeeklyReportScreen.tsx');
    expect(source).toContain('!loggedDays.length || !microTotals.known.fiber_g');
    expect(source).toContain("dailyFiber === null ? 'Unknown'");
    expect(source).toContain('fiberFloor');
    expect(source).toContain('waterTotalMl(weekWaterLogs, weekLogsByDate.get(date) ?? [], date)');
    expect(source).toContain('weekWaterFloor');
    expect(source).toContain('const water = waterByDay[date] ?? 0;');
    expect(source).not.toContain('reduce((sum, log) => sum + log.amountMl, 0)');
  });

  it('weekly journey uses valid weights and the maintain rule', () => {
    const source = read('client/screens/WeeklyReportScreen.tsx');
    expect(source).toContain('item.date <= today && isValidWeightKg(item.weight)');
    expect(source).toContain('isValidWeightKg(n.profile.startWeight)');
    expect(source).toContain('journeyProgress(startWeight, latestWeight, goalWeight, n.profile.goal)');
    expect(source).toContain('draft.rating === ratingAtTap && draft.feedback === feedbackAtTap');
  });

  it('progress clears typed state on account change and guards double saves', () => {
    const source = read('client/screens/ProgressScreen.tsx');
    expect(source).toContain('savingWeightOwnerRef');
    expect(source).toContain("setWeight('');");
    expect(source).toContain('setCameraOpen(false);');
    expect(source).toContain("<BodyMeasurementsCard key={n.user?.id ?? 'guest'}");
    expect(source).toContain('savingBodyRef.current');
    expect(source).toContain('item.date > today) return false;');
    expect(source).toContain('calendarDayNumber(item.date); return true;');
    expect(source).toContain('validMeasure(latestBody.bodyFatPct)');
    // The old owner check only guarded a second asynchronous profile
    // write after the body log save. That separate write no longer
    // exists; the account-keyed card invokes one atomic store action.
    const bodyCard = source.slice(source.indexOf('const BodyMeasurementsCard'), source.indexOf('const ProgressPhotosCard'));
    expect(bodyCard).toContain('if (savingBodyRef.current) return;');
    expect(bodyCard).toContain('void d.addBodyLog(entry).then(() => {');
    expect(bodyCard).not.toContain('d.updateProfile');
    expect(source).toContain('if (userRef.current === owner) setError(message);');
    const bodyAction = read('src/store.tsx').split('async addBodyLog(log)')[1]!.split('async addBiomarker(log)')[0]!;
    expect(bodyAction.match(/await mutate\(/g)).toHaveLength(1);
    expect(bodyAction).toContain('profile, goals');
    expect(source).toContain('if (userRef.current === owner) {');
  });

  it('settings and profile guard second writes after account change', () => {
    const settings = read('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('savingPersonalRef.current');
    expect(settings).toContain('await saveLocal(cleanPhone, cleanDob, ownerAtTap);');
    expect(settings).toContain('if (latestAccountRef.current !== ownerAtTap) return;');
    expect(settings).toContain('savingBodyFatRef.current');
    const profile = read('client/screens/ProfileScreen.tsx');
    expect(profile).toContain('if (accountRef.current !== ownerAtTap) return;');
  });

  it('store no-op mutations skip diary persist and sync', () => {
    const source = read('src/store.tsx');
    const start = source.indexOf('async function mutate');
    const end = source.indexOf('function cleanupOrphanPhotos', start);
    const mutate = source.slice(start, end);
    expect(mutate).toContain('if (next === before) {');
    expect(mutate.indexOf('if (next === before)')).toBeLessThan(mutate.indexOf('persist(dataToPersist'));
    expect(source).toContain('Object.entries(patch).every(([key, value]) => diaryValuesEqual(');
    expect(source).toContain('const deleted = current.logs.find(log => log.id === logId);');
    expect(source).toContain('result.before !== result.next');
    expect(source).toContain('const generatedSpriteKey = key ?? log.generatedSpriteKey;');
    expect(source).toContain('if (!target.generatedImagePending && (key === null || target.generatedSpriteKey === key)) return;');
  });

  it('today protein goal needs a positive goal and quantity slider is adjustable', () => {
    const today = read('client/screens/TodayScreen.tsx');
    expect(today).toContain('done: goal.protein > 0 && total.protein >= goal.protein');
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain("accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}");
    expect(log).toContain('commit(next, true);');
  });
});
