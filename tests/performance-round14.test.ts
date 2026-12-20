import { describe, expect, it } from 'vitest';
import { evaluateWeeklyCoach, sundayWeekStart } from '../shared/adaptiveCoach';
import {
  calculateAdaptiveTdee,
  calculateStreak,
  completedIntakeFromLogs,
  smoothWeightTrend,
} from '../shared/algorithms';
import { buildChatContext } from '../shared/chatContext';
import { localDate, parseLocalDate, shiftDate } from '../shared/dates';
import { calculateGoals } from '../shared/nutrition';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import {
  bucketSkeleton,
  deriveWalkingSessions,
  intervalValueForWindow,
  mergeBucketValues,
  stepsRangeWindow,
  type StepRecordInput,
} from '../shared/stepsDetail';
import type { Profile } from '../shared/types';

const profile: Profile = {
  displayName: 'QA', age: 30, height: 180, weight: 80, targetWeight: 75,
  sex: 'male', activity: 1.45, goal: 'lose', weeklyRateKg: 0.5,
};

describe('audit round 14 dates', () => {
  it('keeps shifted dates exact across boundaries and odd day counts', () => {
    const reference = (value: string, days: number) => {
      const date = parseLocalDate(value);
      date.setDate(date.getDate() + days);
      return localDate(date);
    };
    const starts = ['2026-12-20', '2024-02-28', '2024-03-01', '2026-01-01', '0100-01-01', '9999-12-31', '2000-02-29', '1900-03-01'];
    for (const start of starts) {
      for (const days of [-400, -31, -1, 0, 1, 28, 365, 4000]) {
        expect(shiftDate(start, days)).toBe(reference(start, days));
      }
    }
    expect(shiftDate('2026-12-20', 1.9)).toBe(reference('2026-12-20', 1.9));
    expect(shiftDate('2026-12-20', Number.NaN)).toBe(reference('2026-12-20', Number.NaN));
    expect(shiftDate('2026-12-20', 4000000)).toBe(reference('2026-12-20', 4000000));
    expect(() => shiftDate('2026-02-30', 1)).toThrowError('Invalid calendar date.');
    expect(() => shiftDate('bad', 1)).toThrowError('Expected a date in YYYY-MM-DD format.');
    expect(() => shiftDate('0099-01-01', 1)).toThrowError('Invalid calendar date.');
  });

  it('keeps Sunday week starts exact for a full year of days', () => {
    for (let index = 0; index < 370; index += 1) {
      const date = shiftDate('2026-01-01', index);
      const parsed = parseLocalDate(date);
      parsed.setDate(parsed.getDate() - parsed.getDay());
      expect(sundayWeekStart(date)).toBe(localDate(parsed));
      expect(parseLocalDate(sundayWeekStart(date)).getDay()).toBe(0);
    }
    expect(() => sundayWeekStart('2026-02-30')).toThrowError('Invalid calendar date.');
  });
});

describe('audit round 14 algorithms', () => {
  it('keeps weight trend exact for repeated and changing gaps', () => {
    const weights = Array.from({ length: 60 }, (_, index) => ({
      date: shiftDate('2026-01-01', index + Math.floor(index / 10)),
      weight: 80 - index * 0.03,
    }));
    const trend = smoothWeightTrend(weights);
    expect(trend).toHaveLength(60);
    expect(trend[59]?.trend).toBeCloseTo(78.32, 1);
    expect(smoothWeightTrend([...weights].reverse())).toEqual(trend);
    const withDuplicates = [...weights.slice(0, 5), weights[4]!, ...weights.slice(5)];
    expect(smoothWeightTrend(withDuplicates)).toEqual(trend);
  });

  it('keeps adaptive intake exact for long ascending shuffled and duplicate history', () => {
    const asOfDate = '2026-12-13';
    const weights = Array.from({ length: 29 }, (_, index) => ({
      date: shiftDate(asOfDate, index - 28), weight: 80,
    }));
    const history = Array.from({ length: 365 }, (_, index) => ({
      date: shiftDate(asOfDate, index - 365), calories: 2500, complete: true,
    }));
    const ready = calculateAdaptiveTdee({ profile, weights, intake: history, asOfDate });
    expect(ready.status).toBe('ready');
    expect(ready.averageIntake).toBe(2500);
    expect(calculateAdaptiveTdee({ profile, weights, intake: [...history].reverse(), asOfDate }))
      .toEqual(ready);
    const duplicate = [...history, { date: history[10]!.date, calories: 2500, complete: true }];
    expect(() => calculateAdaptiveTdee({ profile, weights, intake: duplicate, asOfDate }))
      .toThrowError('Provide one intake total per calendar day.');
    const duplicateBeforeInvalid = [
      ...history,
      { date: history[10]!.date, calories: 2500, complete: true },
      { date: '2027-01-01', calories: -1, complete: true },
    ];
    expect(() => calculateAdaptiveTdee({ profile, weights, intake: duplicateBeforeInvalid, asOfDate }))
      .toThrowError('Provide one intake total per calendar day.');
    const invalidOld = history.map((entry, index) => (index === 3 ? { ...entry, date: '2025-02-30' } : entry));
    expect(() => calculateAdaptiveTdee({ profile, weights, intake: invalidOld, asOfDate }))
      .toThrowError('Invalid calendar date.');
  });

  it('keeps completed intake exact for ascending interleaved and sparse logs', () => {
    const confirmed = Array.from({ length: 90 }, (_, index) => shiftDate('2026-12-20', index - 90));
    const ascending = confirmed.flatMap((date, index) => [
      { date, macros: { calories: 100 + index } },
      { date, macros: { calories: 50 } },
    ]);
    const result = completedIntakeFromLogs(ascending, confirmed, '2026-12-20');
    expect(result).toHaveLength(90);
    expect(result[0]).toEqual({ date: confirmed[0], complete: true, calories: 150 });
    expect(result[89]?.calories).toBe(239);
    const interleaved = [
      ...confirmed.map((date, index) => ({ date, macros: { calories: 100 + index } })),
      ...confirmed.map(date => ({ date, macros: { calories: 50 } })),
    ];
    expect(completedIntakeFromLogs(interleaved, confirmed, '2026-12-20')).toEqual(result);
    expect(completedIntakeFromLogs([], confirmed, '2026-12-20')[0]?.calories).toBe(0);
    expect(completedIntakeFromLogs(
      [{ date: '', macros: { calories: 5 } }, { date: confirmed[0]!, macros: { calories: 7 } }],
      confirmed, '2026-12-20',
    )[0]?.calories).toBe(7);
  });

  it('keeps streak exact near local midnight with a day cutoff', () => {
    const logs = Array.from({ length: 12 }, (_, index) => {
      const date = shiftDate('2026-12-01', index);
      return { date, createdAt: new Date(`${date}T02:30:00`).toISOString() };
    });
    expect(calculateStreak(logs, '2026-12-12', 0).current).toBe(12);
    expect(calculateStreak(logs, '2026-12-12', 4).current).toBe(0);
    const backfilled = logs.map(log => ({
      date: log.date,
      createdAt: new Date(`${shiftDate(log.date, 3)}T12:00:00`).toISOString(),
    }));
    expect(calculateStreak(backfilled, '2026-12-12', 0).current).toBe(0);
    expect(calculateStreak([
      { date: '2026-12-12', createdAt: new Date('2026-12-12T12:00:00').toISOString() },
      { date: '2026-12-12', createdAt: '2026-12-12T1a:00:00.000Z' },
    ], '2026-12-12', 0).current).toBe(1);
  });
});

describe('audit round 14 coach and context', () => {
  it('keeps weekly coach exact with long routine and log history', () => {
    const goals = { ...calculateGoals(profile), calories: 2700 };
    const completedDays = Array.from({ length: 7 }, (_, index) => shiftDate('2026-12-13', index - 7));
    const weights = Array.from({ length: 15 }, (_, index) => ({
      date: shiftDate('2026-12-13', index - 14), weight: 80 - index * 0.02,
    }));
    const logs = completedDays.map(date => ({
      date, macros: { calories: 2700, protein: 0, carbs: 0, fat: 0 },
    }));
    const input = { profile, goals, weights, logs, completedDays, asOfDate: '2026-12-13' };
    expect(evaluateWeeklyCoach(input)).toEqual(evaluateWeeklyCoach(input));
    expect(evaluateWeeklyCoach(input).weekStart).toBe('2026-12-13');
  });

  it('keeps context totals and routine state exact with long histories', () => {
    const doneDates = Array.from({ length: 400 }, (_, index) => shiftDate('2026-12-19', index - 399));
    const log = (date: string, meal: 'breakfast' | 'lunch', calories: number) => ({
      id: `${date}-${meal}-${calories}`, name: 'Dal roti', serving: '1 plate', meal, date,
      createdAt: '', macros: { calories, protein: 20, carbs: 40, fat: 10 }, fiber: 5, waterMl: 100,
    });
    const input = {
      today: '2026-12-20',
      now: new Date(2026, 11, 20, 12, 30),
      profile: { ...DEFAULT_PROFILE, displayName: 'QA' },
      goals: { ...DEFAULT_GOALS, fiber: 30, waterMl: 3000 },
      logs: [
        log('2026-12-19', 'lunch', 600),
        log('2026-12-20', 'breakfast', 400),
        log('2026-12-19', 'breakfast', 300),
        log('2026-12-20', 'lunch', 700),
        log('2026-12-20', 'breakfast', 100),
      ] as never,
      waterLogs: [],
      weights: [],
      sleepLogs: [
        { id: 's1', date: '2026-12-19', hours: 7 },
        { id: 's2', date: '2026-12-19', hours: 9 },
        { id: 's3', date: '2026-12-18', hours: 8 },
      ] as never,
      streak: { current: 2, longest: 5, freezes: 0, freezesUsed: 0, nextFreezeIn: 3, protectedDates: [] },
      steps: 9000, sleepHours: 7, fiberG: 15,
      routines: [
        { id: 'r1', name: 'Walk', time: '07:00', doneDates, createdDate: '2025-01-01' },
        { id: 'r2', name: 'Read', doneDates: [...doneDates, '2026-12-20'], createdDate: '2025-01-01' },
      ] as never,
    };
    const context = buildChatContext(input);
    expect(context).toContain('Today food: 1200 kcal eaten');
    expect(context).toContain('breakfast: 500 kcal');
    expect(context).toContain('lunch: 700 kcal');
    expect(context).toContain('2026-12-19: 900 kcal');
    expect(context).toContain('sleep 7h');
    expect(context).toContain('Walk at 07:00: not done today');
    expect(context).toContain('Read: done today');
    expect(buildChatContext(input)).toBe(context);
  });
});

describe('audit round 14 steps', () => {
  it('keeps bucket merging exact for ascending descending and gap values', () => {
    const skeleton = bucketSkeleton(stepsRangeWindow('month', new Date(2026, 11, 20, 12)));
    expect(skeleton).toHaveLength(30);
    const values = skeleton.flatMap((bucket, index) => [
      { start: bucket.start.getTime() + 3600000, end: bucket.start.getTime() + 7200000, value: index + 1 },
      { start: bucket.start.getTime() + 7200000, end: bucket.start.getTime() + 10800000, value: 10 },
    ]);
    const merged = mergeBucketValues(skeleton, values);
    expect(merged[0]).toBe(11);
    expect(merged[29]).toBe(40);
    expect(mergeBucketValues(skeleton, [...values].reverse())).toEqual(merged);
    const gapSkeleton = [
      { start: new Date(2026, 11, 20, 0), end: new Date(2026, 11, 20, 1) },
      { start: new Date(2026, 11, 20, 2), end: new Date(2026, 11, 20, 3) },
    ];
    const gapValues = [
      { start: new Date(2026, 11, 20, 1, 30).getTime(), end: new Date(2026, 11, 20, 2, 30).getTime(), value: 5 },
      { start: new Date(2026, 11, 20, 0, 30).getTime(), end: new Date(2026, 11, 20, 0, 45).getTime(), value: 7 },
    ];
    expect(mergeBucketValues(gapSkeleton, gapValues)).toEqual([7, 5]);
    expect(mergeBucketValues(gapSkeleton, [...gapValues].reverse())).toEqual([7, 5]);
  });

  it('keeps derived walks exact with sorted and unsorted exclude windows', () => {
    const start = new Date(2026, 11, 20, 8).getTime();
    const records: StepRecordInput[] = Array.from({ length: 120 }, (_, index) => ({
      start: start + index * 60000, end: start + index * 60000 + 60000,
      count: 100, source: 'phone', origin: 'phone',
    }));
    const distance = records.map(record => ({
      start: record.start, end: record.end, value: 80, source: 'phone', origin: 'phone',
    }));
    const sessions = deriveWalkingSessions(records, { distanceRecords: distance });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.steps).toBe(12000);
    expect(intervalValueForWindow([...distance].reverse(), start, start + 3600000, 'phone')).toBe(4800);
    const windows = [
      { start: start - 7200000, end: start - 3600000 },
      { start: start + 7200000, end: start + 10800000 },
    ];
    expect(deriveWalkingSessions(records, { excludeWindows: windows })).toHaveLength(1);
    expect(deriveWalkingSessions(records, { excludeWindows: [...windows].reverse() })).toHaveLength(1);
    expect(deriveWalkingSessions(records, {
      excludeWindows: [{ start, end: start + 7200000 }],
    })).toHaveLength(0);
  });
});
