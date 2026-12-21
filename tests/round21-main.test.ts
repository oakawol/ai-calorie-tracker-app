import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cleanIngredientEstimates,
  dropImpossibleOptionalNutrients,
} from '../shared/ingredientEstimate';
import {
  calculateDailyTargets,
  physicalNutritionError,
  physicalNutritionIssues,
  resolveFiberGoalG,
  weeklyGoalMessage,
} from '../shared/nutrition';
import { cleanPacketSearchCandidate } from '../shared/packetSearch';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import {
  applyCookingStyle,
  cookingStyleForTypedMacro,
  cookingStyleServingGrams,
} from '../src/utils/cookingModifiers';

const read = (path: string) => readFileSync(path, 'utf8');

describe('round 21 main fixes', () => {
  it('typed below a positive cooking delta switches to normal and stays exact', () => {
    // Ghee Topped adds 90 kcal and 10 g fat per serving.
    expect(cookingStyleForTypedMacro('ghee_topped', 'calories', 50)).toBe('normal');
    expect(cookingStyleForTypedMacro('ghee_topped', 'fat', 5)).toBe('normal');
    expect(cookingStyleForTypedMacro('ghee_topped', 'calories', 180, 2)).toBe('ghee_topped');
    expect(cookingStyleForTypedMacro('ghee_topped', 'calories', 179, 2)).toBe('normal');
    expect(cookingStyleForTypedMacro('rich_tadka', 'fat', 7.9)).toBe('normal');
    // At the delta the base is zero and the style can stay.
    expect(cookingStyleForTypedMacro('ghee_topped', 'calories', 90)).toBe('ghee_topped');
    // Less Oil has a negative delta, so a small typed total stays exact
    // with the style kept. Protein and carbs carry no delta.
    expect(cookingStyleForTypedMacro('less_oil', 'calories', 30)).toBe('less_oil');
    expect(cookingStyleForTypedMacro('ghee_topped', 'protein', 1)).toBe('ghee_topped');
    expect(cookingStyleForTypedMacro('normal', 'fat', 1)).toBe('normal');

    // After the switch the typed number is the saved number at any
    // quantity, which covers Add, Save, Bookmark and quantity change.
    const typed = { calories: 50, protein: 4, carbs: 6, fat: 2 };
    expect(applyCookingStyle(typed, 'normal')).toEqual(typed);
    expect(applyCookingStyle({ ...typed, calories: 100, fat: 4 }, 'normal', 2).calories).toBe(100);

    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('cookingStyleForTypedMacro(effectiveCookingStyle, key, value, multiplier)');
    expect(log).toContain("setCookingStyle('normal');");
    expect(log).toContain('Cooking style switched to Home Normal so your typed number stays exact.');
    // Add, Save and Bookmark all read the same final food, and quantity
    // changes resync from the same base macros.
    expect(log.match(/extraCapsError\(\)/g)).toHaveLength(2);
    expect(log).toContain('const item = finalFood();');
    expect(log).toContain('syncInputs(baseMacros, quantityMultiplier(unit, next, baseQuantity), effectiveCookingStyle)');
  });

  it('cooking oil and ghee weight joins the serving grams', () => {
    expect(cookingStyleServingGrams(200, 'ghee_topped')).toBe(210);
    expect(cookingStyleServingGrams(400, 'ghee_topped', 2)).toBe(420);
    expect(cookingStyleServingGrams(200, 'less_oil')).toBe(195);
    expect(cookingStyleServingGrams(200, 'normal')).toBe(200);
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('cookingStyleServingGrams(baseGrams * multiplier, effectiveCookingStyle, multiplier, baseMacros.fat');
  });

  it('shared physical check covers fiber plus sugar, macro serving and calories per gram', () => {
    const sound = { calories: 150, protein: 2, carbs: 20, fat: 6, fiber: 3, sugar: 8, saturatedFat: 2, sodiumMg: 300, servingGrams: 30 };
    expect(physicalNutritionError(sound)).toBeNull();
    // Blank optional nutrients are unknown, never zero, and never block.
    expect(physicalNutritionError({ calories: 150, protein: 2, carbs: 20, fat: 6, servingGrams: 30 })).toBeNull();
    expect(physicalNutritionError({ ...sound, fiber: 0, sugar: 0 })).toBeNull();

    // Each part fits alone, together they pass total carbs.
    expect(physicalNutritionError({ ...sound, fiber: 12, sugar: 12 })).toContain('Fiber plus sugar cannot be more than total carbs');
    expect(physicalNutritionIssues({ ...sound, fiber: 12, sugar: 12 }).map(issue => issue.field)).toEqual(['fiber', 'sugar']);
    // Label rounding room on the sum.
    expect(physicalNutritionError({ ...sound, fiber: 10.2, sugar: 10.2 })).toBeNull();
    expect(physicalNutritionError({ ...sound, fiber: 21 })).toContain('Fiber cannot be more than total carbs');
    expect(physicalNutritionError({ ...sound, sugar: 21 })).toContain('Sugar cannot be more than total carbs');
    expect(physicalNutritionError({ ...sound, saturatedFat: 7 })).toContain('Saturated fat cannot be more than total fat');

    // One macro past the serving weight.
    expect(physicalNutritionError({ calories: 200, protein: 40, carbs: 5, fat: 2, servingGrams: 30 }))
      .toContain('Protein cannot be more than the serving weight');
    // Macro sum past the serving weight even when each macro fits.
    expect(physicalNutritionError({ calories: 300, protein: 20, carbs: 20, fat: 20, servingGrams: 30 }))
      .toContain('Protein plus carbs plus fat');
    // Rounding room on the macro sum.
    expect(physicalNutritionError({ calories: 270, protein: 10, carbs: 10, fat: 10.4, servingGrams: 30 })).toBeNull();
    // Calories past about nine per gram, with rounding room kept.
    expect(physicalNutritionError({ calories: 500, protein: 2, carbs: 5, fat: 20, servingGrams: 30 }))
      .toContain('9 kcal per gram');
    expect(physicalNutritionError({ calories: 90, protein: 0, carbs: 0, fat: 10, servingGrams: 10 })).toBeNull();
    expect(physicalNutritionError({ calories: 95, protein: 0, carbs: 0, fat: 10, servingGrams: 10 })).toBeNull();
    expect(physicalNutritionError({ calories: 10, protein: 0, carbs: 0, fat: 1, servingGrams: 1 })).toBeNull();
    // Sodium past the serving weight.
    expect(physicalNutritionError({ ...sound, sodiumMg: 40000 })).toContain('Sodium cannot be more than the serving weight');
    // No serving grams means no serving based block.
    expect(physicalNutritionError({ calories: 2000, protein: 100, carbs: 100, fat: 100 })).toBeNull();
  });

  it('Quick Add and preview both run the shared physical check', () => {
    const log = read('client/screens/LogScreen.tsx');
    expect(log.match(/physicalNutritionError\(\{/g)).toHaveLength(2);
    expect(log).toContain('fiber: optionalValues.fiber');
    expect(log).toContain('servingGrams: finalGrams ?? undefined');
    expect(log).toContain('Blank fiber or sugar stays');
  });

  it('scanner optional nutrients become unknown, never zero, on physical impossibility', () => {
    const dropped = dropImpossibleOptionalNutrients({
      estimated_calories: 150,
      protein_g: 2,
      carbs_g: 20,
      fat_g: 6,
      fiber_g: 12,
      sugar_g: 12,
      saturated_fat_g: 9,
      sodium_mg: 40000,
      serving_grams: 30,
    });
    expect(dropped.fiber_g).toBeUndefined();
    expect(dropped.sugar_g).toBeUndefined();
    expect(dropped.saturated_fat_g).toBeUndefined();
    expect(dropped.sodium_mg).toBeUndefined();
    expect((dropped as { unknown_nutrients?: string[] }).unknown_nutrients)
      .toEqual(expect.arrayContaining(['fiber', 'sugar']));
    // Core macros stay for the preview check instead of being invented.
    expect(dropped.carbs_g).toBe(20);
    expect(dropped.fat_g).toBe(6);

    const kept = dropImpossibleOptionalNutrients({
      estimated_calories: 150,
      protein_g: 2,
      carbs_g: 20,
      fat_g: 6,
      fiber_g: 3,
      sugar_g: 8,
      saturated_fat_g: 2,
      sodium_mg: 300,
      serving_grams: 30,
    });
    expect(kept).toMatchObject({ fiber_g: 3, sugar_g: 8, saturated_fat_g: 2, sodium_mg: 300 });

    // Optional nutrient past the serving weight drops to unknown.
    const overServing = dropImpossibleOptionalNutrients({
      carbs_g: 60, fat_g: 10, fiber_g: 40, serving_grams: 30,
    });
    expect(overServing.fiber_g).toBeUndefined();

    // Ingredient cards drop both parts when the sum passes carbs.
    const ingredients = cleanIngredientEstimates([{
      name: 'Sweet',
      quantity: '1 piece',
      source: 'typical recipe estimate',
      estimated_calories: 120,
      protein_g: 1,
      carbs_g: 20,
      fat_g: 4,
      fiber_g: 12,
      sugar_g: 12,
    }]);
    expect(ingredients?.[0]?.fiber_g).toBeUndefined();
    expect(ingredients?.[0]?.sugar_g).toBeUndefined();

    // Packet search candidates with fiber plus sugar past carbs reject.
    const candidate = cleanPacketSearchCandidate({
      exact_match: true,
      brand: 'Test',
      product_name: 'Biscuit',
      pack_weight_g: 100,
      nutrition_per_100g: {
        calories_kcal: 450, protein_g: 5, carbs_g: 60, fat_g: 18, fiber_g: 35, sugar_g: 35,
      },
      source_name: 'Example',
      source_url: 'https://example.com/biscuit',
      confidence: 'high',
    }, [{ title: 'example.com' }]);
    expect(candidate).toBeNull();
  });

  it('weekly fiber uses the user goal', () => {
    const custom = { ...DEFAULT_PROFILE, fiberGoalG: 42 };
    // Custom profile goal beats a stale saved default.
    expect(resolveFiberGoalG(custom, { ...DEFAULT_GOALS, fiber: 30 })).toBe(42);
    // Saved manual goal is next.
    expect(resolveFiberGoalG(DEFAULT_PROFILE, { ...DEFAULT_GOALS, fiber: 38 })).toBe(38);
    // Formula goal by age and basis when nothing is saved.
    expect(resolveFiberGoalG(DEFAULT_PROFILE, DEFAULT_GOALS)).toBe(30);
    expect(resolveFiberGoalG({ ...DEFAULT_PROFILE, sex: 'female' as const }, DEFAULT_GOALS)).toBe(25);
    expect(resolveFiberGoalG({ ...DEFAULT_PROFILE, age: 55 }, DEFAULT_GOALS)).toBe(25);

    const weekly = read('client/screens/WeeklyReportScreen.tsx');
    expect(weekly).toContain('resolveFiberGoalG(n.profile, n.baseGoals)');
    expect(weekly).toContain("item.key === 'fiber_g' ? { ...item, target: fiberGoal }");
    expect(weekly).not.toContain('n.baseGoals.fiber ?? n.profile.fiberGoalG ?? 30');
  });

  it('weekly goal message follows lose, maintain and gain in plain English with no dashes', () => {
    const messages = [
      weeklyGoalMessage('lose', 1800, 2000, 5),
      weeklyGoalMessage('lose', 2200, 2000, 5),
      weeklyGoalMessage('maintain', 2050, 2000, 5),
      weeklyGoalMessage('maintain', 1600, 2000, 5),
      weeklyGoalMessage('maintain', 2400, 2000, 5),
      weeklyGoalMessage('gain', 2600, 2500, 5),
      weeklyGoalMessage('gain', 2100, 2500, 5),
      weeklyGoalMessage('gain', 0, 2500, 0),
    ];
    expect(messages[0]).toContain('at or under');
    expect(messages[0]).toContain('weight loss');
    expect(messages[1]).toContain('above');
    expect(messages[2]).toContain('close to');
    expect(messages[2]).toContain('maintenance');
    expect(messages[3]).toContain('below');
    expect(messages[3]).toContain('maintain weight');
    expect(messages[4]).toContain('above');
    expect(messages[5]).toContain('at or above');
    expect(messages[5]).toContain('weight gain');
    expect(messages[6]).toContain('below');
    expect(messages[6]).toContain('gain weight');
    expect(messages[7]).toContain('cannot be judged');
    for (const message of messages) {
      expect(message).not.toMatch(/[-–—]/);
    }

    const weekly = read('client/screens/WeeklyReportScreen.tsx');
    expect(weekly).toContain('weeklyGoalMessage(n.profile.goal, avgCalories ?? 0, loggedGoalCalories, loggedDays.length)');
    expect(weekly).toContain("estimatedKg: n.profile.goal === 'gain' ? estimatedGainKg : estimatedFatLossKg");
    expect(weekly).toContain('weeklyCompletedMessage({');
  });

  it('profile protein field and summary show the real capped goal after save', () => {
    // A typed 500 g request is capped by the calorie budget in the
    // formula, so the field must not keep showing 500 after save.
    const capped = calculateDailyTargets({ ...DEFAULT_PROFILE, proteinGoalG: 500 });
    expect(capped.protein).toBeLessThan(500);
    expect(capped.protein).toBe(Math.round(capped.calories * 0.4 / 4));

    const profile = read('client/screens/ProfileScreen.tsx');
    expect(profile).toContain('let cappedProteinGoal: number | null = null;');
    expect(profile).toContain('Math.min(proteinGoalG(nextProfile), Math.round(n.baseGoals.calories * 0.4 / 4))');
    expect(profile).toContain('setProteinGoal(String(cappedProteinGoal ?? patch.proteinGoalG))');
    expect(profile).not.toContain('setProteinGoal(String(patch.proteinGoalG))');
    // Summary reads the saved goal, not unsaved typed text.
    expect(profile).toContain('summary={`Protein ${journeySource.proteinGoal} g');
    expect(profile).toContain('proteinGoal: String(n.goals.protein)');
  });
});
