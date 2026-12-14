import { localDate } from './dates';
import { fiberGoalG, sumMacros } from './nutrition';
import type { FoodLog, Goals, Profile } from './types';

export interface WidgetSnapshot {
  date: string;
  caloriesLeft: number;
  caloriesGoal: number;
  caloriesEaten: number;
  proteinLeft: number;
  proteinGoal: number;
  proteinEaten: number;
  fiberValue: number;
  fiberGoal: number;
  fiberEaten: number;
  fiberOver: boolean;
  theme: string;
  avatarId: string;
  updatedAt: string;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

export function buildWidgetSnapshot(input: {
  logs: readonly FoodLog[];
  goals: Goals;
  profile: Profile;
  theme?: string;
  date?: string;
  now?: Date;
}): WidgetSnapshot {
  const date = input.date ?? localDate(input.now);
  const entries = input.logs.filter(log => log.date === date);
  const total = sumMacros(entries);
  let fiberGoal = input.goals.fiber ?? input.profile.fiberGoalG ?? 0;
  if (!fiberGoal) {
    try { fiberGoal = fiberGoalG(input.profile); } catch { fiberGoal = 30; }
  }
  const fiberEaten = round1(entries.reduce((sum, entry) => sum + Math.max(0, entry.fiber ?? 0), 0));
  const caloriesGoal = Math.max(1, Math.round(input.goals.calories || 2000));
  const proteinGoal = Math.max(1, round1(input.goals.protein || 100));
  fiberGoal = Math.max(1, round1(fiberGoal));
  return {
    date,
    caloriesLeft: Math.round(Math.abs(caloriesGoal - total.calories)),
    caloriesGoal,
    caloriesEaten: Math.round(total.calories),
    proteinLeft: round1(Math.abs(proteinGoal - total.protein)),
    proteinGoal,
    proteinEaten: round1(total.protein),
    fiberValue: round1(Math.abs(fiberGoal - fiberEaten)),
    fiberGoal,
    fiberEaten,
    fiberOver: fiberEaten > fiberGoal,
    theme: input.theme ?? 'stardew_dark',
    avatarId: input.profile.avatarId ?? 'male-01',
    updatedAt: (input.now ?? new Date()).toISOString(),
  };
}

export function widgetRingFraction(eaten: number, goal: number): number {
  if (!Number.isFinite(eaten) || !Number.isFinite(goal) || goal <= 0) return 0;
  return Math.max(0, Math.min(1, eaten / goal));
}
