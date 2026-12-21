import { expect, it } from 'vitest';
import { healthConnectMealExtras } from '../shared/healthConnectMeal';
import { healthExtraNutrientValues } from '../shared/healthMealExport';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import type { FoodLog } from '../shared/types';
import { buildWidgetSnapshot } from '../shared/widgetData';

const meal: FoodLog = {
  id: '1', name: 'Dal', serving: '1 bowl', source: 'manual', date: '2026-12-31', meal: 'dinner',
  createdAt: '2026-12-31T18:00:00.000Z',
  macros: { calories: 300, protein: 12, carbs: 45, fat: 8 },
};

it('keeps missing milligram and microgram values distinct from true zero in both health exports', () => {
  const log: FoodLog = {
    ...meal,
    micronutrients: JSON.parse('{"sodium_mg":null,"vitamin_a_mcg":null,"iron_mg":0,"vitamin_d_mcg":0}'),
  };
  const android = healthConnectMealExtras(log);
  expect(android).toEqual({
    iron: { value: 0, unit: 'grams' },
    vitaminD: { value: 0, unit: 'grams' },
  });
  const apple = healthExtraNutrientValues(log);
  expect(apple.filter(entry => entry.grams !== undefined).map(entry => entry.label).sort())
    .toEqual(['iron', 'vitamin D']);
});

it('uses the diary cutoff for widget totals unless a date was supplied', () => {
  const input = {
    logs: [meal], goals: DEFAULT_GOALS, profile: DEFAULT_PROFILE,
    now: new Date(2027, 0, 1, 3, 59), dayCutoffHour: 4,
  };
  expect(buildWidgetSnapshot(input)).toMatchObject({ date: '2026-12-31', caloriesEaten: 300 });
  expect(buildWidgetSnapshot({ ...input, now: new Date(2027, 0, 1, 4) }))
    .toMatchObject({ date: '2027-01-01', caloriesEaten: 0 });
  expect(buildWidgetSnapshot({ ...input, date: '2027-01-01' }).caloriesEaten).toBe(0);
});
