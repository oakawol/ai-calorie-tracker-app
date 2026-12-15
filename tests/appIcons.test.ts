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
    // Owner duration rule
    expect(festivalForDate('2026-12-29')).toBeNull();
    expect(festivalForDate('2026-12-30')?.slug).toBe('new-year');
    expect(festivalForDate('2027-01-02')?.slug).toBe('new-year');
    expect(festivalForDate('2027-01-03')).toBeNull();
    expect(festivalForDate('2026-09-14')?.slug).toBe('ganesh-chaturthi');
    expect(festivalForDate('2026-09-26')?.slug).toBe('ganesh-chaturthi');
    expect(festivalForDate('2026-09-27')).toBeNull();
    expect(festivalForDate('2026-10-11')?.slug).toBe('navratri');
    expect(festivalForDate('2026-10-19')?.slug).toBe('durga-puja');
    expect(festivalForDate('2026-02-19')?.slug).toBe('ramadan');
    expect(festivalForDate('2026-02-13')).toBeNull();
    expect(festivalForDate('2026-01-25')).toBeNull();
    expect(festivalForDate('2026-01-26')?.slug).toBe('republic-day');
  });
});
