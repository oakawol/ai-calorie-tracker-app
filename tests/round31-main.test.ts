import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { formatWaterPairMl, settingsSearchMatches } from '../shared/appSettingsLogic';
import { fastingGapForDate, fastingHoursToday, isZeroDrinkLog } from '../shared/fasting';
import { healthExtraNutrientValues } from '../shared/healthMealExport';
import { appleHealthWriteState, healthConnectPermissionState } from '../shared/healthStatus';
import { scaleIngredientEstimates } from '../shared/ingredientEstimate';
import { openAiContentText, openAiRanOutOfTokens } from '../shared/openAiContent';
import { journeyTargetError } from '../shared/profileTargets';
import type { FoodLog } from '../shared/types';
import { saturatedFatForCookingStyle } from '../src/utils/cookingModifiers';
import { computeDailyQuests } from '../src/utils/dailyQuests';
import { OPENAI_TEST_SUCCESS } from '../src/lib/scannerSettings';

const source = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');
const log = (patch: Partial<FoodLog>): FoodLog => ({
  id: '1', name: 'Dal', serving: '1 bowl', source: 'manual', date: '2026-12-20',
  meal: 'dinner', createdAt: '2026-12-20T20:00:00',
  macros: { calories: 400, protein: 15, carbs: 50, fat: 12 },
  ...patch,
});

describe('round31 main', () => {
  it('typed saturated fat wins over cooking style', () => {
    expect(saturatedFatForCookingStyle(3.5, 'ghee_topped', true)).toBe(3.5);
    expect(saturatedFatForCookingStyle(3.5, 'ghee_topped')).toBeUndefined();
    expect(saturatedFatForCookingStyle(0, 'rich_tadka', true)).toBe(0);
    const screen = source('client/screens/LogScreen.tsx');
    expect(screen).toContain('Typed saturated fat is the total as cooked. It wins over the');
    expect(screen).toContain('saturatedTyped,');
    expect(screen).toContain('(saturatedTyped || saturatedEdited) ? rawSaturatedFat');
  });

  it('zero drink does not break fasting and unknown zero still counts', () => {
    const dinner = log({});
    const coffee = log({
      id: '2', name: 'Black coffee', date: '2026-12-21', meal: 'breakfast',
      createdAt: '2026-12-21T07:00:00', serving: '1 cup (250 ml)', waterMl: 250,
      macros: { calories: 0, protein: 0, carbs: 0, fat: 0 },
    });
    const breakfast = log({
      id: '3', name: 'Poha', date: '2026-12-21', meal: 'breakfast',
      createdAt: '2026-12-21T09:00:00',
    });
    expect(isZeroDrinkLog(coffee)).toBe(true);
    expect(fastingHoursToday([dinner, coffee], '2026-12-21',
      Date.parse('2026-12-21T08:00:00')).hours).toBeCloseTo(12);
    expect(fastingGapForDate([dinner, coffee, breakfast], '2026-12-21')).toBeCloseTo(13);
    const mystery = log({
      id: '4', name: 'Mystery item', date: '2026-12-21',
      createdAt: '2026-12-21T07:30:00',
      macros: { calories: 0, protein: 0, carbs: 0, fat: 0 },
    });
    expect(isZeroDrinkLog(mystery)).toBe(false);
    expect(fastingHoursToday([dinner, mystery], '2026-12-21',
      Date.parse('2026-12-21T08:00:00')).hours).toBeCloseTo(0.5);
  });

  it('OpenAI photo content array and token room are handled', () => {
    expect(openAiContentText([{ type: 'text', text: '{"a":' },
      { type: 'output_text', text: '1}' }])).toBe('{"a":1}');
    expect(openAiContentText([{ type: 'image_url', text: 'no' }])).toBe('');
    expect(openAiContentText('plain')).toBe('plain');
    expect(openAiRanOutOfTokens({ finish_reason: 'length' })).toBe(true);
    const scanner = source('src/services/aiMealScanner.ts');
    expect(scanner).toContain('openAiContentText(message?.content)');
    expect(scanner).toContain('max_tokens: 2048');
    expect(scanner).toContain('ran out of room before finishing this photo scan');
  });

  it('health meal export parity keeps true zero extra and unknown missing', () => {
    const values = healthExtraNutrientValues(log({
      fiber: 0, sugar: 4, saturatedFat: 0, sodiumMg: 0,
      micronutrients: { iron_mg: 0, calcium_mg: 120 },
      missingNutrients: ['sugar'],
    }));
    const byType = new Map(values.map(value => [value.type, value.grams]));
    expect(byType.get('HKQuantityTypeIdentifierDietaryFiber')).toBe(0);
    expect(byType.get('HKQuantityTypeIdentifierDietaryFatSaturated')).toBe(0);
    expect(byType.get('HKQuantityTypeIdentifierDietarySodium')).toBe(0);
    expect(byType.get('HKQuantityTypeIdentifierDietaryIron')).toBe(0);
    expect(byType.get('HKQuantityTypeIdentifierDietaryCalcium')).toBeCloseTo(0.12);
    expect(byType.get('HKQuantityTypeIdentifierDietarySugar')).toBeUndefined();
    expect(byType.get('HKQuantityTypeIdentifierDietaryZinc')).toBeUndefined();
    const kit = source('src/services/healthKit.ts');
    expect(kit).toContain('healthExtraNutrientValues(log)');
    expect(kit).toContain('A known true zero extra writes zero below, same');
    expect(kit).toContain('no native config change and no new IPA or APK');
    expect(kit).toContain('normal OTA bucket');
    expect(source('shared/healthExport.ts')).toContain('Version 2 forces one re export');
  });

  it('health partial permission is plain and sync reads fresh', () => {
    const android = healthConnectPermissionState([
      { accessType: 'read', recordType: 'Steps' },
    ]);
    expect(android.partial).toBe(true);
    expect(android.message).toContain('partly connected');
    expect(android.message).toContain('meal saving');
    expect(android.message).toContain('Allowed parts still sync');
    const apple = appleHealthWriteState(['extra nutrient saving']);
    expect(apple.partial).toBe(true);
    expect(apple.message).toContain('Review permissions');
    const connect = source('src/services/healthConnect.ts');
    expect(connect).toContain('grantedPermissions(module, true)');
    expect(connect).toContain('Fresh permission read for status');
    const card = source('client/NativeIntegrationsCard.tsx');
    expect(card).toContain("'Partly connected'");
    expect(card).toContain('health.message');
    expect(card).toContain("AppState.addEventListener('change'");
    expect(source('src/store.tsx')).toContain('{ fresh: manual }');
    expect(source('src/store.tsx')).toContain('Health sync finished for allowed parts');
  });

  it('water pair rounding never hides the gap or a drink', () => {
    expect(formatWaterPairMl(2499, 2500, 'ml')).toBe('2.499 / 2.5 L');
    expect(formatWaterPairMl(2501, 2500, 'ml')).toBe('2.501 / 2.5 L');
    expect(formatWaterPairMl(10, 2500, 'ml')).toBe('0.01 / 2.5 L');
    expect(formatWaterPairMl(1250, 2500, 'ml')).toBe('1.3 / 2.5 L');
    expect(formatWaterPairMl(2499, 2500, 'floz')).not.toBe('84.5 / 84.5 fl oz');
    expect(formatWaterPairMl(0, 2500, 'ml')).toBe('0 / 2.5 L');
  });

  it('hydration quest follows fl oz setting', () => {
    const quest = computeDailyQuests({
      calories: 1000, calorieGoal: 2000, protein: 50, proteinGoal: 100,
      waterMl: 500, waterGoalMl: 2000, waterUnit: 'floz', mealsLogged: 1,
    }).quests.find(item => item.id === 'hydration');
    expect(quest?.detail).toContain('fl oz water');
    expect(quest?.detail).not.toContain('ml water');
    expect(source('client/screens/ProgressScreen.tsx')).toContain('waterUnit={waterUnit}');
  });

  it('profile targets reject clearly instead of silent clamp', () => {
    expect(journeyTargetError({ goal: 'lose', proteinG: 10 })).toContain('between 20 and 500 g');
    expect(journeyTargetError({ goal: 'lose', fiberG: 2 })).toContain('between 5 and 200 g');
    expect(journeyTargetError({ goal: 'lose', waterMl: 100 })).toContain('between 0.25 and 10 litres');
    expect(journeyTargetError({ goal: 'lose', rateKgPerWeek: 0.01 })).toContain('between 0.05 and 1 kg');
    expect(journeyTargetError({ goal: 'gain', rateKgPerWeek: 0.9 })).toContain('between 0.25 and 0.75 kg');
    expect(journeyTargetError({ goal: 'lose', proteinG: 120, fiberG: 30, waterMl: 2500 })).toBeNull();
    const profile = source('client/screens/ProfileScreen.tsx');
    expect(profile).toContain('No silent clamp');
    expect(profile).not.toContain('Math.max(20, Math.round(Number(proteinGoal)))');
    expect(profile).toContain('Protein goal in use is');
  });

  it('settings search finds provider scanner words', () => {
    const settings = source('client/screens/SettingsScreen.tsx');
    expect(settings).toContain("'AI Scanner and Provider'");
    const keywords = settings.match(/'AI Scanner and Provider': '([^']+)'/)?.[1] ?? '';
    for (const search of ['byok', 'base url', 'vision model', 'openai compatible provider',
      'my own key', 'test connection', 'server scanner']) {
      expect(settingsSearchMatches('AI Scanner and Provider', keywords, search)).toBe(true);
    }
  });

  it('ingredient bracket quantity scales with the amount', () => {
    const scaled = (quantity: string, multiplier: number) => scaleIngredientEstimates([{
      name: 'Item', quantity, source: 'test',
      estimated_calories: 100, protein_g: 5, carbs_g: 10, fat_g: 4,
    }], multiplier)![0]!.quantity;
    expect(scaled('2 pieces (100 g)', 2)).toBe('4 pieces (200 g)');
    expect(scaled('1 bowl [250 ml]', 0.5)).toBe('0.5 bowl [125 ml]');
    expect(scaled('1 bowl (about 250 g, cooked)', 2)).toBe('2 bowl (about 500 g, cooked)');
    expect(scaled('(100 g)', 2)).toBe('(200 g)');
    expect(scaled('1 serving (20%)', 2)).toBe('2 serving (20%)');
  });

  it('preview small quantity typed and half piece stay exact', () => {
    const screen = source('client/screens/LogScreen.tsx');
    expect(screen).toContain('accessibilityLabel="Type quantity"');
    expect(screen).toContain('Small amounts and a');
    expect(screen).toContain('half piece are exact');
    expect(screen).toContain("? { min: 0.5, max: Math.max(20, (baseQuantity.pieces ?? 8) * 3), step: 0.5 }");
    expect(screen).not.toContain('Math.max(0.01, multiplier)');
    expect(source('shared/ingredientEstimate.ts')).not.toContain('Math.max(0.01, multiplier)');
    const tiny = scaleIngredientEstimates([{
      name: 'Rice', quantity: '500 g', source: 'test',
      estimated_calories: 650, protein_g: 13, carbs_g: 140, fat_g: 2,
    }], 0.002)!;
    expect(tiny[0]?.quantity).toBe('1 g');
    expect(tiny[0]?.estimated_calories).toBe(1);
  });

  it('Android distance unknown stays unknown', () => {
    const connect = source('src/services/healthConnect.ts');
    expect(connect).toContain('knownAggregateValue(g.result.DISTANCE?.inMeters, g.result.dataOrigins)');
    expect(connect).toContain('knownAggregateValue(distanceAgg?.DISTANCE?.inMeters, distanceAgg?.dataOrigins)');
    const modal = source('client/StepsDetailModal.tsx');
    expect(modal).toContain("'Distance unknown'");
    expect(modal).toContain('Distance unknown for this session');
    expect(modal).not.toContain('Distance unavailable');
  });

  it('BYOK test wording says photo support is not proven', () => {
    expect(OPENAI_TEST_SUCCESS).toContain('did not send a photo');
    expect(OPENAI_TEST_SUCCESS).toContain('supports images and JSON replies');
    const settings = source('client/IntelligenceSettings.tsx');
    expect(settings).toContain('title="Test text connection"');
    expect(settings).toContain('OPENAI_TEST_SUCCESS');
    expect(source('src/lib/scannerSettings.ts')).toContain('does not prove photo support');
  });

  it('BYOK voice retry searches packet once', () => {
    const voice = source('src/services/voiceMealLogger.ts');
    expect(voice).toContain('Packet search runs once for this meal');
    expect(voice).toContain('packetSearchDone = true');
    expect(voice).toContain('packetSearchResult');
    expect(voice.match(/enrichEstimateWithOwnKeyPacketSearch\(matched/g)).toHaveLength(1);
  });

  it('new words are plain English with no long dashes', () => {
    for (const path of [
      'shared/fasting.ts', 'shared/healthMealExport.ts', 'shared/healthStatus.ts',
      'shared/openAiContent.ts', 'shared/profileTargets.ts',
      'client/NativeIntegrationsCard.tsx', 'client/StepsDetailModal.tsx',
    ]) {
      expect(source(path)).not.toContain('—');
      expect(source(path)).not.toContain('–');
    }
  });
});
