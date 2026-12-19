import { describe, expect, it } from 'vitest';
import { computeDailyQuests, progressToStage } from '../src/utils/dailyQuests';

describe('Stardew Daily Quests & Cozy Pixel Garden', () => {
  it('maps progress to seed, sprout, bloom, and harvest stages', () => {
    expect(progressToStage(0, false)).toBe(0);
    expect(progressToStage(0.3, false)).toBe(1);
    expect(progressToStage(0.7, false)).toBe(2);
    expect(progressToStage(1, true)).toBe(3);
  });

  it('computes 0/4 when nothing is logged and 4/4 on a balanced day', () => {
    const empty = computeDailyQuests({
      calories: 0,
      calorieGoal: 2000,
      protein: 0,
      proteinGoal: 140,
      waterMl: 0,
      mealsLogged: 0,
    });
    expect(empty.completedCount).toBe(0);
    expect(empty.quests.every((q) => q.stage === 0)).toBe(true);

    const full = computeDailyQuests({
      calories: 1950,
      calorieGoal: 2000,
      protein: 135,
      proteinGoal: 140,
      waterMl: 2000,
      mealsLogged: 3,
    });
    expect(full.completedCount).toBe(4);
    expect(full.quests.every((q) => q.completed && q.stage === 3)).toBe(true);
  });

  it('does not complete quests on zero or NaN goals', () => {
    const result = computeDailyQuests({
      calories: 0,
      calorieGoal: Number.NaN,
      protein: 0,
      proteinGoal: 0,
      waterMl: 0,
      waterGoalMl: 0,
      mealsLogged: 0,
    });
    expect(result.completedCount).toBe(0);
    expect(result.quests.every((q) => Number.isFinite(q.progress) && !q.detail.includes('NaN'))).toBe(true);
  });
});
