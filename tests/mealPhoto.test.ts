import { describe, expect, it } from 'vitest';
import { hasInlineMealPhoto, inlinePhotoBase64, mealPhotoResize, orphanedPhotoIds } from '../shared/mealPhoto';
import type { Food } from '../shared/types';

const food = (extra: Partial<Food>): Food => ({ id: 'x', name: 'Dal', serving: '1 bowl', source: 'ai_scan', macros: { calories: 100, protein: 5, carbs: 10, fat: 2 }, ...extra });

describe('meal photo compression target', () => {
  it('shrinks the longest side to 1280 and keeps the ratio', () => {
    expect(mealPhotoResize(4032, 3024)).toEqual({ width: 1280, height: 960 });
    expect(mealPhotoResize(3024, 4032)).toEqual({ width: 960, height: 1280 });
  });
  it('leaves small photos alone', () => {
    expect(mealPhotoResize(1200, 900)).toBeNull();
    expect(mealPhotoResize(0, 900)).toBeNull();
  });
});

describe('meal photo references', () => {
  it('detects inline jpeg photos only', () => {
    expect(inlinePhotoBase64('data:image/jpeg;base64,abcd')).toBe('abcd');
    expect(inlinePhotoBase64('https://example.com/a.jpg')).toBeNull();
    expect(hasInlineMealPhoto({ logs: [food({ image: 'data:image/jpeg;base64,abcd' })], foodHistory: [], savedFoods: [] })).toBe(true);
  });
  it('finds photos no longer referenced anywhere', () => {
    const before = { logs: [food({ photoId: 'p1' }), food({ photoId: 'p2' })], foodHistory: [food({ photoId: 'p2' })], savedFoods: [] };
    const after = { logs: [food({ photoId: 'p2' })], foodHistory: [], savedFoods: [{ foods: [food({ photoId: 'p2' })] }] };
    expect(orphanedPhotoIds(before, after)).toEqual(['p1']);
  });
});
