import { localDate, parseLocalDate, shiftDate } from './dates';
import type { Food, FoodLog, Goals, MealType, Profile, WeightLog } from './types';
export const DEFAULT_GOALS: Goals = { calories: 2200, protein: 150, carbs: 250, fat: 67 };
export const DEFAULT_PROFILE: Profile = {
  displayName: 'Alex', age: 28, height: 175, weight: 72.4, targetWeight: 70,
  sex: 'male', activity: 1.55, goal: 'lose',
};
export const FOOD_CATALOG: Food[] = [
  { id: 'avocado-toast', name: 'Avocado & egg toast', serving: '2 slices · 240 g', source: 'manual',
    macros: { calories: 420, protein: 22, carbs: 36, fat: 21 } },
  { id: 'oat-latte', name: 'Oat milk latte', serving: '1 cup · 240 ml', source: 'manual',
    macros: { calories: 120, protein: 3, carbs: 16, fat: 5 } },
  { id: 'chicken-bowl', name: 'Grilled chicken bowl', serving: '1 bowl · 380 g', source: 'manual',
    macros: { calories: 580, protein: 46, carbs: 62, fat: 16 } },
  { id: 'greek-yogurt', name: 'Greek yogurt & berries', serving: '1 bowl · 200 g', source: 'manual',
    macros: { calories: 210, protein: 20, carbs: 25, fat: 4 } },
  { id: 'almonds', name: 'Roasted almonds', serving: '1 handful · 20 g', source: 'manual',
    macros: { calories: 120, protein: 4, carbs: 4, fat: 10 } },
  { id: 'salmon', name: 'Salmon & roasted vegetables', serving: '1 plate · 320 g', source: 'manual',
    macros: { calories: 510, protein: 38, carbs: 34, fat: 25 } },
  { id: 'banana', name: 'Banana', serving: '1 medium · 118 g', source: 'manual',
    macros: { calories: 105, protein: 1, carbs: 27, fat: 0 } },
  { id: 'overnight-oats', name: 'Blueberry overnight oats', serving: '1 jar · 280 g', source: 'manual',
    macros: { calories: 385, protein: 18, carbs: 52, fat: 12 } },
  { id: 'protein-shake', name: 'Chocolate protein shake', serving: '1 shake · 300 ml', source: 'manual',
    macros: { calories: 180, protein: 30, carbs: 8, fat: 3 } },
  { id: 'quinoa-salad', name: 'Mediterranean quinoa salad', serving: '1 bowl · 300 g', source: 'manual',
    macros: { calories: 390, protein: 14, carbs: 48, fat: 17 } },
  { id: 'apple', name: 'Apple', serving: '1 medium · 182 g', source: 'manual',
    macros: { calories: 95, protein: 0, carbs: 25, fat: 0 } },
  { id: 'peanut-butter', name: 'Peanut butter', serving: '1 tbsp · 16 g', source: 'manual',
    macros: { calories: 94, protein: 4, carbs: 3, fat: 8 } },
];
function makeLog(food: Food, date: string, meal: MealType, index: number): FoodLog {
  const time = parseLocalDate(date); time.setHours(meal === 'breakfast' ? 8 : meal === 'lunch' ? 13 : meal === 'dinner' ? 19 : 16, index * 5);
  return { ...food, macros: { ...food.macros }, id: `demo-${date}-${index}-${food.id}`, date, meal, createdAt: time.toISOString() };
}
/** Clearly marked demo records used only in guest mode, never uploaded automatically. */
export function createDemoLogs(today: string = localDate()): FoodLog[] {
  const logs: FoodLog[] = [];
  const entries: [number, MealType][] = [[0, 'breakfast'], [1, 'breakfast'], [2, 'lunch'], [3, 'snack'], [4, 'snack']];
  for (const [index, meal] of entries) { const food = FOOD_CATALOG[index]; if (food) logs.push(makeLog(food, today, meal, index)); }
  for (let daysAgo = 1; daysAgo <= 6; daysAgo++) {
    const date = shiftDate(today, -daysAgo);
    const dayEntries: [number, MealType][] = [[daysAgo % 2 ? 7 : 0, 'breakfast'], [1, 'breakfast'],
      [daysAgo % 3 ? 2 : 9, 'lunch'], [5, 'dinner'], [3, 'snack'], [8, 'snack'], [6, 'snack']];
    dayEntries.forEach(([index, meal], position) => { const food = FOOD_CATALOG[index]; if (food) logs.push(makeLog(food, date, meal, position)); });
  }
  return logs;
}
export function createDemoWeights(today: string = localDate()): WeightLog[] {
  return Array.from({ length: 90 }, (_, index) => {
    const date = shiftDate(today, index - 89);
    const wave = Math.sin(index * 1.7) * 0.12 + Math.sin(index * 0.3) * 0.16;
    return { id: `demo-weight-${date}`, date, weight: index === 89 ? 72.4 : Math.round((75.6 - index * 0.036 + wave) * 10) / 10 };
  });
}
