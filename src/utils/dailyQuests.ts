export type CropStage = 0 | 1 | 2 | 3; // 0: seed, 1: sprout, 2: bloom, 3: golden harvest

export interface DailyQuest {
  id: 'first_meal' | 'protein' | 'hydration' | 'balance';
  title: string;
  cropName: string;
  cropColor: string;
  progress: number; // 0..1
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
  const waterGoal = input.waterGoalMl ?? 2000;

  const firstMealDone = input.mealsLogged >= 1;
  const firstMealProg = firstMealDone ? 1 : 0;

  const proteinTarget = Math.max(1, input.proteinGoal * 0.9);
  const proteinProg = Math.min(1, input.protein / proteinTarget);
  const proteinDone = input.protein >= proteinTarget;

  const waterProg = Math.min(1, input.waterMl / Math.max(1, waterGoal));
  const waterDone = input.waterMl >= waterGoal;

  const calRatio = input.calorieGoal > 0 ? input.calories / input.calorieGoal : 0;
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
      detail: `${Math.round(input.protein)} / ${Math.round(proteinTarget)}g protein`,
    },
    {
      id: 'hydration',
      title: 'Morning Dew',
      cropName: 'Moonflower',
      cropColor: '#60A5FA',
      progress: waterProg,
      stage: progressToStage(waterProg, waterDone),
      completed: waterDone,
      detail: `${input.waterMl} / ${waterGoal} ml water`,
    },
    {
      id: 'balance',
      title: 'In Balance',
      cropName: 'Starfruit',
      cropColor: '#4ADE80',
      progress: balanceProg,
      stage: progressToStage(balanceProg, balanceDone),
      completed: balanceDone,
      detail: `${Math.round(input.calories)} / ${Math.round(input.calorieGoal)} kcal (85–110%)`,
    },
  ];

  return {
    quests,
    completedCount: quests.filter((q) => q.completed).length,
  };
}
