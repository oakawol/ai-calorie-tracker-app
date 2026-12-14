import { shiftDate } from './dates';
import { balanceScores } from './insights';
import { fiberGoalG, foodWaterEstimateMl, sumMacros, waterGoalMl } from './nutrition';
import type { FoodLog, Goals, Profile, SleepLog, Streak, WaterLog, WeightLog, WorkoutLog } from './types';

export interface ChatContextInput {
  today: string;
  profile: Profile;
  goals: Goals;
  logs: readonly FoodLog[];
  waterLogs: readonly WaterLog[];
  weights: readonly WeightLog[];
  workouts: readonly WorkoutLog[];
  sleepLogs: readonly SleepLog[];
  streak: Streak;
  steps: number | null;
  sleepHours: number | null;
  fiberG: number;
}

const round = (value: number) => Math.round(value);
const oneDecimal = (value: number) => Math.round(value * 10) / 10;
const clean = (value: string, max: number) => value.replace(/\s+/g, ' ').trim().slice(0, max);

function waterForDay(input: ChatContextInput, date: string): number {
  const logged = input.waterLogs.filter(log => log.date === date).reduce((sum, log) => sum + log.amountMl, 0);
  const fromFood = input.logs
    .filter(log => log.date === date)
    .reduce((sum, log) => sum + (log.waterMl ?? foodWaterEstimateMl(log.name, log.macros.calories)), 0);
  return round(logged + fromFood);
}

function goalText(profile: Profile): string {
  if (profile.goal === 'lose') return 'lose weight';
  if (profile.goal === 'gain') return 'gain weight';
  return 'maintain weight';
}

/**
 * Compact smart summary for AI Chat. Only totals and short labels travel.
 * Raw diary rows and photos never leave the phone through this builder.
 */
export function buildChatContext(input: ChatContextInput): string {
  const { profile, goals, today } = input;
  const entries = input.logs.filter(log => log.date === today);
  const total = sumMacros(entries);
  let fiberGoal = goals.fiber ?? profile.fiberGoalG ?? 0;
  if (!fiberGoal) { try { fiberGoal = fiberGoalG(profile); } catch { fiberGoal = 30; } }
  let waterGoal = goals.waterMl ?? profile.waterGoalMl ?? 0;
  if (!waterGoal) { try { waterGoal = waterGoalMl(profile); } catch { waterGoal = 2500; } }
  const water = waterForDay(input, today);
  const stepsGoal = profile.dailyStepsGoal ?? 10000;
  const sleepGoal = profile.sleepGoalHours ?? 8;
  const todayWorkouts = input.workouts.filter(workout => workout.date === today);
  const scores = balanceScores({
    entries: [...entries],
    goals,
    waterMl: water,
    waterTargetMl: waterGoal,
    fiberG: input.fiberG,
    steps: input.steps,
    stepsGoal,
    sleepMinutes: input.sleepHours === null ? null : round(input.sleepHours * 60),
    workouts: todayWorkouts.length ? todayWorkouts.length : null,
  });
  const latestWeight = [...input.weights].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  const meals = entries.slice(0, 8).map(log => `${log.meal} ${clean(log.name, 48)} ${round(log.macros.calories)} kcal P${round(log.macros.protein)}g`);
  const workoutText = todayWorkouts.length
    ? todayWorkouts.slice(0, 4).map(workout => `${clean(workout.title, 40)} ${round(workout.minutes)} min ${round(workout.calories)} kcal`).join('; ')
    : 'none logged today';
  const recent: string[] = [];
  for (let back = 1; back <= 6; back += 1) {
    const date = shiftDate(today, -back);
    const dayEntries = input.logs.filter(log => log.date === date);
    if (!dayEntries.length) continue;
    const dayTotal = sumMacros(dayEntries);
    const dayWorkouts = input.workouts.filter(workout => workout.date === date);
    const daySleep = input.sleepLogs.find(log => log.date === date);
    recent.push(
      `${date}: ${round(dayTotal.calories)} kcal P${round(dayTotal.protein)}g water ${waterForDay(input, date)} ml workouts ${dayWorkouts.length}${daySleep ? ` sleep ${oneDecimal(daySleep.hours)}h` : ''}`,
    );
  }
  const lines = [
    `Date: ${today}`,
    `Profile: ${clean(profile.displayName, 40) || 'user'}, age ${profile.age}, ${profile.sex}, height ${round(profile.height)} cm, weight ${oneDecimal(latestWeight?.weight ?? profile.weight)} kg, target weight ${oneDecimal(profile.targetWeight)} kg, goal ${goalText(profile)}${profile.weeklyRateKg ? ` at ${profile.weeklyRateKg} kg per week` : ''}, activity factor ${profile.activity}.`,
    `Daily targets: ${round(goals.calories)} kcal, protein ${round(goals.protein)} g, carbs ${round(goals.carbs)} g, fat ${round(goals.fat)} g, fiber ${round(fiberGoal)} g, water ${round(waterGoal)} ml, steps ${stepsGoal}, sleep ${sleepGoal} hours.`,
    `Today food: ${round(total.calories)} kcal eaten, ${round(goals.calories - total.calories)} kcal left, protein ${round(total.protein)} g, carbs ${round(total.carbs)} g, fat ${round(total.fat)} g, fiber ${round(input.fiberG)} g.`,
    `Today meals: ${meals.length ? meals.join('; ') : 'nothing logged yet'}.`,
    `Today water: ${water} ml of ${round(waterGoal)} ml including food water.`,
    `Today steps: ${input.steps === null ? 'not connected or not available' : `${input.steps} of ${stepsGoal}`}.`,
    `Today workout: ${workoutText}.`,
    `Sleep last night: ${input.sleepHours === null ? 'not logged' : `${oneDecimal(input.sleepHours)} hours`}. Recovery score ${scores.recovery} of 100. Nutrition score ${scores.nutrition} of 100. Activity score ${scores.activity} of 100.`,
    `Streak: ${input.streak.current} days current, ${input.streak.longest} days longest.`,
    `Recent days: ${recent.length ? recent.join(' | ') : 'no earlier logged days in the last week'}.`,
  ];
  return lines.join('\n').slice(0, 3500);
}
