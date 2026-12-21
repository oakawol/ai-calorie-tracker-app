import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { weightValueKg } from '../shared/appSettingsLogic';
import { healthConnectMealExtras } from '../shared/healthConnectMeal';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import type { FoodLog } from '../shared/types';
import { buildWidgetSnapshot } from '../shared/widgetData';
import { computeDailyQuests } from '../src/utils/dailyQuests';

const source = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');
const log = (patch: Partial<FoodLog>): FoodLog => ({
  id: '1', name: 'Dal', serving: '1 bowl', source: 'manual', date: '2026-12-21',
  meal: 'lunch', createdAt: '2026-12-21T08:00:00.000Z',
  macros: { calories: 200, protein: 10, carbs: 20, fat: 5 },
  ...patch,
});
const snapshotFor = (calories: number, protein: number, fiber: number) => buildWidgetSnapshot({
  logs: [log({ macros: { calories, protein, carbs: 20, fat: 5 }, fiber })],
  goals: { ...DEFAULT_GOALS, calories: 1873, protein: 110, fiber: 30 },
  profile: DEFAULT_PROFILE,
  date: '2026-12-21',
});

describe('round30 main', () => {
  it('widget shown zero reads done and never zero left or zero over', () => {
    const justBelow = snapshotFor(1872.6, 109.96, 29.96);
    expect(justBelow.caloriesLeft).toBe(0);
    expect(justBelow.caloriesState).toBe('DONE');
    expect(justBelow.proteinLeft).toBe(0);
    expect(justBelow.proteinState).toBe('DONE');
    expect(justBelow.fiberValue).toBe(0);
    expect(justBelow.fiberState).toBe('DONE');

    const justAbove = snapshotFor(1873.4, 110.04, 30.04);
    expect(justAbove.caloriesLeft).toBe(0);
    expect(justAbove.caloriesState).toBe('DONE');
    expect(justAbove.proteinLeft).toBe(0);
    expect(justAbove.proteinState).toBe('DONE');
    expect(justAbove.fiberValue).toBe(0);
    expect(justAbove.fiberState).toBe('DONE');

    expect(snapshotFor(1872.4, 100, 20).caloriesState).toBe('LEFT');
    expect(snapshotFor(1872.4, 100, 20).caloriesLeft).toBe(1);
    expect(snapshotFor(1873.6, 100, 20).caloriesState).toBe('OVER');
    expect(snapshotFor(1873.6, 100, 20).caloriesLeft).toBe(1);

    const kotlin = source('plugins/widget/android/OakawolWidgetProvider.kt');
    const swift = source('plugins/widget/ios/OakawolWidget.swift');
    expect(kotlin).toContain('caloriesLeft.roundToInt() == 0 -> "DONE"');
    expect(kotlin).toContain('trim(proteinLeft) == "0.0" -> "DONE"');
    expect(kotlin).toContain('trim(fiberLeft) == "0.0" -> "DONE"');
    expect(swift).toContain('var caloriesDisplayState: String');
    expect(swift).toContain('if Int(caloriesLeft.rounded()) == 0 { return "DONE" }');
    expect(swift).toContain('if (proteinLeft * 10).rounded() == 0 { return "DONE" }');
    expect(swift).toContain('if (fiberValue * 10).rounded() == 0 { return "DONE" }');
  });

  it('Android widget rings use real fraction ditto iOS and ship in new APK', () => {
    const kotlin = source('plugins/widget/android/OakawolWidgetProvider.kt');
    const layout = source('plugins/widget/android/oakawol_widget.xml');
    const swift = source('plugins/widget/ios/OakawolWidget.swift');
    expect(kotlin).toContain('Android ditto iOS ring fraction: eaten over goal, clamped');
    expect(kotlin).toContain('fun ringFraction(eatenKey: String, goal: Double): Double');
    expect(kotlin).toContain('ringFraction("caloriesEaten", caloriesGoal)');
    expect(kotlin).toContain('ringFraction("proteinEaten", proteinGoal)');
    expect(kotlin).toContain('if (fiberKnown) ringFraction("fiberEaten", fiberGoal) else 0.0');
    expect(kotlin).toContain('coerceAtLeast(0.015) * 360.0');
    expect(kotlin).toContain('canvas.drawArc(bounds, -90f, sweep, false, arcPaint)');
    expect(kotlin).toContain('new\n    // APK, never in an OTA update');
    expect(layout).toContain('widget_ring_calories_image');
    expect(layout).toContain('widget_ring_protein_image');
    expect(layout).toContain('widget_ring_fiber_image');
    expect(layout).toContain('Calories ring');
    expect(layout).not.toContain('src="@drawable/oakawol_ring_blue"');
    expect(swift).toContain('max(0.015, min(1, fraction))');
    expect(swift).toContain('fraction: fraction(snap.caloriesEaten, snap.caloriesGoal)');
    expect(swift).toContain('fraction: fraction(snap.proteinEaten, snap.proteinGoal)');
    expect(swift).toContain('fraction: snap.fiberKnown == false ? 0 : fraction(snap.fiberEaten, snap.fiberGoal)');
  });

  it('Progress imperial chart weight converts once only', () => {
    const shownLb = weightValueKg(68, 'imperial');
    expect(shownLb.toFixed(1)).toBe('149.9');
    expect(weightValueKg(shownLb, 'imperial').toFixed(1)).toBe('330.5');
    const progress = source('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('Chart weights are converted once here into the shown unit.');
    expect(progress).toContain("['Latest in range', chart.data.length ? `${chart.data.at(-1)!.weight.toFixed(1)} ${weightUnit}` : 'Unknown', C.orange]");
    expect(progress).not.toContain('formatWeightKg(chart.data.at(-1)!.weight, unitSystem)');
  });

  it('Health Connect unknown saturated fat and trans fat never export', () => {
    const unknown = healthConnectMealExtras(log({
      fiber: 5, saturatedFat: 1.5, transFat: 0.1,
      missingNutrients: ['saturated fat', 'trans fat'],
    }));
    expect(unknown.dietaryFiber).toEqual({ value: 5, unit: 'grams' });
    expect(unknown.saturatedFat).toBeUndefined();
    expect(unknown.transFat).toBeUndefined();

    for (const missingNutrients of [
      ['saturatedFat', 'transFat'],
      ['saturated_fat_g', 'trans_fat_g'],
      ['Saturated Fat', 'Trans Fat'],
    ]) {
      const extras = healthConnectMealExtras(log({
        saturatedFat: 1.5, transFat: 0.1, missingNutrients,
      }));
      expect(extras.saturatedFat).toBeUndefined();
      expect(extras.transFat).toBeUndefined();
    }

    const known = healthConnectMealExtras(log({ saturatedFat: 1.5, transFat: 0.1 }));
    expect(known.saturatedFat).toEqual({ value: 1.5, unit: 'grams' });
    expect(known.transFat).toEqual({ value: 0.1, unit: 'grams' });
  });

  it('hydration quest floor percent shows at least', () => {
    const floor = computeDailyQuests({
      calories: 1000, calorieGoal: 2000, protein: 50, proteinGoal: 100,
      waterMl: 500, waterGoalMl: 2000, waterIsFloor: true, mealsLogged: 1,
    }).quests.find(quest => quest.id === 'hydration');
    expect(floor?.progress).toBe(0.25);
    expect(floor?.progressIsFloor).toBe(true);
    expect(floor?.detail).toContain('≥500');

    const done = computeDailyQuests({
      calories: 1000, calorieGoal: 2000, protein: 50, proteinGoal: 100,
      waterMl: 2000, waterGoalMl: 2000, waterIsFloor: true, mealsLogged: 1,
    }).quests.find(quest => quest.id === 'hydration');
    expect(done?.completed).toBe(true);
    expect(done?.progressIsFloor).toBe(false);

    const exact = computeDailyQuests({
      calories: 1000, calorieGoal: 2000, protein: 50, proteinGoal: 100,
      waterMl: 500, waterGoalMl: 2000, mealsLogged: 1,
    }).quests.find(quest => quest.id === 'hydration');
    expect(exact?.progressIsFloor).toBe(false);

    const garden = source('client/PixelGardenCard.tsx');
    expect(garden).toContain("`${activeQuest.progressIsFloor ? '≥' : ''}${Math.round(activeQuest.progress * 100)}%`");
  });

  it('preview unknown list uses typed trans fat and added sugar', () => {
    const screen = source('client/screens/LogScreen.tsx');
    expect(screen).toContain('Preview unknown list must use the typed trans fat and added');
    expect(screen).toContain('const previewTransFat = food && scaled && baseExtras.transFat !== undefined');
    expect(screen).toContain('const previewAddedSugar = food && scaled && baseExtras.addedSugar !== undefined');
    expect(screen).toContain('missingNutrientsAfterEdit(food, baseExtras.fiber, baseExtras.sugar, previewSaturatedFat, baseExtras.sodiumMg, previewTransFat, previewAddedSugar)');
    expect(screen).not.toContain('missingNutrientsAfterEdit(food, baseExtras.fiber, baseExtras.sugar, previewSaturatedFat, baseExtras.sodiumMg)\n');
    expect(screen).toContain("macroInputs.trans ? ', trans fat ' + macroInputs.trans + ' g' : ', trans fat unknown'");
    expect(screen).toContain("macroInputs.added ? ', added sugar ' + macroInputs.added + ' g' : ', added sugar unknown'");
    expect(screen).toContain('Unknown: {[...canonicalMissingNutrients(displayMissingNutrients)].join');
  });

  it('new widget and quest words are plain English with no long dashes', () => {
    for (const path of [
      'plugins/widget/android/OakawolWidgetProvider.kt',
      'plugins/widget/android/oakawol_widget.xml',
      'plugins/widget/ios/OakawolWidget.swift',
      'client/PixelGardenCard.tsx',
    ]) {
      expect(source(path)).not.toContain('—');
      expect(source(path)).not.toContain('–');
    }
  });
});
