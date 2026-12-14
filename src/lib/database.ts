import type { AppSettingsState, BiomarkerLog, BodyLog, Food, FoodHistoryEntry, FoodLog, Milestone, ProgressPhoto, Routine, SleepLog, WeightLog, Goals, Profile, SavedFood, WaterLog, CoachCheckin } from '../../shared/types';
import { buildFoodHistory, foodHistoryKey } from '../../shared/foodHistory';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../../shared/seed';
import { supabase } from './supabase';
export interface AccountData { logs: FoodLog[]; weights: WeightLog[]; goals: Goals; profile: Profile; completedDays: string[]; foodHistory: FoodHistoryEntry[]; savedFoods: SavedFood[]; waterLogs: WaterLog[]; coachCheckins: CoachCheckin[];
  sleepLogs: SleepLog[]; routines: Routine[];
  milestones: Milestone[]; bodyLogs: BodyLog[]; biomarkers: BiomarkerLog[]; progressPhotos: ProgressPhoto[]; appSettings: AppSettingsState }
export const DEFAULT_APP_SETTINGS: AppSettingsState = { language: 'English', unitSystem: 'metric', navigationStyle: 'floating', soundEffects: true, soundVolume: 0.7, dayCutoffHour: 0, dynamicCalories: true, fastingTracker: false, glassSizeMl: 250, waterUnit: 'ml', homeNutrients: [], wakingTime: '8:00 AM', sleepingTime: '11:00 PM', reminderFrequency: 3, automaticReminders: true, healthSourcePriority: ['Apple Health', 'Health Connect', 'Phone'] };
export const emptyExtras = () => ({ sleepLogs: [] as SleepLog[], routines: [] as Routine[], milestones: [] as Milestone[], bodyLogs: [] as BodyLog[], biomarkers: [] as BiomarkerLog[], progressPhotos: [] as ProgressPhoto[], appSettings: { ...DEFAULT_APP_SETTINGS } });
// PostgREST caps each response. Read every page so long-lived diaries remain complete.
async function readRows(table: string, userId: string, order: string) {
  if (!supabase) throw new Error('Cloud sync is not configured.');
  const rows = [];
  for (let from = 0; ; from += 500) {
    const result = await supabase.from(table).select('*').eq('user_id', userId).order(order).range(from, from + 499);
    if (result.error) return { data: rows, error: result.error };
    rows.push(...(result.data ?? []));
    if ((result.data?.length ?? 0) < 500) return { data: rows, error: null };
  }
}
export async function loadAccount(userId: string): Promise<AccountData> {
  if (!supabase) throw new Error('Cloud sync is not configured.');
  const [foods, weights, profile, days, history, routines, water, coach] = await Promise.all([
    readRows('food_logs', userId, 'id'),
    readRows('weight_logs', userId, 'logged_date'),
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    readRows('diary_days', userId, 'logged_date'),
    readRows('food_history', userId, 'food_key'),
    readRows('saved_foods', userId, 'id'),
    readRows('water_logs', userId, 'id'),
    readRows('coach_checkins', userId, 'week_start'),
  ]);
  const failure = foods.error || weights.error || profile.error || days.error || history.error || routines.error || water.error || coach.error;
  if (failure) throw new Error(failure.message);
  const p = profile.data;
  const logs: FoodLog[] = (foods.data ?? []).map(row => ({ id: row.id, name: row.food_name, brand: row.brand ?? undefined,
    date: row.logged_date, meal: row.meal_type, serving: row.serving_size, source: row.source,
    image: row.image_url ?? undefined, foodId: row.food_id ?? undefined, createdAt: row.created_at,
    macros: { calories: row.calories, protein: row.protein_g, carbs: row.carbs_g, fat: row.fat_g } }));
  const stored: FoodHistoryEntry[] = (history.data ?? []).map(row => ({ ...(row.food as Food), id: row.food_key, lastLoggedAt: row.last_logged_at, logCount: row.log_count }));
  const foodHistory = buildFoodHistory(logs, stored);
  // Backfill old diaries once before allowing deletion, preserving their personal history.
  const missing = foodHistory.filter(entry => { const old = stored.find(item => item.id === entry.id); return !old || old.logCount < entry.logCount || Date.parse(old.lastLoggedAt) < Date.parse(entry.lastLoggedAt); });
  for (let i = 0; i < missing.length; i += 500) {
    const { error } = await supabase.rpc('merge_food_history', { p_entries: missing.slice(i, i + 500).map(entry => ({ food_key: entry.id, food: foodSnapshot(entry), last_logged_at: entry.lastLoggedAt, log_count: entry.logCount })) });
    if (error) throw new Error(error.message);
  }
  return {
    ...emptyExtras(),
    logs, foodHistory,
    waterLogs: water.data.map(row => ({ id: row.id, date: row.logged_date, amountMl: row.amount_ml, createdAt: row.created_at })),
    coachCheckins: coach.data.map(mapCoachRow),
    savedFoods: (routines.data ?? []).map(row => ({ id: row.id, name: row.name, foods: row.foods as Food[], meal: row.meal_type, createdAt: row.created_at, updatedAt: row.updated_at })),
    weights: (weights.data ?? []).map(row => ({ id: row.id, date: row.logged_date, weight: row.weight_kg, note: row.note ?? undefined })),
    completedDays: (days.data ?? []).map(row => row.logged_date),
    goals: p ? { calories: p.daily_calorie_goal, protein: p.protein_goal_g, carbs: p.carbs_goal_g, fat: p.fat_goal_g } : DEFAULT_GOALS,
    profile: p ? { displayName: p.display_name, age: p.age, height: p.height_cm, weight: p.weight_kg, targetWeight: p.target_weight_kg,
      sex: p.sex, activity: p.activity_level, goal: p.goal, bodyFatPct: p.body_fat_pct ?? undefined, weeklyRateKg: p.weekly_rate_kg ?? undefined, onboardingCompleted: p.onboarding_completed ?? false } : DEFAULT_PROFILE,
  };
}
function mapCoachRow(row: Record<string, unknown>): CoachCheckin {
  return { weekStart: String(row.week_start), date: String(row.checked_date), previousGoals: row.previous_goals as Goals, goals: row.goals as Goals, adjustment: Number(row.adjustment), explanation: String(row.explanation), status: row.status as CoachCheckin['status'] };
}
export async function saveWater(userId: string, entry: WaterLog): Promise<void> {
  if (!supabase) throw new Error('Cloud sync is not configured.');
  const { error } = await supabase.from('water_logs').upsert({ id: entry.id, user_id: userId, logged_date: entry.date, amount_ml: entry.amountMl, created_at: entry.createdAt });
  if (error) throw new Error(error.message);
}
export async function removeWater(userId: string, entryId: string): Promise<void> {
  if (!supabase) throw new Error('Cloud sync is not configured.');
  const { error } = await supabase.from('water_logs').delete().eq('id', entryId).eq('user_id', userId);
  if (error) throw new Error(error.message);
}
export async function saveCoachCheckin(checkin: CoachCheckin): Promise<CoachCheckin> {
  if (!supabase) throw new Error('Cloud sync is not configured.');
  const { data, error } = await supabase.rpc('apply_coach_checkin', { p_checkin: checkin });
  if (error) throw new Error(error.message);
  return data as CoachCheckin;
}
export async function saveFood(userId: string, food: FoodLog): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.rpc('log_food', { p_log: { id: food.id, logged_date: food.date, meal_type: food.meal,
    food_name: food.name, food_id: food.foodId ?? null, brand: food.brand ?? null, serving_size: food.serving, source: food.source, image_url: food.image ?? null,
    calories: food.macros.calories, protein_g: food.macros.protein, carbs_g: food.macros.carbs, fat_g: food.macros.fat, created_at: food.createdAt }, p_food_key: foodHistoryKey(food), p_food: foodSnapshot(food) });
  if (error) throw new Error(error.message);
}
export async function removeFood(userId: string, id: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('food_logs').delete().eq('id', id).eq('user_id', userId);
  if (error) throw new Error(error.message);
}
export async function saveWeight(userId: string, weight: WeightLog): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('weight_logs').upsert({ id: weight.id, user_id: userId, logged_date: weight.date, weight_kg: weight.weight, note: weight.note ?? null }, { onConflict: 'user_id,logged_date' });
  if (error) throw new Error(error.message);
}
export async function removeWeight(userId: string, date: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('weight_logs').delete().eq('user_id', userId).eq('logged_date', date);
  if (error) throw new Error(error.message);
}
export async function saveGoals(userId: string, goals: Goals, profile: Profile): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('profiles').upsert({ id: userId, display_name: profile.displayName,
    daily_calorie_goal: goals.calories, protein_goal_g: goals.protein, carbs_goal_g: goals.carbs, fat_goal_g: goals.fat,
    age: profile.age, height_cm: profile.height, weight_kg: profile.weight, target_weight_kg: profile.targetWeight, sex: profile.sex, activity_level: profile.activity, goal: profile.goal, body_fat_pct: profile.bodyFatPct ?? null, weekly_rate_kg: profile.weeklyRateKg ?? null, onboarding_completed: profile.onboardingCompleted ?? false });
  if (error) throw new Error(error.message);
}
export function foodSnapshot(food: Food): Food {
  return { id: foodHistoryKey(food), name: food.name, brand: food.brand, foodId: food.foodId, serving: food.serving, source: food.source, image: food.image, photoId: food.photoId, waterMl: food.waterMl, favorite: food.favorite, macros: { ...food.macros } };
}
export async function saveRoutine(userId: string, routine: SavedFood): Promise<void> {
  if (!supabase) throw new Error('Cloud sync is not configured.');
  const { error } = await supabase.from('saved_foods').upsert({ id: routine.id, user_id: userId, name: routine.name, foods: routine.foods.map(foodSnapshot), meal_type: routine.meal, created_at: routine.createdAt, updated_at: routine.updatedAt });
  if (error) throw new Error(error.message);
}
export async function removeRoutine(userId: string, id: string): Promise<void> {
  if (!supabase) throw new Error('Cloud sync is not configured.');
  const { error } = await supabase.from('saved_foods').delete().eq('user_id', userId).eq('id', id);
  if (error) throw new Error(error.message);
}
export async function saveDayComplete(userId: string, date: string, complete: boolean): Promise<void> {
  if (!supabase) return;
  const result = complete
    ? await supabase.from('diary_days').upsert({ user_id: userId, logged_date: date }, { onConflict: 'user_id,logged_date' })
    : await supabase.from('diary_days').delete().eq('user_id', userId).eq('logged_date', date);
  if (result.error) throw new Error(result.error.message);
}
