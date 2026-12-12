export const PACE_MIN = 0.1;
export const PACE_MAX = 1;
export const PACE_STEP = 0.05;
export const PACE_CAUTION = 0.75;

export function snapPace(value: number): number {
  const clamped = Math.min(PACE_MAX, Math.max(PACE_MIN, value));
  return Math.round(Math.round(clamped / PACE_STEP) * PACE_STEP * 100) / 100;
}

export function paceNeedsAcknowledgement(goal: 'lose' | 'maintain' | 'gain', rate: number): boolean {
  return goal !== 'maintain' && rate >= PACE_CAUTION;
}

export function paceWarning(goal: 'lose' | 'maintain' | 'gain', rate: number): string | null {
  if (!paceNeedsAcknowledgement(goal, rate)) return null;
  if (goal === 'lose') {
    return `Losing around ${rate.toFixed(2).replace(/0$/, '')} kg a week is a fast pace. It can be hard to sustain and may increase hunger, fatigue and muscle loss, and rapid weight loss can raise gallstone risk for some people. A slower pace is usually safer.`;
  }
  return `Gaining around ${rate.toFixed(2).replace(/0$/, '')} kg a week is a fast pace. Much of the extra gain may be body fat rather than muscle, and eating far above your needs can feel uncomfortable. A slower pace is usually easier to sustain.`;
}

export type PaceDifficulty = 'Easy' | 'Moderate' | 'Hard' | 'Very hard';

export function paceDifficulty(rate: number): PaceDifficulty {
  if (rate <= 0.35) return 'Easy';
  if (rate <= 0.6) return 'Moderate';
  if (rate <= 0.85) return 'Hard';
  return 'Very hard';
}
