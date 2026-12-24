import { describe, expect, it } from 'vitest';
import { calculateAdaptiveTdee, calculateStreak, completedIntakeFromLogs, smoothWeightTrend } from '../shared/algorithms';
import { evaluateWeeklyCoach, sundayWeekStart } from '../shared/adaptiveCoach';
import { buildChatContext } from '../shared/chatContext';
import { chatDayLabel, chatTimeLabel, localDate, parseLocalDate, shiftDate, weekDates } from '../shared/dates';
import {
  calculateGoals, calculateMacrosForCalories, calculateMinBurnToday, calculateTargetsForTdee,
  calculateTdee, calculateTdeeBreakdown, calculateWeeklySummary, sumMacros,
} from '../shared/nutrition';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import { deriveWalkingSessions, sumNullable } from '../shared/stepsDetail';
import type { FoodLog, Profile } from '../shared/types';

const profile: Profile = {
  displayName: 'QA', age: 30, height: 180, weight: 80, targetWeight: 75,
  sex: 'male', activity: 1.45, goal: 'lose', weeklyRateKg: 0.5,
};

const log = (date: string, calories: number): FoodLog => ({
  id: `${date}-${calories}`, date, meal: 'lunch', name: 'Food', serving: '1 plate',
  source: 'manual', createdAt: '', macros: { calories, protein: 10, carbs: 20, fat: 5 },
});

describe('audit round 11 dates', () => {
  it('keeps parse errors and calendar boundaries exact', () => {
    expect(parseLocalDate('2024-02-29').getDate()).toBe(29);
    for (const value of ['', '2026-1-01', '2026/01/01', 'abcd-ef-gh', '2026-12-01x', '2026-12-0a']) {
      expect(() => parseLocalDate(value)).toThrowError(new RangeError('Expected a date in YYYY-MM-DD format.'));
    }
    for (const value of ['2026-02-30', '2026-13-01', '2026-00-10', '0099-01-01']) {
      expect(() => parseLocalDate(value)).toThrowError(new RangeError('Invalid calendar date.'));
    }
    expect(localDate(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(localDate(new Date(Number.NaN))).toBe('NaN-NaN-NaN');
    expect(weekDates('2024-03-02')).toEqual([
      '2024-02-25', '2024-02-26', '2024-02-27', '2024-02-28', '2024-02-29', '2024-03-01', '2024-03-02',
    ]);
    expect(shiftDate('2026-12-20', -13)).toBe('2026-12-07');
  });

  it('keeps cached day and time labels exact across today changes', () => {
    const at = new Date(2033, 5, 10, 9, 5).getTime();
    expect(chatDayLabel(at, 'plain', new Date(2033, 5, 10, 12))).toBe('Today');
    expect(chatDayLabel(at, 'plain', new Date(2033, 5, 11, 12))).toBe('Yesterday');
    expect(chatTimeLabel(at, new Date(2033, 5, 11, 12))).toBe('Yesterday');
    expect(chatTimeLabel(at, new Date(2033, 5, 10, 12))).toBe(
      new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase().replace(/\s+/g, ' '),
    );
  });
});

describe('audit round 11 nutrition', () => {
  it('keeps goals tdee and min burn exact across profile variants', () => {
    const variants: Profile[] = [
      profile,
      { ...profile, sex: 'female', goal: 'maintain', weeklyRateKg: undefined },
      { ...profile, sex: 'transgender', calculationBasis: 'average', bodyFatPct: 20 },
      { ...profile, sex: 'attackHelicopter', goal: 'gain', weeklyRateKg: 0.25, proteinGoalG: 500 },
      { ...profile, weight: 140, height: 170, fiberGoalG: 33, waterGoalMl: 4100 },
      { ...profile, activity: 1.55 as Profile['activity'] },
    ];
    for (const variant of variants) {
      expect(calculateTdee(variant)).toBe(calculateTdeeBreakdown(variant).maintenance);
      expect(calculateGoals(variant)).toEqual(calculateTargetsForTdee(variant, calculateTdee(variant)));
    }
    expect(calculateGoals(profile)).toEqual({
      calories: 2031, protein: 130, carbs: 252, fat: 56, fiber: 30, waterMl: 3700,
    });
    expect(calculateMinBurnToday(profile, {
      steps: 8000, eaten: { calories: 1000, protein: 80, carbs: 100, fat: 30 },
    })).toEqual({ baseBmr: 1780, neatBuffer: 89, steps: 448, activity: 448, tef: 117, total: 2434 });
    expect(calculateMinBurnToday({ ...profile, bodyFatPct: 20 }, { steps: 0 }).baseBmr).toBe(1752);
  });

  it('keeps invalid profile and calorie errors exact', () => {
    const invalid = { ...profile, age: 17 };
    expect(() => calculateGoals(invalid)).toThrowError(
      new RangeError('Enter a valid adult age (18 to 100), height (100 to 250 cm), and weight (30 to 400 kg).'),
    );
    expect(() => calculateMacrosForCalories(invalid, -1)).toThrowError(
      new RangeError('Enter a valid adult age (18 to 100), height (100 to 250 cm), and weight (30 to 400 kg).'),
    );
    expect(() => calculateMacrosForCalories(profile, 10001)).toThrowError(
      new RangeError('Calories must be positive and no greater than 10,000.'),
    );
    expect(() => calculateTargetsForTdee(profile, 0)).toThrowError(
      new RangeError('Maintenance calories must be positive.'),
    );
  });

  it('keeps macro addition order and weekly range filtering exact', () => {
    expect(sumMacros([
      { macros: { calories: 1e16, protein: 1, carbs: 0, fat: 0 } },
      { macros: { calories: 1, protein: 2, carbs: 0, fat: 0 } },
      { macros: { calories: -1e16, protein: 3, carbs: 0, fat: 0 } },
    ])).toEqual({ calories: 0, protein: 6, carbs: 0, fat: 0 });
    const summary = calculateWeeklySummary([
      log('2010-01-01', 9999),
      log('2026-12-15x', 9999),
      log('2026-12-20', 2200),
      log('2027-01-01', 9999),
    ], DEFAULT_GOALS, '2026-12-20');
    expect(summary.loggedDays).toBe(1);
    expect(summary.average.calories).toBe(2200);
    expect(summary.adherence).toBe(100);
  });
});

describe('audit round 11 algorithms', () => {
  it('keeps weight trend exact for sorted shuffled and duplicate days', () => {
    const sorted = [
      { date: '2026-12-01', weight: 80 },
      { date: '2026-12-02', weight: 79.5 },
      { date: '2026-12-05', weight: 79 },
      { date: '2026-12-06', weight: 78.8 },
    ];
    expect(smoothWeightTrend(sorted)).toEqual(smoothWeightTrend([...sorted].reverse()));
    expect(smoothWeightTrend([
      { date: '2026-12-04', weight: 74 },
      { date: '2026-12-01', weight: 68 },
      { date: '2026-12-01', weight: 72 },
    ])).toEqual([
      { date: '2026-12-01', weight: 70, trend: 70 },
      { date: '2026-12-04', weight: 74, trend: 72 },
    ]);
    expect(() => smoothWeightTrend([
      { date: '2026-12-02', weight: 80 },
      { date: '2026-12-02', weight: -1 },
    ])).toThrow(RangeError);
    expect(() => smoothWeightTrend([
      { date: '2026-12-02', weight: 80 },
      { date: '2026-12-01', weight: 80 },
      { date: '2026-02-30', weight: 80 },
    ])).toThrow(RangeError);
  });

  it('keeps streak exact with duplicates backfill and cutoff', () => {
    const noon = (date: string) => new Date(`${date}T12:00:00`).toISOString();
    const logs = [
      { date: '2026-12-18', createdAt: noon('2026-12-18') },
      { date: '2026-12-18', createdAt: noon('2026-12-18') },
      { date: '2026-12-19', createdAt: noon('2026-12-20') },
      { date: '2026-12-19', createdAt: noon('2026-12-19') },
      { date: '2026-12-20', createdAt: noon('2026-12-20') },
      { date: '2026-12-21', createdAt: noon('2026-12-21') },
      { date: 'bad-date', createdAt: noon('2026-12-20') },
    ];
    expect(calculateStreak(logs, '2026-12-20', 0).current).toBe(3);
    const early = [
      { date: '2026-12-19', createdAt: new Date(2026, 11, 20, 2).toISOString() },
    ];
    expect(calculateStreak(early, '2026-12-20', 4).current).toBe(1);
    expect(calculateStreak(early, '2026-12-20', 0).current).toBe(0);
  });

  it('keeps completed intake and adaptive tdee exact with long history', () => {
    expect(completedIntakeFromLogs([log('2026-12-19', 500)], [], '2026-12-20')).toEqual([]);
    expect(completedIntakeFromLogs([
      log('2010-01-01', 9999),
      log('2026-12-19', 500.5),
      log('2026-12-18', 250),
      log('2026-12-19', 249.5),
    ], ['2026-12-19', '2026-12-18'], '2026-12-20')).toEqual([
      { date: '2026-12-18', complete: true, calories: 250 },
      { date: '2026-12-19', complete: true, calories: 750 },
    ]);
    const weights = Array.from({ length: 365 }, (_, index) => ({
      date: shiftDate('2026-12-20', index - 364), weight: 80,
    }));
    const intake = Array.from({ length: 28 }, (_, index) => ({
      date: shiftDate('2026-12-20', index - 28), calories: 2581, complete: true,
    }));
    const result = calculateAdaptiveTdee({ profile, weights, intake, asOfDate: '2026-12-20' });
    expect(result.status).toBe('ready');
    expect(result.tdee).toBe(2581);
    expect(result.suggestedGoals).toEqual(calculateGoals(profile));
    expect(result.completeDays).toBe(28);
  });

  it('keeps weekly coach and sunday start exact', () => {
    expect(sundayWeekStart('2026-12-20')).toBe('2026-12-20');
    expect(sundayWeekStart('2026-12-23')).toBe('2026-12-20');
    expect(sundayWeekStart('2027-01-01')).toBe('2026-12-27');
    const goals = { ...calculateGoals(profile), calories: 2700 };
    const completedDays = Array.from({ length: 7 }, (_, index) => shiftDate('2026-12-13', index - 7));
    const weights = Array.from({ length: 15 }, (_, index) => ({
      date: shiftDate('2026-12-13', index - 14), weight: 80,
    }));
    const result = evaluateWeeklyCoach({
      profile, goals, completedDays, weights, asOfDate: '2026-12-13',
      logs: [
        { date: '2010-01-01', macros: { ...goals, calories: -500 } },
        ...completedDays.map(date => ({ date, macros: { ...goals, calories: 2700 } })),
      ],
    });
    expect(result.adjustment).toBe(-150);
    expect(result.averageIntake).toBe(2700);
  });
});

describe('audit round 11 chat context and steps', () => {
  it('keeps context exact with shuffled weights body ties and messy text', () => {
    const context = buildChatContext({
      today: '2026-12-20',
      now: new Date(2026, 11, 20, 12, 30),
      profile: { ...DEFAULT_PROFILE, displayName: '  Aviral   Shukla  ', weight: 70 },
      goals: { ...DEFAULT_GOALS, calories: 2000, protein: 120, fiber: 30, waterMl: 3000 },
      logs: [
        log('2010-01-01', 9999),
        { ...log('2026-12-20', 300), name: 'Dal   tadka', serving: '1  bowl' },
        log('2026-12-19', 500),
      ],
      waterLogs: [
        { id: 'old', date: '2010-01-01', amountMl: 999, createdAt: '' },
        { id: 'today', date: '2026-12-20', amountMl: 500, createdAt: '' },
      ],
      weights: [
        { id: 'w3', date: '2026-12-20', weight: 69 },
        { id: 'w1', date: '2026-11-20', weight: 71 },
        { id: 'w2', date: '2026-12-19', weight: 69.5 },
      ],
      sleepLogs: [
        { id: 'old', date: '2010-01-01', hours: 9 },
        { id: 'recent', date: '2026-12-19', hours: 7 },
      ],
      streak: { current: 3, longest: 8, freezes: 1, freezesUsed: 0, nextFreezeIn: 4, protectedDates: [] },
      steps: 7000,
      sleepHours: 7,
      fiberG: 12,
      routines: [
        { id: 'r1', name: 'Walk', time: '07:00', doneDates: ['2026-12-19', '2026-12-20'], createdDate: '2026-01-01' },
        { id: 'r2', name: 'Read', doneDates: ['2026-12-20', '2026-12-19'], createdDate: '2026-01-01' },
      ],
      bodyLogs: [
        { id: 'b2', date: '2026-12-19', bodyFatPct: 19, waistCm: 84 },
        { id: 'b1', date: '2026-12-19', bodyFatPct: 20, waistCm: 85 },
        { id: 'b3', date: '2026-12-10', bodyFatPct: 21, waistCm: 86 },
      ],
      memories: ['  likes   dal\n\nat night  '],
    });
    expect(context).toContain('Profile: name Aviral Shukla');
    expect(context).toContain('Dal tadka (1 bowl, 300 kcal');
    expect(context).toContain('2026-12-19: 500 kcal');
    expect(context).toContain('sleep 7h, weight 69.5 kg');
    expect(context).toContain('Walk at 07:00: done today');
    expect(context).toContain('Read: done today');
    expect(context).toContain('Latest body values: body fat 20 percent on 2026-12-19, waist 85 cm on 2026-12-19.');
    expect(context).toContain('likes dal at night');
    expect(context).toContain('down 2 kg from 71 kg on 2026-11-20 to 69 kg on 2026-12-20');
  });

  it('keeps derived walks exact for sorted and shuffled records', () => {
    const base = new Date(2026, 11, 15, 7).getTime();
    const records = Array.from({ length: 20 }, (_, index) => ({
      start: base + index * 60000,
      end: base + index * 60000 + 60000,
      count: 100,
      source: 'Phone',
      origin: 'phone',
    }));
    const sorted = deriveWalkingSessions(records);
    expect(sorted).toHaveLength(1);
    expect(sorted[0]?.steps).toBe(2000);
    expect(deriveWalkingSessions([...records].reverse())).toEqual(sorted);
    expect(sumNullable([1.5, null, 2.5, Number.NaN, Number.POSITIVE_INFINITY])).toBe(4);
    expect(sumNullable([null, Number.NaN])).toBeNull();
  });
});
