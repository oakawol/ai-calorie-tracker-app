import { formatWaterPairMl, type WaterUnit } from '../../shared/appSettingsLogic';

export type CropStage = 0 | 1 | 2 | 3; // 0: seed, 1: sprout, 2: bloom, 3: golden harvest

export interface DailyQuest {
  id: 'first_meal' | 'protein' | 'hydration' | 'balance';
  title: string;
  cropName: string;
  cropColor: string;
  progress: number; // 0..1
  /** True when progress is a floor, so percent shows at least. */
  progressIsFloor?: boolean;
  stage: CropStage;
  completed: boolean;
  detail: string;
}

export interface DailyQuestsInput {
  calories: number;
  calorieGoal: number;
  protein: number;
  proteinGoal: number;
  waterMl: number;
  waterGoalMl?: number;
  /** True when some food water is unknown, so the total is a floor. */
  waterIsFloor?: boolean;
  /** Shown water unit. The quest follows the same choice as Home. */
  waterUnit?: WaterUnit;
  mealsLogged: number;
}

export function progressToStage(progress: number, completed: boolean): CropStage {
  if (completed || progress >= 1) return 3;
  if (progress >= 0.65) return 2;
  if (progress > 0.15) return 1;
  return 0;
}

export function computeDailyQuests(input: DailyQuestsInput): {
  quests: DailyQuest[];
  completedCount: number;
} {
  const finiteOr = (value: number | undefined, fallback: number) => Number.isFinite(value) ? Math.max(0, value as number) : fallback;
  const waterGoal = finiteOr(input.waterGoalMl, 2000) || 2000;
  const proteinGoal = finiteOr(input.proteinGoal, 0);
  const calorieGoal = finiteOr(input.calorieGoal, 0);
  const protein = finiteOr(input.protein, 0);
  const waterMl = finiteOr(input.waterMl, 0);
  const calories = finiteOr(input.calories, 0);

  const firstMealDone = input.mealsLogged >= 1;
  const firstMealProg = firstMealDone ? 1 : 0;

  const proteinTarget = Math.max(1, proteinGoal * 0.9);
  const proteinProg = proteinGoal > 0 ? Math.min(1, protein / proteinTarget) : 0;
  const proteinDone = proteinGoal > 0 && protein >= proteinTarget;

  const waterProg = Math.min(1, waterMl / Math.max(1, waterGoal));
  const waterDone = waterMl >= waterGoal;

  const calRatio = calorieGoal > 0 ? calories / calorieGoal : 0;
  const balanceDone = calRatio >= 0.85 && calRatio <= 1.1;
  const balanceProg = balanceDone
    ? 1
    : calRatio < 0.85
      ? Math.max(0, calRatio / 0.85)
      : Math.max(0, 1 - (calRatio - 1.1));

  const quests: DailyQuest[] = [
    {
      id: 'first_meal',
      title: 'First Harvest',
      cropName: 'Sunberry',
      cropColor: '#FF6B4A',
      progress: firstMealProg,
      stage: progressToStage(firstMealProg, firstMealDone),
      completed: firstMealDone,
      detail: firstMealDone ? 'Meal logged today!' : 'Log your 1st meal to sprout',
    },
    {
      id: 'protein',
      title: 'Protein Power',
      cropName: 'Golden Wheat',
      cropColor: '#FBBF24',
      progress: proteinProg,
      stage: progressToStage(proteinProg, proteinDone),
      completed: proteinDone,
      detail: `${Math.round(protein)} / ${Math.round(proteinTarget)}g protein`,
    },
    {
      id: 'hydration',
      title: 'Morning Dew',
      cropName: 'Moonflower',
      cropColor: '#60A5FA',
      progress: waterProg,
      progressIsFloor: Boolean(input.waterIsFloor) && !waterDone,
      stage: progressToStage(waterProg, waterDone),
      completed: waterDone,
      detail: input.waterUnit === 'floz'
        ? `${input.waterIsFloor ? '≥' : ''}${formatWaterPairMl(waterMl, waterGoal, 'floz')} water${input.waterIsFloor ? ' known so far' : ''}`
        : `${input.waterIsFloor ? '≥' : ''}${Math.round(waterMl)} / ${Math.round(waterGoal)} ml water${input.waterIsFloor ? ' known so far' : ''}`,
    },
    {
      id: 'balance',
      title: 'In Balance',
      cropName: 'Starfruit',
      cropColor: '#4ADE80',
      progress: balanceProg,
      stage: progressToStage(balanceProg, balanceDone),
      completed: balanceDone,
      detail: `${Math.round(calories)} / ${Math.round(calorieGoal)} kcal (85 to 110%)`,
    },
  ];

  return {
    quests,
    completedCount: quests.filter((q) => q.completed).length,
  };
}
