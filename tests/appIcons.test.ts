import { describe, expect, it } from 'vitest';
import { APP_ICON_SLUGS, festivalForDate } from '../src/data/appIcons';
describe('festival app icons', () => {
  it('has 32 icons and no birthday', () => {
    expect(APP_ICON_SLUGS).toHaveLength(32);
    expect(APP_ICON_SLUGS).not.toContain('birthday');
  });
  it('rotates the January harvest cluster', () => {
    expect(festivalForDate('2026-01-13')?.slug).toBe('lohri');
    expect(festivalForDate('2026-01-14')?.slug).toBe('makar-sankranti');
    expect(festivalForDate('2026-01-15')?.slug).toBe('pongal');
  });
  it('lets exact festivals interrupt Ramadan and Navratri', () => {
    expect(festivalForDate('2026-03-04')?.slug).toBe('holi');
    expect(festivalForDate('2026-10-20')?.slug).toBe('dussehra');
  });
  it('returns null outside festival windows', () => {
    expect(festivalForDate('2026-06-15')).toBeNull();
  });
});
