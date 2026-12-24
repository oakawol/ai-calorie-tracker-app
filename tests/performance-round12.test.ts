import { describe, expect, it } from 'vitest';
import { evaluateWeeklyCoach } from '../shared/adaptiveCoach';
import { calculateAdaptiveTdee, calculateStreak } from '../shared/algorithms';
import { buildChatContext } from '../shared/chatContext';
import { chatClockLabel, chatDayLabel, chatTimeLabel, shiftDate } from '../shared/dates';
import { calculateGoals } from '../shared/nutrition';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import { deriveWalkingSessions, type StepRecordInput } from '../shared/stepsDetail';
import type { Profile } from '../shared/types';

const profile: Profile = {
  displayName: 'QA', age: 30, height: 180, weight: 80, targetWeight: 75,
  sex: 'male', activity: 1.45, goal: 'lose', weeklyRateKg: 0.5,
};

describe('audit round 12 dates', () => {
  it('keeps cached formatter labels exact against locale formatting', () => {
    const now = new Date(2026, 11, 20, 12, 30);
    for (let index = 0; index < 400; index += 1) {
      const at = new Date(2024, 0, 1, index % 24, index % 60).getTime() + index * 37 * 86400000;
      const date = new Date(at);
      expect(chatClockLabel(at)).toBe(date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase().replace(/\s+/g, ' '));
      const dayLabel = chatDayLabel(at, 'plain', now);
      const weekdayLabel = chatDayLabel(at, 'weekday', now);
      if (dayLabel !== 'Today' && dayLabel !== 'Yesterday') {
        expect(dayLabel).toBe(date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }));
        expect(weekdayLabel).toBe(date.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }));
      }
      const timeLabel = chatTimeLabel(at, now);
      if (timeLabel !== 'Yesterday' && !timeLabel.includes(':')) {
        expect(timeLabel).toBe(date.toLocaleDateString([], { day: 'numeric', month: 'short' }));
      }
    }
  });

  it('keeps today yesterday and invalid labels exact across day changes', () => {
    const at = new Date(2034, 2, 15, 9, 5).getTime();
    expect(chatDayLabel(at, 'plain', new Date(2034, 2, 15, 23))).toBe('Today');
    expect(chatDayLabel(at, 'plain', new Date(2034, 2, 16, 1))).toBe('Yesterday');
    expect(chatDayLabel(at, 'plain', new Date(2034, 2, 15, 23))).toBe('Today');
    expect(chatTimeLabel(at, new Date(2034, 2, 16, 1))).toBe('Yesterday');
    expect(chatTimeLabel(at, new Date(2034, 2, 15, 23))).toBe(
      new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase().replace(/\s+/g, ' '),
    );
    expect(chatClockLabel(Number.NaN)).toBe('Invalid Date');
    expect(chatDayLabel(Number.NaN)).toBe('Invalid Date');
    expect(chatTimeLabel(Number.NaN, new Date(2034, 2, 15))).toBe('Invalid Date');
  });
});

describe('audit round 12 streak', () => {
  const noon = (date: string) => ({ date, createdAt: new Date(`${date}T12:00:00`).toISOString() });
  const range = (start: string, count: number) => Array.from({ length: count }, (_, index) => noon(shiftDate(start, index)));

  it('keeps freeze protection exact when a gap is partly covered', () => {
    const logs = [...range('2026-12-01', 5), noon('2026-12-08')];
    expect(calculateStreak(logs, '2026-12-08', 0)).toEqual({
      current: 1, longest: 5, freezes: 0, freezesUsed: 1, nextFreezeIn: 4,
      protectedDates: ['2026-12-06'],
    });
    expect(calculateStreak([...logs].reverse(), '2026-12-08', 0)).toEqual(calculateStreak(logs, '2026-12-08', 0));
  });

  it('keeps freeze protection exact when a gap is fully covered', () => {
    const logs = [...range('2026-11-20', 15), noon('2026-12-08')];
    expect(calculateStreak(logs, '2026-12-08', 0)).toEqual({
      current: 16, longest: 16, freezes: 0, freezesUsed: 3, nextFreezeIn: 4,
      protectedDates: ['2026-12-05', '2026-12-06', '2026-12-07'],
    });
  });

  it('keeps the tail missed days exact after the last log', () => {
    expect(calculateStreak(range('2026-12-06', 5), '2026-12-13', 0)).toEqual({
      current: 0, longest: 5, freezes: 0, freezesUsed: 1, nextFreezeIn: 5,
      protectedDates: ['2026-12-11'],
    });
    expect(calculateStreak(range('2026-12-06', 5), '2026-12-11', 0)).toMatchObject({
      current: 5, freezes: 1, freezesUsed: 0, protectedDates: [],
    });
  });
});

describe('audit round 12 adaptive tdee and coach', () => {
  const weights = Array.from({ length: 400 }, (_, index) => ({
    date: shiftDate('2026-12-20', index - 399), weight: 82 - index * 0.005,
  }));
  const intake = Array.from({ length: 28 }, (_, index) => ({
    date: shiftDate('2026-12-20', index - 28), calories: 2400, complete: true,
  }));

  it('keeps long history adaptive tdee exact for ordered shuffled and duplicate weights', () => {
    const ordered = calculateAdaptiveTdee({ profile, weights, intake, asOfDate: '2026-12-20' });
    expect(ordered.status).toBe('ready');
    expect(calculateAdaptiveTdee({ profile, weights: [...weights].reverse(), intake, asOfDate: '2026-12-20' })).toEqual(ordered);
    const duplicated = weights.flatMap(weight => [weight, weight]);
    expect(calculateAdaptiveTdee({ profile, weights: duplicated, intake, asOfDate: '2026-12-20' })).toEqual(ordered);
    const withFutureInvalid = [...weights, { date: '2027-06-01', weight: -1 }];
    expect(calculateAdaptiveTdee({ profile, weights: withFutureInvalid, intake, asOfDate: '2026-12-20' })).toEqual(ordered);
    expect(() => calculateAdaptiveTdee({
      profile, weights: [...weights, { date: '2026-12-19', weight: -1 }], intake, asOfDate: '2026-12-20',
    })).toThrow(RangeError);
  });

  it('keeps weekly coach exact with shuffled weights', () => {
    const goals = { ...calculateGoals(profile), calories: 2700 };
    const completedDays = Array.from({ length: 7 }, (_, index) => shiftDate('2026-12-13', index - 7));
    const coachWeights = Array.from({ length: 15 }, (_, index) => ({
      date: shiftDate('2026-12-13', index - 14), weight: 80 - index * 0.02,
    }));
    const input = {
      profile, goals, completedDays, asOfDate: '2026-12-13',
      logs: completedDays.map(date => ({ date, macros: { ...goals, calories: 2700 } })),
    };
    expect(evaluateWeeklyCoach({ ...input, weights: [...coachWeights].reverse() }))
      .toEqual(evaluateWeeklyCoach({ ...input, weights: coachWeights }));
  });
});

describe('audit round 12 chat context', () => {
  const contextWith = (today: string, weights: { id: string; date: string; weight: number }[]) => buildChatContext({
    today,
    now: new Date(2026, 11, 20, 12, 30),
    profile: { ...DEFAULT_PROFILE, displayName: 'QA', weight: 70 },
    goals: { ...DEFAULT_GOALS, fiber: 30, waterMl: 3000 },
    logs: [],
    waterLogs: [],
    weights,
    sleepLogs: [],
    streak: { current: 0, longest: 0, freezes: 0, freezesUsed: 0, nextFreezeIn: 5, protectedDates: [] },
    steps: null,
    sleepHours: null,
    fiberG: 0,
  });

  it('keeps weekday names exact for a full week', () => {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    names.forEach((name, index) => {
      expect(contextWith(shiftDate('2026-12-20', index), [])).toContain(`(${name})`);
    });
    expect(() => contextWith('2026-02-30', [])).toThrow(RangeError);
    expect(() => contextWith('20-12-2026', [])).toThrow(RangeError);
  });

  it('keeps weight trend exact for unsorted tied future and invalid weights', () => {
    const weights = [
      { id: 'a', date: '2026-12-19', weight: 69 },
      { id: 'b', date: '2026-10-01', weight: 74 },
      { id: 'c', date: '2026-12-19', weight: 68.5 },
      { id: 'd', date: '2026-12-20', weight: 68 },
      { id: 'e', date: '2027-01-01', weight: 60 },
      { id: 'f', date: '2026-12-18', weight: Number.NaN },
      { id: 'g', date: '2026-12-18', weight: -2 },
    ];
    const context = contextWith('2026-12-20', weights);
    expect(context).toContain('weight 68 kg (logged 2026-12-20)');
    expect(context).toContain('2026-12-19: no food logged, water unknown, sleep not logged, weight 68.5 kg');
    expect(context).toContain('down 1 kg from 69 kg on 2026-12-19 to 68 kg on 2026-12-20');
    expect(context).toContain('Recent logged weights: 2026-10-01 74 kg, 2026-12-19 69 kg, 2026-12-19 68.5 kg, 2026-12-20 68 kg');
    expect(contextWith('2026-12-20', [...weights].sort((x, y) => (x.date < y.date ? -1 : 1)))).toBe(context);
  });

  it('keeps weight trend exact when the window has fewer than two weights', () => {
    const context = contextWith('2026-12-20', [
      { id: 'a', date: '2026-09-01', weight: 75 },
      { id: 'b', date: '2026-12-20', weight: 70 },
    ]);
    expect(context).toContain('down 5 kg from 75 kg on 2026-09-01 to 70 kg on 2026-12-20');
    expect(contextWith('2026-12-20', [{ id: 'a', date: '2026-12-20', weight: 70 }]))
      .toContain('only one logged weight, 70 kg on 2026-12-20');
  });
});

describe('audit round 12 derived walks', () => {
  const burst = (start: number, minutes: number, perMinute: number, source: string): StepRecordInput[] => (
    Array.from({ length: minutes }, (_, index) => ({
      start: start + index * 60000,
      end: start + index * 60000 + 60000,
      count: perMinute,
      source,
      origin: source,
    }))
  );
  const at = (hour: number, minute = 0) => new Date(2026, 11, 15, hour, minute).getTime();

  it('keeps the richer source only when walks overlap across hour buckets', () => {
    const sessions = deriveWalkingSessions([
      ...burst(at(10, 30), 120, 100, 'phone'),
      ...burst(at(11, 30), 60, 300, 'watch'),
    ]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ steps: 18000, source: 'watch' });
  });

  it('keeps both walks when overlap is under half the candidate', () => {
    const sessions = deriveWalkingSessions([
      ...burst(at(10), 120, 100, 'phone'),
      ...burst(at(11, 40), 60, 300, 'watch'),
    ]);
    expect(sessions).toHaveLength(2);
    expect(sessions.map(session => session.source)).toEqual(['watch', 'phone']);
  });

  it('keeps very long walk dedupe exact', () => {
    const start = at(0);
    const sessions = deriveWalkingSessions([
      ...burst(start, 70 * 60, 80, 'phone'),
      ...burst(start, 70 * 60, 90, 'watch'),
    ]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ steps: 90 * 70 * 60, source: 'watch' });
  });

  it('keeps many burst walks exact with the newest first', () => {
    const records: StepRecordInput[] = [];
    for (let day = 0; day < 30; day += 1) {
      for (let item = 0; item < 40; item += 1) {
        records.push(...burst(at(6) + day * 86400000 + item * 12 * 60000, 4, 100, 'phone'));
      }
    }
    const sessions = deriveWalkingSessions(records);
    expect(sessions).toHaveLength(30);
    expect(sessions[0]?.steps).toBe(400);
    expect(sessions[0]?.start).toBe(new Date(at(6) + 29 * 86400000 + 39 * 12 * 60000).toISOString());
  });
});
