import { diaryDateFor, normalizeDayCutoffHour } from './appSettingsLogic';
import { resolveFiberGoalG, sumMacros } from './nutrition';
import type { FoodLog, Goals, Profile } from './types';

export interface WidgetSnapshot {
  date: string;
  caloriesLeft: number;
  caloriesGoal: number;
  /** Base goal without step extra. Native new day reset uses this. */
  baseCaloriesGoal: number;
  caloriesEaten: number;
  proteinLeft: number;
  proteinGoal: number;
  proteinEaten: number;
  fiberValue: number;
  fiberGoal: number;
  fiberEaten: number;
  fiberOver: boolean;
  fiberKnown: boolean;
  /** Diary day cutoff hour, zero to six. Native widgets use it for reset. */
  dayCutoffHour: number;
  caloriesState: 'LEFT' | 'OVER' | 'DONE';
  proteinState: 'LEFT' | 'EXTRA' | 'DONE';
  fiberState: 'LEFT' | 'EXTRA' | 'DONE' | 'UNKNOWN';
  theme: string;
  avatarId: string;
  updatedAt: string;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

export function buildWidgetSnapshot(input: {
  logs: readonly FoodLog[];
  goals: Goals;
  baseGoals?: Goals;
  profile: Profile;
  theme?: string;
  date?: string;
  now?: Date;
  fiberEaten?: number;
  fiberKnown?: boolean;
  dayCutoffHour?: number;
}): WidgetSnapshot {
  const now = input.now ?? new Date();
  const dayCutoffHour = normalizeDayCutoffHour(input.dayCutoffHour ?? 0);
  const date = input.date ?? diaryDateFor(now, dayCutoffHour);
  const entries = input.logs.filter(log => log.date === date);
  const total = sumMacros(entries);
  // Same fiber goal source as Today, Nutrition and Profile, so a
  // custom profile goal wins over a stale saved goal on the widget too.
  let fiberGoal = resolveFiberGoalG(input.profile, input.goals);
  const derivedFiberEaten = entries.reduce((sum, entry) => {
    const raw = entry.fiber ?? entry.micronutrients?.fiber_g;
    return sum + (typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0);
  }, 0);
  const fiberEaten = round1(input.fiberEaten !== undefined && Number.isFinite(input.fiberEaten)
    ? Math.max(0, input.fiberEaten)
    : derivedFiberEaten);
  // False means fiber is unknown, not zero. No entries means zero is
  // known. Partial coverage is still unknown as a total, so every entry
  // must carry a fiber value before the widget shows an exact number.
  const fiberKnown = input.fiberKnown ?? entries.every(entry => {
    const value = entry.fiber ?? entry.micronutrients?.fiber_g;
    return value !== undefined && Number.isFinite(value) && value >= 0;
  });
  const caloriesGoal = Math.max(1, Math.round(input.goals.calories || 2000));
  const baseCaloriesGoal = Math.max(1, Math.round(input.baseGoals?.calories || caloriesGoal));
  const proteinGoal = Math.max(1, round1(input.goals.protein || 100));
  fiberGoal = Math.max(1, round1(fiberGoal));
  // State and left value use the same rounded eaten value that the
  // widget shows. A raw total just below or above goal must never
  // read as 0 LEFT or 0 OVER. It reads as 0 DONE.
  const caloriesEaten = Math.round(total.calories);
  const proteinEaten = round1(total.protein);
  return {
    date,
    caloriesLeft: Math.abs(caloriesGoal - caloriesEaten),
    caloriesGoal,
    baseCaloriesGoal,
    caloriesEaten,
    proteinLeft: round1(Math.abs(proteinGoal - proteinEaten)),
    proteinGoal,
    proteinEaten,
    fiberValue: round1(Math.abs(fiberGoal - fiberEaten)),
    fiberGoal,
    fiberEaten,
    fiberOver: fiberKnown && fiberEaten > fiberGoal,
    fiberKnown,
    dayCutoffHour,
    // Exact goal is done, not zero left. Protein and fiber above goal
    // are extra, not over. Calories above goal stay over.
    caloriesState: caloriesEaten > caloriesGoal ? 'OVER' : caloriesEaten === caloriesGoal ? 'DONE' : 'LEFT',
    proteinState: proteinEaten > proteinGoal ? 'EXTRA' : proteinEaten === proteinGoal ? 'DONE' : 'LEFT',
    fiberState: !fiberKnown ? 'UNKNOWN' : fiberEaten > fiberGoal ? 'EXTRA' : fiberEaten === fiberGoal ? 'DONE' : 'LEFT',
    theme: input.theme === 'light' ? 'light' : 'pure_dark',
    avatarId: /^(male|female)-\d{2}$/.test(input.profile.avatarId ?? '')
      ? input.profile.avatarId!
      : 'male-01',
    updatedAt: now.toISOString(),
  };
}

/**
 * Dedupe key for widget sync.
 * The updatedAt stamp changes on every build so it stays out.
 * Equal nutrition must never rewrite the native snapshot.
 */
export function widgetSnapshotSyncKey(snapshot: WidgetSnapshot): string {
  const { updatedAt: _updatedAt, ...rest } = snapshot;
  return JSON.stringify(rest);
}

export function widgetRingFraction(eaten: number, goal: number): number {
  if (!Number.isFinite(eaten) || !Number.isFinite(goal) || goal <= 0) return 0;
  return Math.max(0, Math.min(1, eaten / goal));
}
