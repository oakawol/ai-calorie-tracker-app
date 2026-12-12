import { describe, expect, it } from 'vitest';
import { applyCookingStyle } from '../src/utils/cookingModifiers';

describe('Cooking Oil / Ghee / Tadka Modifiers', () => {
  const base = { calories: 250, protein: 8, carbs: 30, fat: 10 };

  it('reduces calories and fat for less_oil', () => {
    const res = applyCookingStyle(base, 'less_oil');
    expect(res.calories).toBe(205);
    expect(res.fat).toBe(5);
    expect(res.protein).toBe(8);
  });

  it('keeps base macros unchanged for normal', () => {
    expect(applyCookingStyle(base, 'normal')).toEqual(base);
  });

  it('adds tadka and ghee calories/fat accurately', () => {
    expect(applyCookingStyle(base, 'rich_tadka')).toEqual({ calories: 320, protein: 8, carbs: 30, fat: 18 });
    expect(applyCookingStyle(base, 'ghee_topped')).toEqual({ calories: 340, protein: 8, carbs: 30, fat: 20 });
  });
});
