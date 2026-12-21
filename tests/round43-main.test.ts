import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { journeyProgress, maintainWeightRange } from '../shared/journeyProgress';
import { waterDayIsKnown } from '../shared/water';
import { weeklyTrendTone } from '../shared/weeklyAverage';

const read = (path: string) => readFileSync(path, 'utf8');

describe('round43 main', () => {
  it('maintain draft and saved profile keep a usable pace for lose', () => {
    const onboarding = read('app/onboarding.tsx');
    expect(onboarding).not.toContain("if (goal === 'maintain') return 0;");
    expect(onboarding).toContain("return goal === 'gain' ? 0.3 : 0.5;");
    expect(onboarding).toContain('setRate(preserveRate(savedGoal, p.weeklyRateKg));');
    expect(onboarding).toContain('setRate(preserveRate(savedGoal, d.rate));');
    expect(onboarding).toContain("if (value === 'lose' && (rate < paceMin('lose') || rate > paceMax('lose'))) setRate(0.5);");
    expect(onboarding).toContain("weeklyRateKg: goal === 'maintain' ? 0 : rate,");
  });

  it('retapping selected goal or activity keeps pace and steps', () => {
    const onboarding = read('app/onboarding.tsx');
    expect(onboarding).toContain('if (value === goal) return;');
    expect(onboarding).toContain('onPress={() => pickGoal(value)}');
    expect(onboarding).not.toContain("if (value === 'gain') setRate(0.3);");
    const guard = onboarding.indexOf('if (item.value === activity)');
    const stepReset = onboarding.indexOf('setDailySteps(item.steps);');
    expect(guard).toBeGreaterThan(-1);
    expect(stepReset).toBeGreaterThan(guard);
  });

  it('maintain journey progress uses the shared healthy range', () => {
    expect(maintainWeightRange(70)).toEqual({ low: 69.5, high: 70.5 });
    expect(journeyProgress(70, 70.5, 70, 'maintain')).toBe(1);
    expect(journeyProgress(70, 69.5, 70, 'maintain')).toBe(1);
    expect(journeyProgress(70, 70.6, 70, 'maintain')).toBeCloseTo(0.9);
    expect(journeyProgress(75, 72, 70, 'maintain')).toBeCloseTo(2 / 3);
    expect(journeyProgress(80, 75, 70, 'lose')).toBe(0.5);
    expect(journeyProgress(60, 65, 70, 'gain')).toBe(0.5);

    const weekly = read('client/screens/WeeklyReportScreen.tsx');
    const profile = read('client/screens/ProfileScreen.tsx');
    const journey = read('client/CurrentJourneyCard.tsx');
    expect(weekly).toContain('journeyProgress(startWeight, latestWeight, goalWeight, n.profile.goal)');
    expect(profile).toContain('journeyProgress(startWeight, latestWeight, goalWeight, n.profile.goal)');
    expect(journey).toContain('journeyProgress(startWeight, latestWeight, goalWeight, goal)');
    expect(journey).toContain('maintainWeightRange(goalWeight)');
  });

  it('weekly trends treat protein steps and water as at least goals', () => {
    expect(weeklyTrendTone(1.4, true)).toBe('green');
    expect(weeklyTrendTone(2, true)).toBe('green');
    expect(weeklyTrendTone(0.85, true)).toBe('green');
    expect(weeklyTrendTone(0.6, true)).toBe('yellow');
    expect(weeklyTrendTone(0.59, true)).toBe('coral');
    expect(weeklyTrendTone(1.2, false)).toBe('yellow');
    expect(weeklyTrendTone(1.4, false)).toBe('coral');
    expect(weeklyTrendTone(null, true)).toBeNull();

    const weekly = read('client/screens/WeeklyReportScreen.tsx');
    expect(weekly).toContain("{ label: 'Protein', atLeast: true,");
    expect(weekly).toContain("{ label: 'Steps', atLeast: true,");
    expect(weekly).toContain("{ label: 'Water', atLeast: true,");
    expect(weekly).toContain("{ label: 'Calories', atLeast: false,");
    expect(weekly).toContain('heatColor(ratio, row.atLeast)');
  });

  it('weekly water trend shows a known zero day', () => {
    expect(waterDayIsKnown([{ date: '2026-12-21', amountMl: 0 }], [], '2026-12-21')).toBe(true);
    expect(waterDayIsKnown([], [{ waterMl: 0 }], '2026-12-21')).toBe(true);
    expect(waterDayIsKnown([], [], '2026-12-21')).toBe(false);
    expect(waterDayIsKnown([], [{}], '2026-12-21')).toBe(false);

    const weekly = read('client/screens/WeeklyReportScreen.tsx');
    expect(weekly).toContain('waterDayIsKnown(n.waterLogs, weekLogsByDate.get(date) ?? [], date)');
    expect(weekly).not.toContain('return water > 0 && waterGoal > 0 ? water / waterGoal : null;');
  });

  it('feedback disclosure appears before the device save button', () => {
    const weekly = read('client/screens/WeeklyReportScreen.tsx');
    const disclosure = 'Your rating and feedback stay on this device. They are not sent anywhere.';
    const button = 'Save feedback on this device';
    expect(disclosure).not.toContain('-');
    expect(button).not.toContain('-');
    expect(weekly).toContain(disclosure);
    expect(weekly).toContain(button);
    expect(weekly.indexOf(disclosure)).toBeLessThan(weekly.indexOf(button));
    expect(weekly).not.toContain('Send feedback');
  });
});
