export const STEPS_MIN = 4000;
export const STEPS_MAX = 16000;
export const STEPS_STEP = 500;
export function snapSteps(value: number): number {
  const clamped = Math.min(STEPS_MAX, Math.max(STEPS_MIN, value));
  return Math.round(clamped / STEPS_STEP) * STEPS_STEP;
}
export function stepsDifficulty(value: number): 'Gentle' | 'Steady' | 'Active' | 'Very Active' {
  if (value <= 6000) return 'Gentle';
  if (value <= 9000) return 'Steady';
  if (value <= 12000) return 'Active';
  return 'Very Active';
}
