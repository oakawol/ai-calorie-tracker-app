import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { calendarDayNumber, shiftDate, weekDates } from '../shared/dates';
import { buildWeightChart } from '../shared/weightChart';
import { weightValueKg } from '../shared/appSettingsLogic';

const progress = readFileSync('client/screens/ProgressScreen.tsx', 'utf8');

describe('Premium progress viewport and performance', () => {
  it('keeps chart target/latest labels native and range controls accessible', () => {
    expect(progress).toContain('Latest {chart.data.at(-1)!.weight.toFixed(1)} {weightUnit}');
    expect(progress).toContain('Target {formatWeightKg(n.profile.targetWeight, unitSystem)}');
    expect(progress).not.toMatch(/<SvgText[^>]+>\s*(?:Target|\{formatWeightKg\(current)/);
    expect(progress).toContain('accessibilityState={{ selected: range === days }}');
    expect(progress).toContain('minHeight: 44');
    expect(progress).toContain('justifyContent: sameChartDay ? \'center\' : \'space-between\'');
    expect(progress).toContain('!sameChartDay && <Text');
    const single = buildWeightChart([{ date: '2026-12-21', weight: weightValueKg(68, 'imperial') }], weightValueKg(64, 'imperial'));
    expect(single.data[0]?.date).toBe(single.data.at(-1)?.date);
    expect(single.data.at(-1)?.weight.toFixed(1)).toBe('149.9');
    expect(single.points).toHaveLength(1);
  });

  it('uses one finite chart animation rather than a permanently running decorative aura', () => {
    expect(progress).not.toContain('Animated.loop');
    expect(progress).not.toContain('ProgressBreathingAura');
    expect(progress).toContain('progress.value = withTiming(1, { duration: 420');
    expect(progress).toContain('return () => cancelAnimation(progress)');
  });

  it('preserves week boundaries but computes the start once rather than per diary entry', () => {
    for (const date of ['2026-01-01', '2024-03-01', '2026-12-21']) {
      const days = weekDates(date);
      expect(days).toHaveLength(7);
      expect(days[0]).toBe(shiftDate(date, -6));
      expect(days.at(-1)).toBe(date);
    }
    expect(progress).toContain('const weekStart = weekDays[0]!');
    expect(progress).toContain('log.date >= weekStart && log.date <= today');
    expect(progress).not.toContain('log.date >= shiftDate(today, -6)');
    expect(progress).toContain('entriesByDate: logsByDate');
    expect(progress).toContain('const logsByDate = useMemo(');
  });

  it('rejects malformed saved dates before formatting them', () => {
    for (const bad of ['2026-12-00', '2026-02-29', '2026-12-99', '2026-1-01', '2025-13-01']) {
      expect(() => calendarDayNumber(bad)).toThrow();
    }
    expect(progress).toContain('try { calendarDayNumber(item.date); return true; } catch { return false; }');
  });

  it('rechecks the photo owner after each asynchronous preparation and before saving', () => {
    const save = progress.slice(progress.indexOf('const saveOneProgressPhoto ='), progress.indexOf('const saveProgressPhotos ='));
    expect(save).toMatch(/await preparePhotoBase64\(uri, undefined, undefined, 1080\);\s*assertOwner\(\);/);
    expect(save).toMatch(/await preparePhotoBase64\(uri, undefined, undefined, 720\);\s*assertOwner\(\);\s*photoId = await n.uploadMealPhoto/);
    expect(save).toMatch(/assertOwner\(\);\s*await n.addProgressPhoto/);
    expect(progress).toContain('if (refreshingRef.current) return;');
    expect(progress).toContain('if (!focused || !appActive) return;');
    expect(progress).toContain('void loadSteps();');
    expect(progress).toContain('if (!appActive) return undefined;');
  });
});
