export interface AiCoachDayInput {
  calories: number;
  calorieGoal: number;
  protein: number;
  proteinGoal: number;
  fiber: number;
  fiberGoal: number;
  fiberCoveragePct?: number | null;
  waterMl: number;
  waterGoalMl: number;
  /** True when a logged food has unknown water, so waterMl is a floor. */
  waterIsFloor?: boolean;
  steps: number | null;
  stepsGoal: number;
  weightKg: number;
  goalWeightKg: number;
  streakDays: number;
}

export interface AiCoachDaySummary extends AiCoachDayInput {
  caloriesLeft: number;
  calorieProgress: number;
  proteinLeft: number;
  fiberLeft: number;
  fiberCoveragePct: number;
  fiberLabel: string;
  waterLeftMl: number;
  waterIsFloor: boolean;
  stepsLeft: number | null;
  weightToGoalKg: number;
  focusLabel: string;
  insight: string;
  planSubtitle: string;
}

export const AI_COACH_QUICK_ACTIONS = [
  { id: 'plan', label: 'Plan my meals', prompt: 'Plan my meals for tonight' },
  { id: 'protein', label: 'Protein ideas', prompt: 'Give me protein ideas for today' },
  { id: 'weight', label: 'Why is weight stuck?', prompt: 'Why is my weight stuck?' },
  { id: 'review', label: 'Review my day', prompt: 'Review my day so far' },
] as const;

const finite = (value: number, fallback = 0) => Number.isFinite(value) ? value : fallback;
const nonNegative = (value: number) => Math.max(0, finite(value));
const round = (value: number) => Math.round(finite(value));
const oneDecimal = (value: number) => Math.round(finite(value) * 10) / 10;

export function buildAiCoachDaySummary(input: AiCoachDayInput): AiCoachDaySummary {
  const calories = round(nonNegative(input.calories));
  const calorieGoal = Math.max(1, round(nonNegative(input.calorieGoal)));
  const protein = round(nonNegative(input.protein));
  const proteinGoal = Math.max(1, round(nonNegative(input.proteinGoal)));
  const fiber = round(nonNegative(input.fiber));
  const fiberGoal = Math.max(1, round(nonNegative(input.fiberGoal)));
  const waterMl = round(nonNegative(input.waterMl));
  const waterGoalMl = Math.max(1, round(nonNegative(input.waterGoalMl)));
  const steps = input.steps === null ? null : round(nonNegative(input.steps));
  const stepsGoal = Math.max(1, round(nonNegative(input.stepsGoal)));
  const weightKg = oneDecimal(nonNegative(input.weightKg));
  const goalWeightKg = oneDecimal(nonNegative(input.goalWeightKg));
  const streakDays = round(nonNegative(input.streakDays));
  const caloriesLeft = calorieGoal - calories;
  const proteinLeft = Math.max(0, proteinGoal - protein);
  const fiberLeft = Math.max(0, fiberGoal - fiber);
  const fiberCoveragePct = input.fiberCoveragePct === null || input.fiberCoveragePct === undefined
    ? 100
    : Math.max(0, Math.min(100, finite(input.fiberCoveragePct)));
  const fiberLabel = fiberCoveragePct <= 0
    ? `Unknown / ${fiberGoal} g`
    : fiberCoveragePct < 100
      ? `at least ${fiber} / ${fiberGoal} g`
      : `${fiber} / ${fiberGoal} g`;
  const waterIsFloor = input.waterIsFloor === true;
  const waterLeftMl = Math.max(0, waterGoalMl - waterMl);
  const stepsLeft = steps === null ? null : Math.max(0, stepsGoal - steps);

  let focusLabel = 'You are on track today';
  let insight = 'Your logged numbers look balanced. Keep the next meal simple and finish the day steady.';
  let planSubtitle = 'Balanced and in control';

  if (caloriesLeft < 0) {
    focusLabel = 'Calories are over today';
    insight = `You are ${Math.abs(caloriesLeft).toLocaleString()} kcal over target. Keep the rest of today light and do not skip protein.`;
    planSubtitle = 'Keep the rest of today light';
  } else if (proteinLeft >= 20) {
    focusLabel = 'Protein is low today';
    insight = `Protein is the gap today. You still need ${proteinLeft} g, so make the next meal protein first and keep it light.`;
    planSubtitle = 'Protein first, calories in control';
  } else if (waterLeftMl >= 750) {
    focusLabel = waterIsFloor ? 'Known water is low today' : 'Water is low today';
    insight = waterIsFloor
      ? `Known water is at least ${(waterMl / 1000).toFixed(1)} L and some food water is unknown, so you need at most ${(waterLeftMl / 1000).toFixed(1)} L more. Sip steadily through the rest of today.`
      : `You still need ${(waterLeftMl / 1000).toFixed(1)} L of water. Sip steadily through the rest of today.`;
    planSubtitle = 'Water first, then your next meal';
  } else if (fiberCoveragePct <= 0) {
    focusLabel = 'Fiber is unknown today';
    insight = 'Fiber is unknown for the foods logged today. Add dal, sabzi, salad or fruit to the next meal.';
    planSubtitle = 'Add fiber to the next meal';
  } else if (fiberLeft >= 10) {
    focusLabel = fiberCoveragePct < 100 ? 'Known fiber is low today' : 'Fiber is low today';
    insight = fiberCoveragePct < 100
      ? `Known fiber is at least ${fiber} g and some foods have unknown fiber. Add dal, sabzi, salad or fruit to the next meal.`
      : `You still need ${fiberLeft} g of fiber. Add dal, sabzi, salad or fruit to the next meal.`;
    planSubtitle = 'Add fiber to the next meal';
  } else if (stepsLeft !== null && stepsLeft >= 2500) {
    focusLabel = 'Steps are low today';
    insight = `You still need ${stepsLeft.toLocaleString()} steps. A short walk after your next meal will help.`;
    planSubtitle = 'Food is steady, add a short walk';
  } else if (streakDays > 0) {
    focusLabel = `${streakDays} day streak is alive`;
    insight = 'Your logged numbers look balanced. Keep the next meal simple and protect your streak.';
  }

  return {
    calories,
    calorieGoal,
    protein,
    proteinGoal,
    fiber,
    fiberGoal,
    waterMl,
    waterGoalMl,
    steps,
    stepsGoal,
    weightKg,
    goalWeightKg,
    streakDays,
    caloriesLeft,
    calorieProgress: Math.min(1, Math.max(0, calories / calorieGoal)),
    proteinLeft,
    fiberLeft,
    fiberCoveragePct,
    fiberLabel,
    waterLeftMl,
    waterIsFloor,
    stepsLeft,
    weightToGoalKg: oneDecimal(Math.abs(weightKg - goalWeightKg)),
    focusLabel,
    insight,
    planSubtitle,
  };
}
