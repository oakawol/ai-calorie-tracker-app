import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { buildChatContext } from '../shared/chatContext';
import { chatClockLabel, chatTimeLabel } from '../shared/dates';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import {
  bucketSkeleton, deriveWalkingSessions, fillZeroStepBuckets, intervalValueForWindow,
  mergeBucketValues, stepsRangeWindow,
} from '../shared/stepsDetail';

const read = (path: string) => readFileSync(path, 'utf8');
const at = (hour: number, minute = 0) => new Date(2026, 11, 15, hour, minute).getTime();

describe('audit round 9 coach context grouping', () => {
  it('keeps exact meal recent water sleep and weight output from grouped maps', () => {
    const context = buildChatContext({
      today: '2026-12-21',
      now: new Date(2026, 11, 21, 12, 30),
      profile: { ...DEFAULT_PROFILE, displayName: 'Aviral', weight: 70 },
      goals: { ...DEFAULT_GOALS, calories: 2000, protein: 120, fiber: 30, waterMl: 3000 },
      logs: [
        { id: 'old', date: '2025-01-01', meal: 'lunch', name: 'Old food', serving: '1 plate', source: 'manual', createdAt: '', macros: { calories: 999, protein: 99, carbs: 99, fat: 99 }, waterMl: 999 },
        { id: 'today-lunch', date: '2026-12-21', meal: 'lunch', name: 'Dal', serving: '1 bowl', source: 'manual', createdAt: '', macros: { calories: 300, protein: 15, carbs: 40, fat: 8 }, waterMl: 100.5 },
        { id: 'recent', date: '2026-12-20', meal: 'dinner', name: 'Khichdi', serving: '1 bowl', source: 'manual', createdAt: '', macros: { calories: 500, protein: 18, carbs: 80, fat: 12 }, waterMl: 49.5 },
        { id: 'today-breakfast-1', date: '2026-12-21', meal: 'breakfast', name: 'Poha', serving: '1 plate', source: 'manual', createdAt: '', macros: { calories: 250, protein: 6, carbs: 45, fat: 7 } },
        { id: 'today-breakfast-2', date: '2026-12-21', meal: 'breakfast', name: 'Milk', serving: '1 glass', source: 'manual', createdAt: '', macros: { calories: 120, protein: 6, carbs: 12, fat: 5 }, waterMl: 200 },
      ],
      waterLogs: [
        { id: 'water-old', date: '2025-01-01', amountMl: 999, createdAt: '' },
        { id: 'water-recent-1', date: '2026-12-20', amountMl: 100.5, createdAt: '' },
        { id: 'water-today', date: '2026-12-21', amountMl: 500, createdAt: '' },
        { id: 'water-recent-2', date: '2026-12-20', amountMl: 200.5, createdAt: '' },
      ],
      weights: [
        { id: 'weight-recent-1', date: '2026-12-20', weight: 70 },
        { id: 'weight-recent-2', date: '2026-12-20', weight: 69.5 },
        { id: 'weight-today', date: '2026-12-21', weight: 69.2 },
      ],
      sleepLogs: [
        { id: 'sleep-recent-1', date: '2026-12-20', hours: 6 },
        { id: 'sleep-recent-2', date: '2026-12-20', hours: 9 },
      ],
      streak: { current: 3, longest: 8, freezes: 1, freezesUsed: 0, nextFreezeIn: 4, protectedDates: [] },
      steps: 7000,
      sleepHours: 7,
      fiberG: 12,
    });
    expect(context).toContain('breakfast: 370 kcal, protein 12 g, carbs 57 g, fat 12 g. Foods: Poha (1 plate, 250 kcal, protein 6 g, carbs 45 g, fat 7 g); Milk (1 glass, 120 kcal, protein 6 g, carbs 12 g, fat 5 g).');
    expect(context).toContain('lunch: 300 kcal, protein 15 g, carbs 40 g, fat 8 g. Foods: Dal (1 bowl, 300 kcal, protein 15 g, carbs 40 g, fat 8 g).');
    expect(context.indexOf('breakfast:')).toBeLessThan(context.indexOf('lunch:'));
    expect(context).toContain('Today water: at least 801 ml of 3000 ml including known food water. Some food water is unknown, so the real total can be higher.');
    expect(context).toContain('2026-12-20: 500 kcal, protein 18 g, carbs 80 g, fat 12 g from 1 foods, water 351 ml, sleep 6h, weight 69.5 kg');
    expect(context).not.toContain('Old food');
  });
});

describe('audit round 9 chat time label cache', () => {
  it('labels clock today yesterday and older days exactly', () => {
    const now = new Date(2031, 4, 6, 12, 0);
    const todayStamp = new Date(2031, 4, 6, 9, 5, 10).getTime();
    const expectedClock = new Date(todayStamp).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase().replace(/\s+/g, ' ');
    expect(chatClockLabel(todayStamp)).toBe(expectedClock);
    expect(chatClockLabel(todayStamp + 40000)).toBe(expectedClock);
    expect(chatTimeLabel(todayStamp, now)).toBe(expectedClock);
    expect(chatTimeLabel(new Date(2031, 4, 5, 23, 30).getTime(), now)).toBe('Yesterday');
    const older = new Date(2031, 3, 28, 9, 0);
    expect(chatTimeLabel(older.getTime(), now)).toBe(
      older.toLocaleDateString([], { day: 'numeric', month: 'short' }),
    );
    expect(chatClockLabel(Number.NaN)).toBe(new Date(Number.NaN).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
    expect(chatTimeLabel(Number.NaN, now)).toBe(new Date(Number.NaN).toLocaleDateString([], { day: 'numeric', month: 'short' }));
  });

  it('formats once per minute and never serves a stale yesterday', () => {
    const stamp = new Date(2032, 0, 9, 8, 15, 5).getTime();
    expect(chatTimeLabel(stamp, new Date(2032, 0, 10, 12))).toBe('Yesterday');
    const spy = vi.spyOn(Date.prototype, 'toLocaleTimeString');
    const clock = chatClockLabel(stamp);
    const callsAfterFirst = spy.mock.calls.length;
    expect(chatClockLabel(stamp + 30000)).toBe(clock);
    expect(spy.mock.calls.length).toBe(callsAfterFirst);
    spy.mockRestore();
    expect(chatTimeLabel(stamp, new Date(2032, 0, 11, 12))).not.toBe('Yesterday');
    expect(chatTimeLabel(stamp, new Date(2032, 0, 9, 12))).toBe(clock);
  });

  it('caps the cache and both chat screens use the shared labels', () => {
    const base = new Date(2040, 0, 1, 0, 0).getTime();
    const first = chatClockLabel(base);
    for (let index = 1; index <= 600; index += 1) chatClockLabel(base + index * 60000);
    expect(chatClockLabel(base)).toBe(first);
    const dates = read('shared/dates.ts');
    expect(dates).toContain('new Array<string | undefined>(1440)');
    expect(dates).toContain('new Array<string | undefined>(372)');
    expect(dates).toContain('new Intl.DateTimeFormat');
    expect(read('client/screens/RoomChatScreen.tsx')).toContain('return chatTimeLabel(at);');
    expect(read('client/screens/AiChatScreen.tsx')).toContain('return chatClockLabel(at);');
    expect(read('client/screens/AiChatScreen.tsx')).toContain('return chatTimeLabel(at);');
  });
});

describe('audit round 9 steps detail search', () => {
  it('merges shuffled bucket values and period overlap exactly', () => {
    const skeleton = bucketSkeleton(stepsRangeWindow('day', new Date(2026, 11, 15, 14, 30)));
    const merged = mergeBucketValues(skeleton, [
      { start: at(18), value: 800 },
      { start: at(9, 30), value: 300 },
      { start: at(9), value: null },
      { start: at(9), value: -5 },
      { start: at(9), value: 1200 },
    ]);
    expect(merged[9]).toBe(1500);
    expect(merged[18]).toBe(800);
    expect(merged[10]).toBe(0);
    expect(mergeBucketValues(skeleton, [{ start: at(9), value: null }])).toEqual(skeleton.map(() => null));
    const week = bucketSkeleton(stepsRangeWindow('week', new Date(2026, 11, 15, 14, 30)));
    const aligned = mergeBucketValues(week, [{
      start: new Date(2026, 11, 8).getTime(),
      end: new Date(2026, 11, 10).getTime(),
      value: 477,
    }]);
    expect(aligned[0]).toBe(477);
    expect(aligned.slice(1)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('prorates overlapping records by exact source from a prepared sorted index', () => {
    const filler = Array.from({ length: 100 }, (_, index) => ({
      start: at(20) + index * 60000,
      end: at(20) + index * 60000 + 30000,
      value: 1,
      source: 'Other',
      origin: 'other',
    }));
    const records = [
      { start: at(7), end: at(8), value: 1000, source: 'Watch', origin: 'watch' },
      ...filler,
      { start: at(7, 30), end: at(8), value: 50, source: 'Phone label', origin: 'phone-origin' },
      { start: at(6), end: at(9), value: 300, source: 'Phone label', origin: 'phone-origin' },
    ];
    expect(intervalValueForWindow(records, at(7), at(8), 'Phone label')).toBeCloseTo(150);
    expect(intervalValueForWindow(records, at(7), at(8), 'phone-origin')).toBeCloseTo(150);
    expect(intervalValueForWindow(records, at(7), at(8))).toBeCloseTo(1000);
    records.push({ start: at(7), end: at(8), value: 30, source: 'Phone label', origin: 'phone-origin' });
    expect(intervalValueForWindow(records, at(7), at(8), 'Phone label')).toBeCloseTo(180);
  });

  it('fills only zero buckets from overlapping records by origin', () => {
    const skeleton = bucketSkeleton(stepsRangeWindow('day', new Date(2026, 11, 15, 14, 30)));
    const buckets = skeleton.map(() => 0);
    buckets[10] = 123;
    const filled = fillZeroStepBuckets(buckets, skeleton, [
      { start: at(9), end: at(10), count: 90, source: 'Connected app', origin: 'two' },
      { start: at(9), end: at(11), count: 300, source: 'Connected app', origin: 'one' },
    ]);
    expect(filled[9]).toBe(150);
    expect(filled[10]).toBe(123);
    expect(filled[11]).toBe(0);
  });

  it('excludes covered walks and prorates derived distance', () => {
    const filler = Array.from({ length: 100 }, (_, index) => ({
      start: at(21) + index * 60000,
      end: at(21) + index * 60000 + 30000,
      value: 1,
      source: 'iPhone',
    }));
    const sessions = deriveWalkingSessions([
      { start: at(18), end: at(18, 20), count: 1900, source: 'iPhone' },
      { start: at(7), end: at(7, 20), count: 1900, source: 'iPhone' },
    ], {
      distanceRecords: [
        ...filler,
        { start: at(17, 50), end: at(18, 30), value: 2000, source: 'iPhone' },
      ],
      excludeWindows: [{ start: at(6, 58), end: at(7, 22) }],
    });
    expect(sessions).toHaveLength(1);
    expect(new Date(sessions[0]?.start ?? '').getHours()).toBe(18);
    expect(sessions[0]?.distanceMeters).toBeCloseTo(1000);
  });
});
