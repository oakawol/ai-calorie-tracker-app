import { scaleIngredientEstimates } from './ingredientEstimate';
import type { Food, Macros } from './types';

export interface RefinementPreviewState {
  name: string;
  baseMacros: Macros;
  fiber?: number;
  sugar?: number;
  sodiumMg?: number;
  saturatedFat?: number;
  transFat?: number;
  addedSugar?: number;
  cookingStyle: string;
}

const sameNumber = (a: number | undefined, b: number | undefined) =>
  a === b || (a !== undefined && b !== undefined && Math.abs(a - b) < 0.000001);

/**
 * A background Luna refinement may replace the fast Gemini
 * numbers only while the user has not edited the nutrition,
 * name or cooking style. Quantity and favourite changes are
 * portion choices, not nutrition edits, so they are respected
 * by scaling the refined numbers instead of blocking them.
 */
export function refinementNutritionEdited(original: Food, current: RefinementPreviewState): boolean {
  return current.name.trim() !== original.name.trim()
    || current.cookingStyle !== 'normal'
    || !sameNumber(current.baseMacros.calories, original.macros.calories)
    || !sameNumber(current.baseMacros.protein, original.macros.protein)
    || !sameNumber(current.baseMacros.carbs, original.macros.carbs)
    || !sameNumber(current.baseMacros.fat, original.macros.fat)
    || !sameNumber(current.fiber, original.fiber)
    || !sameNumber(current.sugar, original.sugar)
    || !sameNumber(current.sodiumMg, original.sodiumMg)
    || !sameNumber(current.saturatedFat, original.saturatedFat)
    || !sameNumber(current.transFat, original.transFat)
    || !sameNumber(current.addedSugar, original.addedSugar);
}

/** True when a logged meal still carries the exact snapshot numbers. */
export function loggedMealUnchanged(snapshot: Food, current: Food): boolean {
  return current.name === snapshot.name
    && current.serving === snapshot.serving
    && sameNumber(current.macros.calories, snapshot.macros.calories)
    && sameNumber(current.macros.protein, snapshot.macros.protein)
    && sameNumber(current.macros.carbs, snapshot.macros.carbs)
    && sameNumber(current.macros.fat, snapshot.macros.fat)
    && sameNumber(current.fiber, snapshot.fiber)
    && sameNumber(current.sugar, snapshot.sugar)
    && sameNumber(current.sodiumMg, snapshot.sodiumMg)
    && sameNumber(current.saturatedFat, snapshot.saturatedFat)
    && sameNumber(current.transFat, snapshot.transFat)
    && sameNumber(current.addedSugar, snapshot.addedSugar);
}

const scaleOptional = (value: number | undefined, multiplier: number, round: (n: number) => number) =>
  value === undefined ? undefined : round(value * multiplier);

/**
 * Refined Luna numbers at the portion the user actually logged.
 * Identity, photo and favourite stay with the logged meal.
 * Unknown nutrients stay unknown, never a fake zero.
 */
export function scaledRefinedFood(snapshot: Food, refined: Food, multiplier: number): Food {
  const mult = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
  const round1 = (n: number) => Math.round(n * 10) / 10;
  const round3 = (n: number) => Math.round(n * 1000) / 1000;
  const fiber = scaleOptional(refined.fiber, mult, round1);
  const sugar = scaleOptional(refined.sugar, mult, round1);
  const sodiumMg = scaleOptional(refined.sodiumMg, mult, Math.round);
  const saturatedFat = scaleOptional(refined.saturatedFat, mult, round3);
  const transFat = scaleOptional(refined.transFat, mult, round3);
  const addedSugar = scaleOptional(refined.addedSugar, mult, round3);
  const micronutrients: Record<string, number | undefined> = { ...(refined.micronutrients ?? {}) };
  const setMicro = (key: string, value: number | undefined) => {
    if (value === undefined) delete micronutrients[key];
    else micronutrients[key] = value;
  };
  if (mult !== 1) {
    for (const key of Object.keys(micronutrients)) {
      const value = micronutrients[key];
      if (typeof value === 'number' && Number.isFinite(value)) micronutrients[key] = round3(value * mult);
    }
  }
  setMicro('fiber_g', fiber);
  setMicro('sugar_g', sugar);
  setMicro('sodium_mg', sodiumMg);
  setMicro('saturated_fat_g', saturatedFat);
  setMicro('trans_fat_g', transFat);
  setMicro('added_sugar_g', addedSugar);
  return {
    ...refined,
    id: snapshot.id,
    name: snapshot.name,
    serving: snapshot.serving,
    image: snapshot.image,
    photoId: snapshot.photoId,
    generatedSpriteKey: snapshot.generatedSpriteKey,
    generatedImagePending: snapshot.generatedImagePending,
    favorite: snapshot.favorite,
    ...(refined.servingGrams !== undefined
      ? { servingGrams: round3(refined.servingGrams * mult) }
      : { servingGrams: undefined }),
    macros: {
      calories: Math.round(refined.macros.calories * mult),
      protein: round1(refined.macros.protein * mult),
      carbs: round1(refined.macros.carbs * mult),
      fat: round1(refined.macros.fat * mult),
    },
    ingredients: mult === 1 ? refined.ingredients : scaleIngredientEstimates(refined.ingredients, mult),
    fiber,
    sugar,
    sodiumMg,
    saturatedFat,
    transFat,
    addedSugar,
    ...(Object.keys(micronutrients).length ? { micronutrients: micronutrients as Food['micronutrients'] } : { micronutrients: undefined }),
    ...(refined.waterMl !== undefined ? { waterMl: Math.round(refined.waterMl * mult) } : { waterMl: undefined }),
  };
}

/**
 * Keep the gram portion the user chose when Luna reads a
 * different serving weight than the fast answer. Without known
 * grams on both sides, the plate multiplier stays as chosen.
 */
export function refinedMultiplier(original: Food, refined: Food, multiplier: number): number {
  const mult = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
  if (original.servingGrams && refined.servingGrams
    && original.servingGrams > 0 && refined.servingGrams > 0) {
    return mult * original.servingGrams / refined.servingGrams;
  }
  return mult;
}
