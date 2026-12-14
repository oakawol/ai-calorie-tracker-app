import { describe, expect, it } from 'vitest';
import { buildWidgetSnapshot, widgetRingFraction } from '../shared/widgetData';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import type { FoodLog } from '../shared/types';

const log = (patch: Partial<FoodLog>): FoodLog => ({
  id: '1', name: 'Dal', serving: '1 bowl', source: 'manual', date: '2026-12-14', meal: 'lunch',
  createdAt: '2026-12-14T08:00:00.000Z',
  macros: { calories: 1159, protein: 47.4, carbs: 120, fat: 30 }, fiber: 37.1,
  ...patch,
});

describe('widget snapshot', () => {
  it('matches the reference ring structure with left and over values', () => {
    const snapshot = buildWidgetSnapshot({
      logs: [log({})],
      goals: { ...DEFAULT_GOALS, calories: 1873, protein: 110, fiber: 30 },
      profile: { ...DEFAULT_PROFILE, avatarId: 'female-03' },
      theme: 'matcha_forest',
      date: '2026-12-14',
      now: new Date('2026-12-14T12:00:00'),
    });
    expect(snapshot.caloriesLeft).toBe(714);
    expect(snapshot.proteinLeft).toBe(62.6);
    expect(snapshot.fiberValue).toBe(7.1);
    expect(snapshot.fiberOver).toBe(true);
    expect(snapshot.theme).toBe('matcha_forest');
    expect(snapshot.avatarId).toBe('female-03');
  });

  it('ignores other days so the widget resets at midnight', () => {
    const snapshot = buildWidgetSnapshot({
      logs: [log({ date: '2026-12-13' })],
      goals: { ...DEFAULT_GOALS, calories: 1873, protein: 110, fiber: 30 },
      profile: DEFAULT_PROFILE,
      date: '2026-12-14',
    });
    expect(snapshot.caloriesLeft).toBe(1873);
    expect(snapshot.proteinLeft).toBe(110);
    expect(snapshot.fiberValue).toBe(30);
    expect(snapshot.fiberOver).toBe(false);
  });

  it('clamps ring fractions', () => {
    expect(widgetRingFraction(50, 100)).toBe(0.5);
    expect(widgetRingFraction(150, 100)).toBe(1);
    expect(widgetRingFraction(-1, 100)).toBe(0);
  });
});
