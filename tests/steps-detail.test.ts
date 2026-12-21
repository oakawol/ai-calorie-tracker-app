import { describe, expect, it } from 'vitest';
import {
  bucketSkeleton, deriveWalkingSessions, fillZeroStepBuckets, intervalValueForWindow, mergeBucketValues,
  paceMinPerKm, stepsRangeWindow, sumNullable, visibleStepsSnapshot,
} from '../shared/stepsDetail';

const at = (hour: number, min = 0) => new Date(2026, 11, 15, hour, min).getTime();

describe('steps render scope', () => {
  it('hides mounted steps after switching accounts, signing out, or rolling over the local date', () => {
    const saved = { owner: 'old', date: '2026-12-15', steps: 12345, note: 'From Apple Health today.' };
    expect(visibleStepsSnapshot(saved, 'old', '2026-12-15')).toBe(saved);
    expect(visibleStepsSnapshot(saved, 'new', '2026-12-15')).toBeNull();
    expect(visibleStepsSnapshot(saved, undefined, '2026-12-15')).toBeNull();
    expect(visibleStepsSnapshot(saved, 'old', '2026-12-16')).toBeNull();
    expect(visibleStepsSnapshot({ ...saved, owner: undefined, steps: 0 }, undefined, '2026-12-15')?.steps).toBe(0);
  });
});

describe('steps range windows and buckets', () => {
  it('builds hourly buckets for today and daily buckets for week and month', () => {
    const now = new Date(2026, 11, 15, 14, 30);
    const day = stepsRangeWindow('day', now);
    expect(bucketSkeleton(day)).toHaveLength(24);
    expect(day.start.getHours()).toBe(0);
    expect(bucketSkeleton(stepsRangeWindow('week', now))).toHaveLength(7);
    const month = stepsRangeWindow('month', now);
    expect(bucketSkeleton(month)).toHaveLength(30);
    expect(month.start.getDate()).toBe(16); // Nov 16, so the range stays inside 30 days
    expect(month.start.getMonth()).toBe(10);
  });

  it('fills missing buckets with zero only when the provider returned data', () => {
    const skeleton = bucketSkeleton(stepsRangeWindow('day', new Date(2026, 11, 15, 14, 30)));
    const merged = mergeBucketValues(skeleton, [
      { start: at(9), value: 1200 },
      { start: at(9, 30), value: 300 },
      { start: at(18), value: 800 },
    ]);
    expect(merged[9]).toBe(1500);
    expect(merged[10]).toBe(0);
    expect(sumNullable(merged)).toBe(2300);
    // Nothing returned at all: unavailable, not a flat zero graph.
    expect(mergeBucketValues(skeleton, [])).toEqual(skeleton.map(() => null));
    // Provider period bucket starting before the window still lands by overlap.
    const week = bucketSkeleton(stepsRangeWindow('week', new Date(2026, 11, 15, 14, 30)));
    const aligned = mergeBucketValues(week, [{
      start: new Date(2026, 11, 8).getTime(),
      end: new Date(2026, 11, 10).getTime(),
      value: 477,
    }]);
    expect(sumNullable(aligned)).toBe(477);
    expect(sumNullable([null, null])).toBeNull();
  });
});

describe('derived walking sessions', () => {
  it('groups contiguous step records and labels them derived', () => {
    const sessions = deriveWalkingSessions([
      { start: at(7, 0), end: at(7, 10), count: 950, source: 'iPhone' },
      { start: at(7, 13), end: at(7, 25), count: 1150, source: 'iPhone' },
      { start: at(9, 0), end: at(9, 2), count: 60, source: 'iPhone' },
    ], {
      distanceRecords: [{ start: at(7, 0), end: at(7, 25), value: 1600, source: 'iPhone' }],
      energyRecords: [{ start: at(7, 0), end: at(7, 25), value: 80, source: 'iPhone' }],
    });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.kind).toBe('derived');
    expect(sessions[0]?.label).toContain('derived');
    expect(sessions[0]?.steps).toBe(2100);
    expect(sessions[0]?.durationMinutes).toBe(25);
    expect(sessions[0]?.distanceMeters).toBeCloseTo(1600);
    expect(sessions[0]?.activeCalories).toBeCloseTo(80);
    expect(sessions[0]?.paceMinPerKm).toBeCloseTo(15.625);
    expect(sessions[0]?.source).toBe('iPhone');
  });

  it('never invents a session from sparse or slow records', () => {
    expect(deriveWalkingSessions([
      { start: at(8, 0), end: at(8, 60), count: 900, source: 'iPhone' }, // 15 steps/min all hour
    ])).toEqual([]);
    expect(deriveWalkingSessions([
      { start: at(8, 0), end: at(8, 2), count: 220, source: 'iPhone' }, // too short
    ])).toEqual([]);
    expect(deriveWalkingSessions([])).toEqual([]);
  });

  it('does not double count the same walk from two sources', () => {
    const sessions = deriveWalkingSessions([
      { start: at(7, 0), end: at(7, 20), count: 1900, source: 'iPhone' },
      { start: at(7, 1), end: at(7, 21), count: 2000, source: 'Watch' },
    ]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.source).toBe('Watch');
    expect(sessions[0]?.steps).toBe(2000);
    expect(sessions[0]?.distanceMeters).toBeNull();
    expect(sessions[0]?.paceMinPerKm).toBeNull();
  });

  it('drops derived sessions already covered by a real workout', () => {
    const sessions = deriveWalkingSessions([
      { start: at(7, 0), end: at(7, 20), count: 1900, source: 'iPhone' },
      { start: at(18, 0), end: at(18, 15), count: 1400, source: 'iPhone' },
    ], { excludeWindows: [{ start: at(6, 58), end: at(7, 22) }] });
    expect(sessions).toHaveLength(1);
    expect(new Date(sessions[0]?.start ?? '').getHours()).toBe(18);
  });

  it('prorates overlapping interval values without double counting sources', () => {
    const value = intervalValueForWindow([
      { start: at(7, 0), end: at(7, 20), value: 1400, source: 'iPhone' },
      { start: at(7, 0), end: at(7, 20), value: 1500, source: 'Watch' },
    ], at(7, 10), at(7, 20), 'iPhone');
    expect(value).toBeCloseTo(700);
    expect(intervalValueForWindow([], at(7), at(8))).toBeNull();
    expect(paceMinPerKm(30, 0)).toBeNull();
    expect(paceMinPerKm(30, 3000)).toBe(10);
  });
});

describe('android steps fallback', () => {
  it('groups by real origin and only fills zero buckets', () => {
    const skeleton = bucketSkeleton(stepsRangeWindow('day', new Date(2026, 11, 15, 14, 30)));
    const records = [
      { start: at(9), end: at(10), count: 1000, source: 'Connected app', origin: 'com.example.one' },
      { start: at(9), end: at(10), count: 900, source: 'Connected app', origin: 'com.example.two' },
      { start: at(10), end: at(11), count: 2000, source: 'Connected app', origin: 'com.example.one' },
    ];
    const buckets = skeleton.map(() => 0);
    buckets[10] = 1200;
    const filled = fillZeroStepBuckets(buckets, skeleton, records);
    expect(filled[9]).toBe(1000);
    expect(filled[10]).toBe(1200);
  });
});
