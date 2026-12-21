import { describe, expect, it } from 'vitest';
import { completedIntakeFromLogs } from '../shared/algorithms';
import { evaluateWeeklyCoach } from '../shared/adaptiveCoach';
import { calendarDayNumber, shiftDate } from '../shared/dates';
import { calculateGoals, calculateWeeklySummary } from '../shared/nutrition';
import { DEFAULT_GOALS } from '../shared/seed';
import type { FoodLog, Profile } from '../shared/types';

const log = (date: string, calories: number, protein = 0, carbs = 0, fat = 0): FoodLog => ({
  id: `${date}-${calories}-${protein}`, date, meal: 'lunch', name: 'Food', serving: '1 plate',
  source: 'manual', createdAt: '', macros: { calories, protein, carbs, fat },
});

describe('audit round 10 diary grouping', () => {
  it('keeps calendar day numbers and invalid date errors exact', () => {
    for (const date of ['0100-01-01', '1900-02-28', '2000-02-29', '2024-02-29', '2026-12-20', '9999-12-31']) {
      const [year, month, day] = date.split('-').map(Number);
      expect(calendarDayNumber(date)).toBe(Date.UTC(year!, month! - 1, day!) / 86400000);
    }
    expect(calendarDayNumber('2026-12-20') - calendarDayNumber('2026-12-13')).toBe(7);
    for (const date of ['0099-01-01', '1900-02-29', '2026-02-30', '2026-13-01', '2026-00-10', '2026-01-00']) {
      expect(() => calendarDayNumber(date)).toThrowError(new RangeError('Invalid calendar date.'));
    }
    for (const date of ['', '2026-1-01', '2026/01/01', 'abcd-ef-gh', '2026-12-01x']) {
      expect(() => calendarDayNumber(date)).toThrowError(
        new RangeError('Expected a date in YYYY-MM-DD format.'),
      );
    }
  });

  it('keeps weekly summary exact with interleaved and outside logs', () => {
    const logs = [
      log('2026-12-14', 100.5, 10.25, 20.5, 5.75),
      log('2020-01-01', 9999, 99, 99, 99),
      log('2026-12-20', 2000, 100, 200, 60),
      log('2026-12-14', 200.25, 5.5, 10.25, 2.5),
      log('2026-12-21', 8888, 88, 88, 88),
      log('2026-12-16', 0, 0, 0, 0),
    ];
    const result = calculateWeeklySummary(logs, DEFAULT_GOALS, '2026-12-20');
    expect(result.days.map(day => day.date)).toEqual([
      '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17',
      '2026-12-18', '2026-12-19', '2026-12-20',
    ]);
    expect(result.days[0]).toEqual({
      date: '2026-12-14',
      macros: { calories: 300.75, protein: 15.75, carbs: 30.75, fat: 8.25 },
      logged: true,
      adherence: 14,
    });
    expect(result.days[1]).toEqual({
      date: '2026-12-15',
      macros: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      logged: false,
      adherence: null,
    });
    expect(result.days[2]?.logged).toBe(true);
    expect(result.days[2]?.adherence).toBe(0);
    expect(result.loggedDays).toBe(3);
    expect(result.average).toEqual({ calories: 767, protein: 39, carbs: 77, fat: 23 });
    expect(calculateWeeklySummary([], DEFAULT_GOALS, '2026-12-20').loggedDays).toBe(0);
  });

  it('keeps completed intake exact, sorted and in log addition order', () => {
    const logs = [
      log('2026-12-18', 1e16),
      log('2026-12-19', 500.5),
      log('2026-12-18', 1),
      log('2026-12-20', 9999),
      log('2026-12-18', -1e16),
      log('2026-12-19', 250.25),
    ];
    expect(completedIntakeFromLogs(
      logs,
      ['2026-12-20', '2026-12-19', '2026-12-17', '2026-12-18', '2026-12-19'],
      '2026-12-20',
    )).toEqual([
      { date: '2026-12-17', complete: true, calories: 0 },
      { date: '2026-12-18', complete: true, calories: 0 },
      { date: '2026-12-19', complete: true, calories: 750.75 },
    ]);
    expect(() => completedIntakeFromLogs(logs, ['2026-02-30'], '2026-12-20')).toThrow(RangeError);
    expect(() => completedIntakeFromLogs(logs, ['2027-02-30'], '2026-12-20')).toThrow(RangeError);
    expect(completedIntakeFromLogs([], [], '2026-12-20')).toEqual([]);
  });

  it('keeps weekly coach exact with split days and irrelevant history', () => {
    const profile: Profile = {
      displayName: 'QA', age: 30, height: 180, weight: 80, targetWeight: 75,
      sex: 'male', activity: 1.45, goal: 'lose', weeklyRateKg: 0.5,
    };
    const goals = { ...calculateGoals(profile), calories: 2700 };
    const completedDays = Array.from({ length: 7 }, (_, i) => shiftDate('2026-12-13', i - 7));
    const weights = Array.from({ length: 15 }, (_, i) => ({
      date: shiftDate('2026-12-13', i - 14), weight: 80,
    }));
    const clean = evaluateWeeklyCoach({
      profile, goals, completedDays, weights, asOfDate: '2026-12-13',
      logs: completedDays.map(date => ({ date, macros: { ...goals } })),
    });
    const splitLogs = [
      { date: '2020-01-01', macros: { ...goals, calories: -500 } },
      ...completedDays.flatMap(date => [
        { date, macros: { ...goals, calories: 1000.5 } },
        { date: '2026-12-13', macros: { ...goals, calories: 9999 } },
        { date, macros: { ...goals, calories: 1699.5 } },
      ]),
    ];
    expect(evaluateWeeklyCoach({
      profile, goals, completedDays, weights, asOfDate: '2026-12-13', logs: splitLogs,
    })).toEqual(clean);
    expect(clean.adjustment).toBe(-150);
    const negative = splitLogs.map((entry, index) => index === 1
      ? { ...entry, macros: { ...entry.macros, calories: -1 } }
      : entry);
    const rejected = evaluateWeeklyCoach({
      profile, goals, completedDays, weights, asOfDate: '2026-12-13', logs: negative,
    });
    expect(rejected.ready).toBe(false);
    expect(rejected.averageIntake).toBeNull();
    const missing = evaluateWeeklyCoach({
      profile, goals, completedDays, weights, asOfDate: '2026-12-13',
      logs: splitLogs.filter(entry => entry.date !== completedDays[0]),
    });
    expect(missing.ready).toBe(false);
    expect(missing.averageIntake).toBeNull();
  });
});
