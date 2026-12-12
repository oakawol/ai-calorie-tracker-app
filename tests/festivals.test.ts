import { describe, expect, it } from 'vitest';
import {
  applyFestiveCalorieBoost,
  getFestivalForDate,
  INDIAN_FESTIVALS,
  VRAT_QUICK_FOODS,
} from '../src/data/indianFestivals';

describe('Indian Festivals & Fasting Calendar', () => {
  it('matches Janmashtami 2026 as a fasting day', () => {
    const festival = getFestivalForDate('2026-09-04');
    expect(festival).toBeDefined();
    expect(festival?.name).toBe('Janmashtami');
    expect(festival?.isFastingDay).toBe(true);
    expect(festival?.emoji).toBe('🦚');
  });

  it('matches Diwali 2026 as a feast day', () => {
    const festival = getFestivalForDate('2026-11-08');
    expect(festival).toBeDefined();
    expect(festival?.name).toBe('Diwali');
    expect(festival?.isFastingDay).toBe(false);
    expect(festival?.isFeastDay).toBe(true);
  });

  it('returns undefined for non-festival dates', () => {
    expect(getFestivalForDate('2026-01-05')).toBeUndefined();
  });

  it('covers 2025 through 2030', () => {
    const years = new Set(INDIAN_FESTIVALS.map((f) => f.date.slice(0, 4)));
    expect(years.has('2025')).toBe(true);
    expect(years.has('2026')).toBe(true);
    expect(years.has('2030')).toBe(true);
  });

  it('applies +20% calorie boost only when Festive Mode is active', () => {
    expect(applyFestiveCalorieBoost(2000, false)).toBe(2000);
    expect(applyFestiveCalorieBoost(2000, true)).toBe(2400);
  });

  it('includes vrat-friendly quick-log foods', () => {
    const names = VRAT_QUICK_FOODS.map((f) => f.name);
    expect(names).toContain('Sabudana Khichdi');
    expect(names).toContain('Roasted Makhana');
    expect(names).toContain('Kuttu Roti');
  });
});
