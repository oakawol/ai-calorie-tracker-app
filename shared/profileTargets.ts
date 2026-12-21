export interface JourneyTargetInput {
  goal: 'lose' | 'maintain' | 'gain';
  rateKgPerWeek?: number;
  proteinG?: number;
  fiberG?: number;
  steps?: number;
  waterMl?: number;
  weightKg?: number;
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
    && (!Number.isInteger(proteinG) || proteinG < 20 || proteinG > 500)) {
    return 'Protein goal must be a whole number between 20 and 500 g. Nothing was saved.';
  }
  if (fiberG !== undefined
    && (!Number.isInteger(fiberG) || fiberG < 5 || fiberG > 200)) {
    return 'Fiber goal must be a whole number between 5 and 200 g. Nothing was saved.';
  }
  if (steps !== undefined
    && (!Number.isInteger(steps) || steps < 1 || steps > 30000)) {
    return 'Steps goal must be a whole number between 1 and 30000. Nothing was saved.';
  }
  if (waterMl !== undefined
    && (!Number.isFinite(waterMl) || waterMl < 250 || waterMl > 10000)) {
    return 'Water goal must be between 0.25 and 10 litres. Nothing was saved.';
  }
  if (weightKg !== undefined
    && (!Number.isFinite(weightKg) || weightKg < 30 || weightKg > 400)) {
    return 'Weight goal must be between 30 and 400 kg. Nothing was saved.';
  }
  return null;
}
