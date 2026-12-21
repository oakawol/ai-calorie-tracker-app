import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseChatAction } from '../shared/chatActions';
import { calculateStreak } from '../shared/algorithms';
import {
  chooseByHealthPriority,
  diaryDateFor,
  dynamicCalorieGoals,
  healthExportTimestamp,
  isValidClockTime,
  resolveDynamicCalories,
  formatDistanceKm,
  formatHeightCm,
  formatWaterMl,
  formatWaterPairMl,
  formatWeightKg,
  heightCmFromInput,
  homeNutrientValues,
  mergeWeightsByHealthPriority,
  navigationBarLayout,
  parseClockTime,
  reminderPlan,
  soundGain,
  waterMlFromInput,
  weightKgFromInput,
} from '../shared/appSettingsLogic';
import { DEFAULT_PROFILE } from '../shared/seed';
import type { FoodLog, Goals } from '../shared/types';

const read = (path: string) => readFileSync(path, 'utf8');
const goals: Goals = { calories: 2000, protein: 120, carbs: 220, fat: 60, fiber: 30, waterMl: 2500 };

describe('settings wiring logic', () => {
  it('converts unit system display and input without changing stored metric values', () => {
    expect(formatWeightKg(68, 'metric')).toBe('68 kg');
    expect(formatWeightKg(68, 'imperial')).toBe('149.9 lb');
    expect(weightKgFromInput(149.914, 'imperial')).toBeCloseTo(68, 2);
    expect(formatHeightCm(178, 'metric')).toBe('178 cm');
    expect(formatHeightCm(178, 'imperial')).toBe('5 ft 10 in');
    expect(heightCmFromInput(70.0787, 'imperial')).toBeCloseTo(178, 2);
    expect(formatDistanceKm(5, 'imperial')).toBe('3.11 mi');
  });

  it('converts hydration unit display and input', () => {
    expect(formatWaterMl(250, 'ml')).toBe('250 ml');
    expect(formatWaterMl(250, 'floz')).toBe('8.5 fl oz');
    expect(waterMlFromInput(8.4535, 'floz')).toBeCloseTo(250, 1);
    expect(formatWaterPairMl(1250, 2500, 'floz')).toContain('fl oz');
  });

  it('uses day cutoff for diary boundaries', () => {
    const atOneAm = new Date(2026, 11, 17, 1, 0);
    expect(diaryDateFor(atOneAm, 0)).toBe('2026-12-17');
    expect(diaryDateFor(atOneAm, 4)).toBe('2026-12-16');
    expect(diaryDateFor(new Date(2026, 11, 17, 4, 0), 4)).toBe('2026-12-17');
  });

  it('builds reminder schedule from waking time and frequency', () => {
    expect(parseClockTime('6:30 AM')).toBe(390);
    expect(reminderPlan('8:00 AM', 3)).toHaveLength(3);
    expect(reminderPlan('6:00 AM', 6)[0]).toMatchObject({ hour: 6, minute: 30 });
    expect(reminderPlan('10:00 AM', 6)[0]).toMatchObject({ hour: 10, minute: 30 });
    expect(reminderPlan('8:00 AM', 1)).toHaveLength(1);
    expect(reminderPlan('8:00 AM', 6).map(item => item.key)).toContain('dinner');
    expect(isValidClockTime('8:00 AM')).toBe(true);
    expect(isValidClockTime('8:')).toBe(false);
    expect(isValidClockTime('8:60 AM')).toBe(false);
    expect(isValidClockTime('13:00 PM')).toBe(false);
  });

  it('applies health source priority on the correct platform', () => {
    expect(chooseByHealthPriority({ priority: ['Phone', 'Apple Health'], platform: 'ios', providerValue: 7, phoneValue: 8 })).toBe(8);
    expect(chooseByHealthPriority({ priority: ['Apple Health', 'Phone'], platform: 'ios', providerValue: 7, phoneValue: 8 })).toBe(7);
    expect(chooseByHealthPriority({ priority: ['Phone', 'Health Connect'], platform: 'android', providerValue: 7, phoneValue: 8 })).toBe(8);
    const current = [{ id: 'manual', date: '2026-12-17', weight: 68 }];
    const imported = [{ id: 'health', date: '2026-12-17', weight: 67.5, note: 'Imported from Apple Health (x)' }];
    expect(mergeWeightsByHealthPriority(current, imported, ['Phone', 'Apple Health'], 'ios')[0]?.weight).toBe(68);
    expect(mergeWeightsByHealthPriority(current, imported, ['Apple Health', 'Phone'], 'ios')[0]?.weight).toBe(67.5);
    expect(chooseByHealthPriority({ priority: ['Apple Health', 'Phone'], platform: 'ios', providerValue: null, phoneValue: 8 })).toBe(8);
    expect(chooseByHealthPriority({ priority: ['Phone', 'Apple Health'], platform: 'ios', providerValue: 7, phoneValue: null })).toBe(7);
    expect(chooseByHealthPriority({ priority: ['Health Connect', 'Phone'], platform: 'ios', providerValue: 7, phoneValue: 8 })).toBe(7);
    expect(chooseByHealthPriority({ priority: ['Apple Health', 'Phone'], platform: 'android', providerValue: 7, phoneValue: 8 })).toBe(7);
  });

  it('dynamic calories only adds real extra step energy above baseline', () => {
    const off = dynamicCalorieGoals({ enabled: false, profile: DEFAULT_PROFILE, baseGoals: goals, steps: 20000 });
    expect(off.goals.calories).toBe(2000);
    const noData = dynamicCalorieGoals({ enabled: true, profile: DEFAULT_PROFILE, baseGoals: goals, steps: null });
    expect(noData.extraCalories).toBe(0);
    const on = dynamicCalorieGoals({ enabled: true, profile: { ...DEFAULT_PROFILE, activity: 1.2, weight: 68 }, baseGoals: goals, steps: 14000 });
    expect(on.baselineSteps).toBe(4000);
    expect(on.extraSteps).toBe(10000);
    expect(on.extraCalories).toBe(476);
    expect(on.goals.calories).toBe(2476);
    expect(on.goals.protein).toBe(goals.protein);
    expect(on.goals.fat).toBe(goals.fat);
    expect(on.goals.fiber).toBe(goals.fiber);
    expect(on.goals.waterMl).toBe(goals.waterMl);
    expect(on.goals.carbs).toBe(goals.carbs + 119);
    expect(resolveDynamicCalories({ dynamicCalories: false }, { dynamicCalories: true })).toBe(false);
    expect(resolveDynamicCalories({}, { dynamicCalories: true })).toBe(true);
  });

  it('home nutrients selection returns chosen real totals and unknown stays unknown', () => {
    const entries = [{
      id: '1', date: '2026-12-17', meal: 'lunch', name: 'Dal', serving: '1 bowl',
      macros: { calories: 300, protein: 18, carbs: 40, fat: 8 }, sugar: 4, sodiumMg: 500,
    }] as FoodLog[];
    const values = homeNutrientValues(['Sugar', 'Iron'], entries, goals, [
      { label: 'Iron', value: 0, unit: 'mg', rda: 18, known: false },
    ]);
    expect(values.map(item => item.label)).toEqual(['Sugar', 'Iron']);
    expect(values[0]?.display).toBe('4 / 50 g');
    expect(values[1]?.display).toBe('Unknown / 18 mg');
  });

  it('sound and navigation settings change real output values', () => {
    expect(soundGain(false, 1)).toBe(0);
    expect(soundGain(true, 0)).toBe(0);
    expect(soundGain(true, 1)).toBeCloseTo(0.45);
    expect(navigationBarLayout('floating', 20)).toMatchObject({ classic: false, left: 16, borderRadius: 32 });
    expect(navigationBarLayout('classic', 20)).toMatchObject({ classic: true, left: 0, right: 0, bottom: 0, borderRadius: 0 });
  });

  it('day cutoff streak and health export keep the real pre cutoff moment', () => {
    const createdAt = new Date(2026, 11, 17, 1, 0).toISOString();
    const log = { date: '2026-12-16', createdAt };
    expect(calculateStreak([log], '2026-12-16', 0).current).toBe(0);
    expect(calculateStreak([log], '2026-12-16', 4).current).toBe(1);
    expect(healthExportTimestamp(log).getTime()).toBe(new Date(createdAt).getTime());
    const backfill = healthExportTimestamp({ date: '2026-12-10', createdAt });
    expect(backfill.getFullYear()).toBe(2026);
    expect(backfill.getMonth()).toBe(11);
    expect(backfill.getDate()).toBe(10);
    expect(backfill.getHours()).toBe(12);
  });

  it('wires every setting into a real consumer', () => {
    const store = read('src/store.tsx');
    const today = read('client/screens/TodayScreen.tsx');
    const settings = read('client/screens/SettingsScreen.tsx');
    const notifications = read('src/services/notifications.ts');
    const tabs = read('app/(tabs)/_layout.tsx');
    const hydration = read('client/HydrationCard.tsx');
    const profile = read('client/screens/ProfileScreen.tsx');
    const progress = read('client/screens/ProgressScreen.tsx');
    expect(store).toContain('diaryDateFor');
    expect(store).toContain('dynamicCalorieGoals');
    expect(store).toContain('mergeWeightsByHealthPriority');
    expect(store).toContain('setSoundSettings');
    expect(today).toContain('homeNutrientValues');
    expect(today).toContain('formatWaterPairMl');
    expect(store).toContain('rescheduleReminders');
    expect(notifications).toContain('reminderPlan');
    expect(tabs).toContain('navigationBarLayout');
    expect(hydration).toContain('formatWaterMl');
    expect(profile).toContain('formatWeightKg');
    expect(progress).toContain('weightKgFromInput');
    expect(store).toContain('readHealthStepsWindow(stepsWindow.start, stepsWindow.end, owner, { fresh: manual })');
    expect(store).toContain('goalsForDate');
    expect(read('client/screens/LogScreen.tsx')).toContain('n.goalsForDate(n.selectedDate)');
    expect(read('client/screens/WeeklyReportScreen.tsx')).toContain('n.goalsForDate(date).calories');
    expect(read('client/ReminderPrompt.tsx')).toContain('reminderPlan(n.appSettings.wakingTime');
    expect(read('client/ReminderPrompt.tsx')).not.toContain('REMINDER_SCHEDULE');
    expect(settings).toContain('isValidClockTime(wakingTime)');
    expect(settings).toContain('automaticReminders: reminder.enabled');
  });
});
