import { describe, expect, it } from 'vitest';
import { evaluateWeeklyCoach, sundayWeekStart, type WeeklyCoachInput } from '../shared/adaptiveCoach';
import { shiftDate } from '../shared/dates';
import { calculateGoals, calculateTdee } from '../shared/nutrition';
import type { Profile } from '../shared/types';

const profile: Profile = { displayName: 'QA', age: 30, height: 180, weight: 80, targetWeight: 75, sex: 'male', activity: 1.45, goal: 'lose', weeklyRateKg: .5 };
function evidence(p = profile, dailyChange = 0): WeeklyCoachInput {
  const goals = calculateGoals(p);
  const completedDays = Array.from({ length: 7 }, (_, i) => shiftDate('2026-12-13', i - 7));
  return { profile: p, goals, completedDays, asOfDate: '2026-12-13',
    logs: completedDays.map(date => ({ date, macros: { ...goals } })),
    weights: Array.from({ length: 15 }, (_, i) => ({ date: shiftDate('2026-12-13', i - 14), weight: p.weight + dailyChange * i })) };
}
describe('weekly coach evidence and conservative corrections', () => {
  it('requires every one of the seven confirmed diaries and real intake on every day', () => {
    const input = evidence();
    for (let missing = 0; missing < 7; missing++) {
      expect(evaluateWeeklyCoach({ ...input, completedDays: input.completedDays.filter((_, i) => i !== missing) }).status).toBe('insufficient_data');
      expect(evaluateWeeklyCoach({ ...input, logs: input.logs.filter((_, i) => i !== missing) }).ready).toBe(false);
    }
    for (const calories of [0, -1, NaN, Infinity, 20001]) {
      const logs = input.logs.map((log, i) => i ? log : { ...log, macros: { ...log.macros, calories } });
      expect(evaluateWeeklyCoach({ ...input, logs }).ready).toBe(false);
    }
  });
  it('lowers a stalled loss target, raises a stalled gain target, and raises targets when loss is too fast', () => {
    const centered = (input: WeeklyCoachInput) => ({ ...input, goals: { ...input.goals, calories: 2700 }, logs: input.logs.map(log => ({ ...log, macros: { ...log.macros, calories: 2700 } })) });
    const loss = evaluateWeeklyCoach(centered(evidence()));
    const gainProfile = { ...profile, goal: 'gain' as const, targetWeight: 85, weeklyRateKg: 0.3 };
    const gainGoals = calculateGoals(gainProfile);
    const gainDays = Array.from({ length: 21 }, (_, i) => shiftDate('2026-12-13', i - 21));
    const gain = evaluateWeeklyCoach({ profile: gainProfile, goals: gainGoals, completedDays: gainDays, asOfDate: '2026-12-13',
      logs: gainDays.map(date => ({ date, macros: { ...gainGoals } })),
      weights: Array.from({ length: 11 }, (_, i) => ({ date: shiftDate('2026-12-13', i * 2 - 20), weight: 80 })) });
    const fastLoss = evaluateWeeklyCoach(centered(evidence(profile, -.14)));
    expect(loss.adjustment).toBe(-150);
    expect(gain.adjustment).toBe(100);
    expect(fastLoss.observedWeeklyChange).toBeLessThan(-.6);
    expect(fastLoss.adjustment).toBeGreaterThan(0);
    for (const result of [loss, gain, fastLoss]) {
      expect(result.status).toBe('adjusted');
      expect(Math.abs(result.adjustment)).toBeGreaterThanOrEqual(50);
      expect(Math.abs(result.adjustment)).toBeLessThanOrEqual(result === gain ? 100 : 150);
      expect(result.goals.calories - result.previousGoals.calories).toBe(result.adjustment);
    }
  });
  it('respects both sex calorie floors and refuses changes outside the TDEE range', () => {
    for (const sex of ['male', 'female'] as const) {
      const p: Profile = { ...profile, sex, weight: 40, targetWeight: 35, height: 145, age: 80, activity: 1.2 };
      const input = evidence(p);
      const result = evaluateWeeklyCoach(input);
      expect(result.adjustment).toBe(0);
      expect(result.goals.calories).toBe(sex === 'male' ? 1500 : 1200);
    }
    const input = evidence();
    const calories = Math.ceil(calculateTdee(profile) * .75) + 20;
    const result = evaluateWeeklyCoach({ ...input, goals: { ...input.goals, calories }, logs: input.logs.map(log => ({ ...log, macros: { ...log.macros, calories } })) });
    expect(result.adjustment).toBe(0);
    expect(result.goals.calories).toBe(calories);
  });
  it('requires recent, sufficiently spaced weights and rejects implausible or inconsistent intake', () => {
    const input = evidence();
    for (const weights of [[], input.weights.slice(-2), input.weights.slice(-6), input.weights.slice(0, 9), [input.weights[0]!, input.weights[1]!, input.weights[14]!]]) {
      expect(evaluateWeeklyCoach({ ...input, weights }).ready).toBe(false);
    }
    const withCalories = (calories: number) => ({ ...input, logs: input.logs.map(log => ({ ...log, macros: { ...log.macros, calories } })) });
    expect(evaluateWeeklyCoach(withCalories(500)).ready).toBe(false);
    expect(evaluateWeeklyCoach(withCalories(6000)).ready).toBe(false);
    expect(evaluateWeeklyCoach(withCalories(input.goals.calories))).toMatchObject({ ready: true });
    expect(evaluateWeeklyCoach(evidence(profile, -.4)).ready).toBe(false);
  });
  it('anchors to Sunday across year boundaries and excludes new midweek evidence', () => {
    expect(sundayWeekStart('2027-01-01')).toBe('2026-12-27');
    expect(sundayWeekStart('2027-01-03')).toBe('2027-01-03');
    expect(sundayWeekStart('2026-03-09')).toBe('2026-03-08');
    const input = evidence();
    const original = evaluateWeeklyCoach(input);
    const later = evaluateWeeklyCoach({ ...input, asOfDate: '2026-12-16', weights: [...input.weights, { date: '2026-12-16', weight: 60 }], logs: [...input.logs, { date: '2026-12-15', macros: { ...input.goals, calories: 10000 } }] });
    expect(later).toEqual({ ...original, date: '2026-12-16' });
  });
});


describe('bulk adaptive evidence gate', () => {
  it('holds without 2 to 3 weeks of logging and weigh-ins', () => {
    const gainProfile = { ...profile, goal: 'gain' as const, targetWeight: 85, weeklyRateKg: 0.3 };
    const result = evaluateWeeklyCoach(evidence(gainProfile));
    expect(result).toMatchObject({ ready: false, adjustment: 0, status: 'insufficient_data' });
    expect(result.explanation).toContain('Hold this bulk target');
  });
});
