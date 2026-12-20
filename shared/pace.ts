import type { TrainingExperience } from './types';

export const PACE_MIN = 0.1;
export const PACE_MAX = 1;
export const PACE_STEP = 0.05;
export const PACE_CAUTION = 0.75;
export const BULK_RATE_MIN = 0.25;
export const BULK_RATE_MAX = 0.75;
export const BULK_PROTEIN_MIN_G_PER_KG = 1.6;
export const BULK_PROTEIN_MAX_G_PER_KG = 2.2;

export const BULK_TIERS = [
  { label: 'Lean Bulk', minRate: 0.25, maxRate: 0.35, defaultRate: 0.3, minSurplus: 250, maxSurplus: 350, defaultSurplus: 300 },
  { label: 'Steady Bulk', minRate: 0.4, maxRate: 0.5, defaultRate: 0.45, minSurplus: 400, maxSurplus: 500, defaultSurplus: 450 },
  { label: 'Fast Bulk', minRate: 0.55, maxRate: 0.75, defaultRate: 0.65, minSurplus: 550, maxSurplus: 750, defaultSurplus: 650 },
] as const;

export type BulkTier = typeof BULK_TIERS[number]['label'];
export interface BulkPlan {
  tier: BulkTier;
  selectedRateKg: number;
  effectiveRateKg: number;
  surplusKcal: number;
  bodyweightCapRateKg: number | null;
  cappedByBodyweight: boolean;
  proteinMinGPerKg: number;
  proteinMaxGPerKg: number;
}

export function paceMin(goal: 'lose' | 'maintain' | 'gain' = 'lose'): number {
  return goal === 'gain' ? BULK_RATE_MIN : PACE_MIN;
}

export function paceMax(goal: 'lose' | 'maintain' | 'gain' = 'lose'): number {
  return goal === 'gain' ? BULK_RATE_MAX : PACE_MAX;
}

export function snapPace(value: number, goal: 'lose' | 'maintain' | 'gain' = 'lose'): number {
  const clamped = Math.min(paceMax(goal), Math.max(paceMin(goal), value));
  return Math.round(Math.round(clamped / PACE_STEP) * PACE_STEP * 100) / 100;
}

export function bulkTierForRate(rate: number): BulkTier {
  if (rate <= 0.35) return 'Lean Bulk';
  if (rate <= 0.5) return 'Steady Bulk';
  return 'Fast Bulk';
}

/** Research based planning caps. Faster chosen tiers remain visible with a fat gain warning. */
export function bulkBodyweightCapRateKg(weightKg: number, experience: TrainingExperience = 'beginner'): number {
  const percent = experience === 'advanced' ? 0.0025 : experience === 'intermediate' ? 0.004 : 0.005;
  return Math.round(weightKg * percent * 100) / 100;
}

export function bulkSurplusKcal(rateKgPerWeek: number): number {
  const rate = Math.min(BULK_RATE_MAX, Math.max(BULK_RATE_MIN, rateKgPerWeek));
  return Math.round(rate * 1000 / 10) * 10;
}

/**
 * One bulk formula for onboarding Journey and daily targets.
 * Surplus is about weekly gain kg times 1000 kcal a day.
 * A saved training experience also caps the effective rate by bodyweight.
 */
export function bulkPlan(rateKgPerWeek = 0.3, weightKg?: number, experience?: TrainingExperience): BulkPlan {
  const selectedRateKg = snapPace(Number.isFinite(rateKgPerWeek) ? rateKgPerWeek : 0.3, 'gain');
  const bodyweightCapRateKg = weightKg && Number.isFinite(weightKg) && weightKg > 0 && experience
    ? bulkBodyweightCapRateKg(weightKg, experience)
    : null;
  const effectiveRateKg = bodyweightCapRateKg === null
    ? selectedRateKg
    : Math.round(Math.min(selectedRateKg, bodyweightCapRateKg) * 100) / 100;
  return {
    tier: bulkTierForRate(selectedRateKg),
    selectedRateKg,
    effectiveRateKg,
    surplusKcal: Math.round(effectiveRateKg * 1000 / 10) * 10,
    bodyweightCapRateKg,
    cappedByBodyweight: bodyweightCapRateKg !== null && effectiveRateKg < selectedRateKg,
    proteinMinGPerKg: BULK_PROTEIN_MIN_G_PER_KG,
    proteinMaxGPerKg: BULK_PROTEIN_MAX_G_PER_KG,
  };
}

export interface EffectivePaceInput {
  goal: 'lose' | 'maintain' | 'gain';
  selectedRateKg?: number;
  weightKg?: number;
  experience?: TrainingExperience;
  maintenanceKcal?: number;
  calorieFloorKcal?: number;
}

export interface EffectivePacePlan {
  goal: 'lose' | 'maintain' | 'gain';
  selectedRateKg: number;
  effectiveRateKg: number;
  dailyKcalChange: number;
  surplusKcal: number;
  deficitKcal: number;
  capped: boolean;
  bulkTier: BulkTier | null;
}

export function effectivePacePlan(input: EffectivePaceInput): EffectivePacePlan {
  const fallback = input.goal === 'gain' ? 0.3 : input.goal === 'lose' ? 0.5 : 0;
  const raw = input.selectedRateKg !== undefined && Number.isFinite(input.selectedRateKg)
    ? input.selectedRateKg
    : fallback;
  if (input.goal === 'maintain') {
    return { goal: input.goal, selectedRateKg: 0, effectiveRateKg: 0, dailyKcalChange: 0, surplusKcal: 0, deficitKcal: 0, capped: false, bulkTier: null };
  }
  if (input.goal === 'gain') {
    const bulk = bulkPlan(raw, input.weightKg, input.experience);
    return {
      goal: input.goal,
      selectedRateKg: bulk.selectedRateKg,
      effectiveRateKg: bulk.effectiveRateKg,
      dailyKcalChange: bulk.surplusKcal,
      surplusKcal: bulk.surplusKcal,
      deficitKcal: 0,
      capped: bulk.effectiveRateKg < raw - 0.001,
      bulkTier: bulk.tier,
    };
  }
  const selectedRateKg = Math.min(1, Math.max(0, raw));
  let deficitKcal = selectedRateKg * 1100;
  if (input.maintenanceKcal !== undefined && Number.isFinite(input.maintenanceKcal) && input.maintenanceKcal > 0) {
    deficitKcal = Math.min(deficitKcal, input.maintenanceKcal * 0.25);
    if (input.calorieFloorKcal !== undefined && Number.isFinite(input.calorieFloorKcal)) {
      deficitKcal = Math.min(deficitKcal, Math.max(0, input.maintenanceKcal - input.calorieFloorKcal));
    }
  }
  deficitKcal = Math.max(0, deficitKcal);
  const effectiveRateKg = Math.round(deficitKcal / 1100 * 1000) / 1000;
  return {
    goal: input.goal,
    selectedRateKg,
    effectiveRateKg,
    dailyKcalChange: -deficitKcal,
    surplusKcal: 0,
    deficitKcal: Math.round(deficitKcal),
    capped: effectiveRateKg < selectedRateKg - 0.001,
    bulkTier: null,
  };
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

export type PaceDifficulty = 'Gentle' | 'Steady' | 'Fast' | 'Very Fast' | BulkTier;

export function paceDifficulty(rate: number, goal: 'lose' | 'maintain' | 'gain' = 'lose'): PaceDifficulty {
  if (goal === 'gain') return bulkTierForRate(rate);
  if (rate <= 0.35) return 'Gentle';
  if (rate <= 0.6) return 'Steady';
  if (rate <= 0.85) return 'Fast';
  return 'Very Fast';
}
