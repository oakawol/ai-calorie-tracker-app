import type { Profile } from './types';

export interface JourneyTargetInput {
  goal: 'lose' | 'maintain' | 'gain';
  rateKgPerWeek?: number;
  proteinG?: number;
  fiberG?: number;
  steps?: number;
  waterMl?: number;
  weightKg?: number;
}

// Same supported input ranges as the Journey editor. These are app
// validation bounds, not medical recommendations or physiological limits.
export const isValidProteinTarget = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 20 && value <= 500;
export const isValidFiberTarget = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 5 && value <= 200;
export const isValidWaterTarget = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 250 && value <= 10000;

export function customNutritionTargetError(profile: Pick<Profile, 'proteinGoalG' | 'fiberGoalG' | 'waterGoalMl'>): string | null {
  if (profile.proteinGoalG !== undefined && !isValidProteinTarget(profile.proteinGoalG)) return 'Protein goal must be a whole number between 20 and 500 g.';
  if (profile.fiberGoalG !== undefined && !isValidFiberTarget(profile.fiberGoalG)) return 'Fiber goal must be a whole number between 5 and 200 g.';
  if (profile.waterGoalMl !== undefined && !isValidWaterTarget(profile.waterGoalMl)) return 'Water goal must be between 0.25 and 10 litres.';
  return null;
}

/** Older/corrupted optional preferences must not discard the user's diary.
 * Keep valid manual values; an invalid optional value reverts to automatic. */
export function sanitizeRestoredNutritionTargets(profile: Profile): Profile {
  if (!customNutritionTargetError(profile)) return profile;
  return {
    ...profile,
    proteinGoalG: isValidProteinTarget(profile.proteinGoalG) ? profile.proteinGoalG : undefined,
    fiberGoalG: isValidFiberTarget(profile.fiberGoalG) ? profile.fiberGoalG : undefined,
    waterGoalMl: isValidWaterTarget(profile.waterGoalMl) ? profile.waterGoalMl : undefined,
  };
}

/**
 * Journey targets are never silently clamped. A typed value below
 * the smallest supported target is rejected with the exact range,
 * so the saved target is always the number the user chose or the
 * save does not happen. Undefined means that field did not change.
 */
export function journeyTargetError(input: JourneyTargetInput): string | null {
  const { rateKgPerWeek, proteinG, fiberG, steps, waterMl, weightKg } = input;
  if (rateKgPerWeek !== undefined) {
    if (!Number.isFinite(rateKgPerWeek)) return 'Enter a valid weekly rate.';
    if (input.goal === 'maintain' && (rateKgPerWeek < 0 || rateKgPerWeek > 1)) {
      return 'Weekly rate must be between 0 and 1 kg a week. Nothing was saved.';
    }
    if (input.goal === 'lose' && (rateKgPerWeek < 0.05 || rateKgPerWeek > 1)) {
      return 'Fat loss target must be between 0.05 and 1 kg a week. Nothing was saved.';
    }
    if (input.goal === 'gain' && (rateKgPerWeek < 0.25 || rateKgPerWeek > 0.75)) {
      return 'Bulk target must be between 0.25 and 0.75 kg a week. Nothing was saved.';
    }
  }
  if (proteinG !== undefined
    && !isValidProteinTarget(proteinG)) {
    return 'Protein goal must be a whole number between 20 and 500 g. Nothing was saved.';
  }
  if (fiberG !== undefined
    && !isValidFiberTarget(fiberG)) {
    return 'Fiber goal must be a whole number between 5 and 200 g. Nothing was saved.';
  }
  if (steps !== undefined
    && (!Number.isInteger(steps) || steps < 1 || steps > 30000)) {
    return 'Steps goal must be a whole number between 1 and 30000. Nothing was saved.';
  }
  if (waterMl !== undefined
    && !isValidWaterTarget(waterMl)) {
    return 'Water goal must be between 0.25 and 10 litres. Nothing was saved.';
  }
  if (weightKg !== undefined
    && (!Number.isFinite(weightKg) || weightKg < 30 || weightKg > 400)) {
    return 'Weight goal must be between 30 and 400 kg. Nothing was saved.';
  }
  return null;
}
