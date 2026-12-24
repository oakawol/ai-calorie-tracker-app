import { describe, expect, it } from 'vitest';
import { evaluateWeeklyCoach } from '../shared/adaptiveCoach';
import { calculateStreak, completedIntakeFromLogs } from '../shared/algorithms';
import { buildChatContext } from '../shared/chatContext';
import { chatClockLabel, chatDayLabel, chatTimeLabel, formatDate, shiftDate, weekDates } from '../shared/dates';
import { calculateGoals, calculateWeeklySummary } from '../shared/nutrition';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import {
  bucketSkeleton,
  deriveWalkingSessions,
  fillZeroStepBuckets,
  intervalValueForWindow,
  stepsRangeWindow,
  type StepRecordInput,
} from '../shared/stepsDetail';
import type { Profile } from '../shared/types';

const profile: Profile = {
  displayName: 'QA', age: 30, height: 180, weight: 80, targetWeight: 75,
  sex: 'male', activity: 1.45, goal: 'lose', weeklyRateKg: 0.5,
};

describe('audit round 13 dates', () => {
  it('keeps clock day and time labels exact for many distinct minutes and days', () => {
    const now = new Date(2026, 11, 20, 12, 30);
    for (let index = 0; index < 600; index += 1) {
      const at = now.getTime() - index * 37 * 60000 - index * 86400000;
      const date = new Date(at);
      expect(chatClockLabel(at)).toBe(date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase().replace(/\s+/g, ' '));
      const dayLabel = chatDayLabel(at, 'plain', now);
      if (dayLabel !== 'Today' && dayLabel !== 'Yesterday') {
        expect(dayLabel).toBe(date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }));
        expect(chatDayLabel(at, 'weekday', now))
          .toBe(date.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }));
      }
      const timeLabel = chatTimeLabel(at, now);
      if (timeLabel !== 'Yesterday' && !timeLabel.includes(':')) {
        expect(timeLabel).toBe(date.toLocaleDateString([], { day: 'numeric', month: 'short' }));
      }
    }
    expect(chatDayLabel(now.getTime(), 'plain', now)).toBe('Today');
    expect(chatDayLabel(now.getTime() - 86400000, 'plain', now)).toBe('Yesterday');
    expect(chatTimeLabel(now.getTime() - 86400000, now)).toBe('Yesterday');
    expect(chatClockLabel(Number.NaN)).toBe('Invalid Date');
    expect(chatClockLabel(1e20)).toBe('Invalid Date');
    expect(chatDayLabel(1e20, 'plain', new Date(Number.NaN))).toBe('Today');
    expect(() => chatDayLabel(now.getTime(), 'plain', new Date(Number.NaN)))
      .toThrowError('Expected a date in YYYY-MM-DD format.');
  });

  it('keeps week dates exact across month year leap and early year boundaries', () => {
    expect(weekDates('2026-12-20')).toEqual([
      '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20',
    ]);
    expect(weekDates('2024-03-01')).toEqual([
      '2024-02-24', '2024-02-25', '2024-02-26', '2024-02-27', '2024-02-28', '2024-02-29', '2024-03-01',
    ]);
    expect(weekDates('2026-01-01')[0]).toBe('2025-12-26');
    expect(weekDates('0100-01-03')[0]).toBe('99-12-28');
    expect(formatDate('2026-12-20')).toBe('Dec 20');
    expect(() => weekDates('2026-02-30')).toThrowError('Invalid calendar date.');
    expect(() => weekDates('bad')).toThrowError('Expected a date in YYYY-MM-DD format.');
    expect(() => weekDates('0099-01-01')).toThrowError('Invalid calendar date.');
  });
});

describe('audit round 13 streak and intake', () => {
  const noon = (date: string) => ({ date, createdAt: new Date(`${date}T12:00:00`).toISOString() });

  it('keeps streak exact for grouped reversed backfilled and odd timestamps', () => {
    const logs = [
      noon('2026-12-01'), noon('2026-12-01'), noon('2026-12-02'),
      { date: '2026-12-03', createdAt: '2026-12-04T12:00:00.000Z' },
      noon('2026-12-04'), noon('2026-12-05'), noon('2026-12-06'),
      { date: '2026-12-07', createdAt: 'not a date' },
      { date: '2026-12-07', createdAt: '2026-12-07T24:00:00.000Z' },
      noon('2026-12-07'),
      { date: '2027-01-01', createdAt: '2027-01-01T12:00:00.000Z' },
      { date: 'invalid', createdAt: '2026-12-07T12:00:00.000Z' },
    ];
    const expected = calculateStreak(logs, '2026-12-07', 0);
    expect(expected.current).toBeGreaterThan(0);
    expect(calculateStreak([...logs].reverse(), '2026-12-07', 0)).toEqual(expected);
    expect(calculateStreak([
      { date: '2026-12-07', createdAt: '2026-02-30T12:00:00.000Z' },
    ], '2026-12-07', 0).current).toBe(0);
    expect(calculateStreak([
      { date: '2026-12-07', createdAt: '2026-12-07T12:00:60.000Z' },
    ], '2026-12-07', 0).current).toBe(0);
  });

  it('keeps completed intake exact for ascending shuffled duplicate and future dates', () => {
    const logs = [
      { date: '2026-12-18', macros: { calories: 100 } },
      { date: '2026-12-18', macros: { calories: 50 } },
      { date: '2026-12-10', macros: { calories: 999 } },
      { date: '2026-12-19', macros: { calories: 200 } },
      { date: '2026-12-18', macros: { calories: 25 } },
    ];
    const confirmed = ['2026-12-18', '2026-12-19', '2026-12-19', '2026-12-25'];
    const expected = [
      { date: '2026-12-18', complete: true, calories: 175 },
      { date: '2026-12-19', complete: true, calories: 200 },
    ];
    expect(completedIntakeFromLogs(logs, confirmed, '2026-12-20')).toEqual(expected);
    expect(completedIntakeFromLogs(logs, [...confirmed].reverse(), '2026-12-20')).toEqual(expected);
    expect(() => completedIntakeFromLogs(logs, ['bad'], '2026-12-20'))
      .toThrowError('Expected a date in YYYY-MM-DD format.');
  });

  it('keeps weekly summary exact for grouped ungrouped and invalid in range dates', () => {
    const log = (date: string, calories: number) => ({
      id: `${date}-${calories}`, name: 'Food', serving: '1', meal: 'lunch' as const, date,
      createdAt: '', macros: { calories, protein: 10, carbs: 20, fat: 5 },
    });
    const logs = [log('2026-12-20', 300), log('2026-12-20', 200), log('2026-12-14', 400), log('2026-12-2x', 999), log('2026-12-20', 100)];
    const summary = calculateWeeklySummary(logs as never, DEFAULT_GOALS, '2026-12-20');
    expect(summary.loggedDays).toBe(2);
    expect(summary.days[6]?.macros.calories).toBe(600);
    expect(summary.days[0]?.macros.calories).toBe(400);
    expect(calculateWeeklySummary([...logs].reverse() as never, DEFAULT_GOALS, '2026-12-20')).toEqual(summary);
  });
});

describe('audit round 13 chat context budgets', () => {
  const baseInput = {
    today: '2026-12-20',
    now: new Date(2026, 11, 20, 12, 30),
    profile: { ...DEFAULT_PROFILE, displayName: 'QA' },
    goals: { ...DEFAULT_GOALS, fiber: 30, waterMl: 3000 },
    logs: [], waterLogs: [], weights: [], sleepLogs: [],
    streak: { current: 0, longest: 0, freezes: 0, freezesUsed: 0, nextFreezeIn: 5, protectedDates: [] },
    steps: null, sleepHours: null, fiberG: 0,
  };

  it('keeps a short saved meal memory and routine that fit after long dropped lines', () => {
    const longSaved = Array.from({ length: 20 }, (_, index) => ({
      id: `long-${index}`, name: `Very long saved meal name number ${index} with extra words`,
      meal: 'lunch' as const, createdAt: '', updatedAt: '',
      foods: Array.from({ length: 8 }, (_, food) => ({
        id: `f${food}`, name: `Paneer butter masala bowl ${food}`, serving: '1 large bowl 300 g',
        macros: { calories: 400, protein: 20, carbs: 30, fat: 20 },
      })),
    }));
    const shortSaved = {
      id: 'short', name: 'Dal', meal: 'lunch' as const, createdAt: '', updatedAt: '',
      foods: [{ id: 'f', name: 'Dal', serving: '1', macros: { calories: 100, protein: 5, carbs: 10, fat: 2 } }],
    };
    const context = buildChatContext({
      ...baseInput,
      savedFoods: [...longSaved, shortSaved] as never,
      memories: [...Array.from({ length: 30 }, (_, index) => `Long memory ${index} ${'word '.repeat(30)}`), 'tiny'],
      routines: [
        ...Array.from({ length: 30 }, (_, index) => ({
          id: `r${index}`, name: `Long routine name number ${index} morning`, time: '07:00',
          doneDates: ['2026-12-19'], createdDate: '2026-01-01',
        })),
        { id: 'short-r', name: 'Walk', doneDates: ['2026-12-20'], createdDate: '2026-01-01' },
      ] as never,
    });
    expect(context).toContain('Saved meals (21):');
    expect(context).toContain('more saved meals not shown');
    expect(context).toContain('Coach memories (31):');
    expect(context).toContain('more memories not shown');
    expect(context).toContain('Routines today:');
    expect(context).toContain('more routines not shown');
  });

  it('keeps long cleaned text exact at the truncation boundary', () => {
    const context = buildChatContext({
      ...baseInput,
      memories: [`${'word '.repeat(2000)}tail`, ' '.repeat(5000), `${' '.repeat(5000)}hello   world`],
      savedFoods: [{
        id: 's', name: 'n'.repeat(6000), meal: 'lunch', createdAt: '', updatedAt: '',
        foods: [{ id: 'f', name: 'f '.repeat(3000), serving: 's'.repeat(6000), macros: { calories: 1, protein: 1, carbs: 1, fat: 1 } }],
      }] as never,
      routines: [{ id: 'r', name: 'r '.repeat(3000), time: 't'.repeat(6000), doneDates: ['2026-12-20'], createdDate: '2026-01-01' }] as never,
    });
    expect(context).toContain('hello world');
    expect(context).not.toContain('tail');
    expect(context.length).toBeLessThanOrEqual(7000);
  });
});

describe('audit round 13 steps and coach', () => {
  it('keeps fill zero buckets exact for ordered unordered and multi source records', () => {
    const skeleton = bucketSkeleton(stepsRangeWindow('day', new Date(2026, 11, 20, 12)));
    const at = (hour: number) => new Date(2026, 11, 20, hour).getTime();
    const records: StepRecordInput[] = [
      { start: at(8), end: at(9), count: 600, source: 'phone', origin: 'phone' },
      { start: at(8), end: at(9), count: 900, source: 'watch', origin: 'watch' },
      { start: at(10), end: at(11), count: 300, source: 'phone', origin: 'phone' },
      { start: at(10) + 1800000, end: at(11) + 1800000, count: 200, source: 'phone', origin: 'phone' },
    ];
    const zeros = skeleton.map(() => 0);
    const filled = fillZeroStepBuckets(zeros, skeleton, records);
    expect(filled[8]).toBe(900);
    expect(filled[10]).toBe(400);
    expect(filled[11]).toBe(100);
    expect(fillZeroStepBuckets(zeros, skeleton, [...records].reverse())).toEqual(filled);
  });

  it('keeps derived walks and interval values exact across sources', () => {
    const start = new Date(2026, 11, 20, 8).getTime();
    const burst = (source: string, perMinute: number): StepRecordInput[] => Array.from({ length: 30 }, (_, index) => ({
      start: start + index * 60000, end: start + index * 60000 + 60000,
      count: perMinute, source, origin: source,
    }));
    const records = [...burst('phone', 100), ...burst('watch', 120)];
    const sessions = deriveWalkingSessions(records);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ steps: 3600, source: 'watch' });
    const distance = records.map(record => ({
      start: record.start, end: record.end, value: record.count, source: record.source, origin: record.origin,
    }));
    expect(intervalValueForWindow(distance, start, start + 1800000, 'phone')).toBe(3000);
    expect(intervalValueForWindow(distance, start, start + 1800000, null)).toBe(3600);
  });

  it('keeps weekly coach exact when the same day logs are grouped or interleaved', () => {
    const goals = { ...calculateGoals(profile), calories: 2700 };
    const completedDays = Array.from({ length: 7 }, (_, index) => shiftDate('2026-12-13', index - 7));
    const weights = Array.from({ length: 15 }, (_, index) => ({
      date: shiftDate('2026-12-13', index - 14), weight: 80 - index * 0.02,
    }));
    const grouped = completedDays.flatMap(date => [
      { date, macros: { calories: 1350, protein: 0, carbs: 0, fat: 0 } },
      { date, macros: { calories: 1350, protein: 0, carbs: 0, fat: 0 } },
    ]);
    const interleaved = [
      ...completedDays.map(date => ({ date, macros: { calories: 1350, protein: 0, carbs: 0, fat: 0 } })),
      ...completedDays.map(date => ({ date, macros: { calories: 1350, protein: 0, carbs: 0, fat: 0 } })),
    ];
    const input = { profile, goals, weights, completedDays, asOfDate: '2026-12-13' };
    expect(evaluateWeeklyCoach({ ...input, logs: interleaved }))
      .toEqual(evaluateWeeklyCoach({ ...input, logs: grouped }));
  });
});
