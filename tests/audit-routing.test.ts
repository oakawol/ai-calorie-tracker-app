import { expect, it } from 'vitest';
import { diaryDateFor, diaryDayWindow } from '../shared/appSettingsLogic';

it('keeps diary dates and adjacent health windows aligned across daylight saving changes', () => {
  const previousZone = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    expect(diaryDateFor(new Date(2026, 2, 8, 4, 15), 4)).toBe('2026-03-08');
    expect(diaryDateFor(new Date(2026, 10, 1, 3, 45), 4)).toBe('2026-10-31');
    expect(diaryDateFor(new Date('2026-11-01T01:15:00-05:00'), 2)).toBe('2026-10-31');

    const spring = diaryDayWindow('2026-03-08', 2);
    expect(spring.start.getHours()).toBe(3);
    expect(spring.end).toEqual(diaryDayWindow('2026-03-09', 2).start);
    expect(diaryDateFor(spring.start, 2)).toBe('2026-03-08');
    expect(diaryDateFor(spring.end, 2)).toBe('2026-03-09');
  } finally {
    if (previousZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousZone;
  }
});
