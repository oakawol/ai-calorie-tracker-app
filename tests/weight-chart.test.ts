import { describe, expect, it } from 'vitest';
import { buildWeightChart, WEIGHT_CHART } from '../shared/weightChart';

describe('weight chart', () => {
  it('uses one clear series with sensible scale and summary values', () => {
    const chart = buildWeightChart([
      { date: '2026-12-15', weight: 68 },
      { date: '2026-12-16', weight: 67 },
    ], 64);
    expect(chart.points).toHaveLength(2);
    expect(chart.points[0]!.x).toBe(WEIGHT_CHART.left);
    expect(chart.points[1]!.x).toBe(WEIGHT_CHART.right);
    expect(chart.min).toBeLessThan(64);
    expect(chart.max).toBeGreaterThan(68);
    expect(chart.change).toBe(-1);
    expect(chart.remaining).toBe(3);
    expect(chart.area).toContain('Z');
    expect(chart.ticks).toHaveLength(3);
  });

  it('centres a single entry and handles empty data', () => {
    const one = buildWeightChart([{ date: '2026-12-16', weight: 67 }], 64);
    expect(one.points[0]!.x).toBe((WEIGHT_CHART.left + WEIGHT_CHART.right) / 2);
    expect(one.change).toBeNull();
    const empty = buildWeightChart([], 64);
    expect(empty.points).toEqual([]);
    expect(empty.remaining).toBeNull();
  });

  it('drops invalid entries and never emits NaN geometry', () => {
    const chart = buildWeightChart([
      { date: '2026-12-15', weight: Number.NaN },
      { date: '2026-13-40', weight: 67 },
      { date: 'not-a-date', weight: 66 },
      { date: '2026-12-16', weight: 67 },
    ], Number.NaN);
    expect(chart.points).toHaveLength(1);
    expect(chart.line).not.toContain('NaN');
    expect(chart.ticks.every((tick) => Number.isFinite(tick.value) && Number.isFinite(tick.y))).toBe(true);
    expect(Number.isFinite(chart.targetY)).toBe(true);
  });
});
