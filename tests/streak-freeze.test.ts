import { describe, expect, it } from 'vitest';
import { calculateStreak } from '../shared/algorithms';

const real = (date: string) => ({ date, createdAt: `${date}T12:00:00` });

describe('real logging streak and freezes', () => {
  it('does not let backfill create a two day streak', () => {
    const result = calculateStreak([
      real('2026-12-13'),
      { date: '2026-12-12', createdAt: '2026-12-13T12:00:00' },
    ], '2026-12-13');
    expect(result.current).toBe(1);
    expect(result.longest).toBe(1);
  });

  it('earns a freeze at five days and auto uses it for one missed day', () => {
    const logs = ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'].map(real);
    expect(calculateStreak(logs, '2026-12-12')).toMatchObject({ current: 5, freezes: 1, nextFreezeIn: 5 });
    const protectedResult = calculateStreak([...logs, real('2026-12-14')], '2026-12-14');
    expect(protectedResult).toMatchObject({ current: 6, freezes: 0, freezesUsed: 1, protectedDates: ['2026-12-13'] });
  });

  it('resets when a missed day has no freeze', () => {
    const result = calculateStreak([real('2026-12-10'), real('2026-12-12')], '2026-12-12');
    expect(result.current).toBe(1);
    expect(result.longest).toBe(1);
  });

  it('keeps yesterday chain while today is pending', () => {
    const result = calculateStreak([real('2026-12-11'), real('2026-12-12')], '2026-12-13');
    expect(result.current).toBe(2);
  });
});
