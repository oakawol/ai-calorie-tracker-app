import { describe, expect, it } from 'vitest';
import { buildChatContext } from '../shared/chatContext';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';

describe('AI chat context', () => {
  it('builds a compact summary with today and recent days', () => {
    const context = buildChatContext({
      today: '2026-12-14',
      profile: { ...DEFAULT_PROFILE, displayName: 'Aviral', weight: 68, targetWeight: 62, goal: 'lose' },
      goals: { ...DEFAULT_GOALS, calories: 1692, protein: 110, fiber: 30, waterMl: 3500 },
      logs: [
        { id: '1', date: '2026-12-14', meal: 'lunch', name: 'Dal roti', serving: '1 plate', source: 'manual', createdAt: '2026-12-14T08:00:00Z', macros: { calories: 617, protein: 28, carbs: 54, fat: 34 }, waterMl: 300 },
        { id: '2', date: '2026-12-13', meal: 'dinner', name: 'Khichdi', serving: '1 bowl', source: 'manual', createdAt: '2026-12-13T15:00:00Z', macros: { calories: 500, protein: 18, carbs: 80, fat: 12 } },
      ],
      waterLogs: [{ id: 'w1', date: '2026-12-14', amountMl: 1000, createdAt: '2026-12-14T06:00:00Z' }],
      weights: [{ id: 'wt1', date: '2026-12-14', weight: 67.8 }],
      workouts: [{ id: 'wo1', date: '2026-12-14', kind: 'strength', title: 'Upper body', minutes: 45, calories: 180, createdAt: '2026-12-14T05:00:00Z' }],
      sleepLogs: [{ id: 's1', date: '2026-12-14', hours: 7.5 }],
      streak: { current: 5, longest: 9, freezes: 1, freezesUsed: 0, nextFreezeIn: 2, protectedDates: [] },
      steps: 6120,
      sleepHours: 7.5,
      fiberG: 12,
    });
    expect(context).toContain('617 kcal eaten');
    expect(context).toContain('1075 kcal left');
    expect(context).toContain('protein 28 g');
    expect(context).toContain('fiber 12 g');
    expect(context).toContain('1300 ml of 3500 ml');
    expect(context).toContain('6120 of');
    expect(context).toContain('Upper body 45 min');
    expect(context).toContain('Recovery score');
    expect(context).toContain('5 days current');
    expect(context).toContain('2026-12-13: 500 kcal');
    expect(context.length).toBeLessThanOrEqual(3500);
  });

  it('says missing data honestly', () => {
    const context = buildChatContext({
      today: '2026-12-14',
      profile: { ...DEFAULT_PROFILE },
      goals: { ...DEFAULT_GOALS },
      logs: [],
      waterLogs: [],
      weights: [],
      workouts: [],
      sleepLogs: [],
      streak: { current: 0, longest: 0, freezes: 0, freezesUsed: 0, nextFreezeIn: 7, protectedDates: [] },
      steps: null,
      sleepHours: null,
      fiberG: 0,
    });
    expect(context).toContain('nothing logged yet');
    expect(context).toContain('not connected or not available');
    expect(context).toContain('not logged');
  });
});
