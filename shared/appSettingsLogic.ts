import { calendarDayNumber, localDate, parseLocalDate, shiftDate } from './dates';
import { stepsKcal } from './nutrition';
import type { AppSettingsState, FoodLog, Goals, Macros, Profile, WeightLog } from './types';

export type UnitSystem = AppSettingsState['unitSystem'];
export type WaterUnit = AppSettingsState['waterUnit'];

export const KG_TO_LB = 2.2046226218;
export const CM_TO_IN = 0.3937007874;
export const ML_TO_FLOZ = 0.0338140226;

const finite = (value: number, fallback = 0) => Number.isFinite(value) ? value : fallback;
const trim = (value: number, digits = 1) => {
  const fixed = finite(value).toFixed(digits);
  const trimmed = fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
  return trimmed === '-0' ? '0' : trimmed;
};


/**
 * Settings search in plain words. Small joining words never block a
 * match, so date of birth finds Personal Info and change my
 * password finds Reset Password. Punctuation and dashes in the
 * search split into plain words too.
 */
const SETTINGS_SEARCH_FILLER = new Set(['a', 'an', 'and', 'for', 'in', 'my', 'of', 'on', 'the', 'to']);
export function settingsSearchMatches(section: string, keywords: string, search: string): boolean {
  const tokens = search.toLowerCase().split(/[^a-z0-9]+/).filter(token => token && !SETTINGS_SEARCH_FILLER.has(token));
  if (!tokens.length) return true;
  const haystack = `${section} ${keywords}`.toLowerCase();
  return tokens.every(token => haystack.includes(token));
}

export function weightValueKg(kg: number, unit: UnitSystem): number {
  return unit === 'imperial' ? finite(kg) * KG_TO_LB : finite(kg);
}
export function weightKgFromInput(value: number, unit: UnitSystem): number {
  return unit === 'imperial' ? finite(value) / KG_TO_LB : finite(value);
}
export function formatWeightKg(kg: number, unit: UnitSystem, digits = 1): string {
  return `${trim(weightValueKg(kg, unit), digits)} ${unit === 'imperial' ? 'lb' : 'kg'}`;
}
export function heightValueCm(cm: number, unit: UnitSystem): number {
  return unit === 'imperial' ? finite(cm) * CM_TO_IN : finite(cm);
}
export function heightCmFromInput(value: number, unit: UnitSystem): number {
  return unit === 'imperial' ? finite(value) / CM_TO_IN : finite(value);
}
export function formatHeightCm(cm: number, unit: UnitSystem): string {
  if (unit === 'metric') return `${Math.round(finite(cm))} cm`;
  const totalInches = Math.round(heightValueCm(cm, unit));
  return `${Math.floor(totalInches / 12)} ft ${totalInches % 12} in`;
}
export function formatLengthCm(cm: number, unit: UnitSystem): string {
  return unit === 'imperial' ? `${trim(heightValueCm(cm, unit))} in` : `${trim(cm)} cm`;
}
export function lengthCmFromInput(value: number, unit: UnitSystem): number {
  return heightCmFromInput(value, unit);
}

/**
 * Convert one typed length draft when the unit system changes.
 * Blank or invalid text stays as typed.
 * Body fat percent never uses this helper.
 */
export function convertLengthDraft(
  draft: string,
  fromUnit: UnitSystem,
  toUnit: UnitSystem,
): string {
  if (fromUnit === toUnit || !draft.trim()) return draft;
  const value = Number(draft);
  if (!Number.isFinite(value)) return draft;
  const cm = lengthCmFromInput(value, fromUnit);
  return trim(heightValueCm(cm, toUnit), 1);
}
export function formatDistanceKm(km: number, unit: UnitSystem): string {
  return unit === 'imperial' ? `${trim(finite(km) * 0.6213711922, 2)} mi` : `${trim(km, 2)} km`;
}
export function weeklyRateValueKg(kg: number, unit: UnitSystem): number {
  return weightValueKg(kg, unit);
}
export function weeklyRateKgFromInput(value: number, unit: UnitSystem): number {
  return weightKgFromInput(value, unit);
}

export function waterValueMl(ml: number, unit: WaterUnit): number {
  return unit === 'floz' ? finite(ml) * ML_TO_FLOZ : finite(ml);
}
export function waterMlFromInput(value: number, unit: WaterUnit): number {
  return unit === 'floz' ? finite(value) / ML_TO_FLOZ : finite(value);
}
export function formatWaterMl(ml: number, unit: WaterUnit, style: 'compact' | 'full' = 'full'): string {
  if (unit === 'floz') return `${trim(waterValueMl(ml, unit), style === 'compact' ? 0 : 1)} fl oz`;
  if (style === 'compact' && Math.abs(ml) >= 1000) return `${trim(ml / 1000, 1)} L`;
  return `${Math.round(finite(ml)).toLocaleString()} ml`;
}
export function formatWaterPairMl(totalMl: number, goalMl: number, unit: WaterUnit): string {
  // Pair rounding must never make an unfinished goal look finished,
  // an over goal total look exact, or a real drink look like zero.
  // Add decimal places only when the short form would hide that gap.
  const total = unit === 'floz' ? waterValueMl(totalMl, unit) : finite(totalMl) / 1000;
  const goal = unit === 'floz' ? waterValueMl(goalMl, unit) : finite(goalMl) / 1000;
  let digits = 1;
  while (digits < 3) {
    const shownTotal = Number(total.toFixed(digits));
    const shownGoal = Number(goal.toFixed(digits));
    const hidesGap = total !== goal && shownTotal === shownGoal;
    const hidesDrink = total > 0 && shownTotal === 0;
    if (!hidesGap && !hidesDrink) break;
    digits += 1;
  }
  return `${trim(total, digits)} / ${trim(goal, digits)} ${unit === 'floz' ? 'fl oz' : 'L'}`;
}

/**
 * Extra nutrients that can be picked for Home. Calories, protein,
 * fiber, carbs, fats, sugar and water already sit on Home, so a legacy
 * pick of one of those must not duplicate a card or eat a pick slot.
 */
export const HOME_NUTRIENT_PICKS = [
  'Sodium', 'Iron', 'Calcium', 'Vitamin C', 'Vitamin D', 'Potassium', 'Magnesium',
] as const;

/**
 * Diary data can arrive from an older build or another device with values
 * this build never writes. Coerce every setting to a safe value so one bad
 * field cannot crash Settings or silently disable a consumer.
 */
export function normalizeAppSettings(
  raw: Partial<AppSettingsState> | null | undefined,
  defaults: AppSettingsState,
): AppSettingsState {
  const value = (raw ?? {}) as Record<string, unknown>;
  const bool = (key: string, fallback: boolean) => typeof value[key] === 'boolean' ? value[key] as boolean : fallback;
  const num = (key: string, fallback: number, min: number, max: number) => {
    const parsed = value[key];
    return typeof parsed === 'number' && Number.isFinite(parsed)
      ? Math.max(min, Math.min(max, parsed))
      : fallback;
  };
  const clock = (key: string, fallback: string) => {
    const parsed = value[key];
    return typeof parsed === 'string' && isValidClockTime(parsed) ? parsed.trim() : fallback;
  };
  return {
    language: typeof value.language === 'string' && value.language.trim() ? value.language : defaults.language,
    unitSystem: value.unitSystem === 'imperial' ? 'imperial' : 'metric',
    navigationStyle: value.navigationStyle === 'classic' ? 'classic' : 'floating',
    soundEffects: bool('soundEffects', defaults.soundEffects),
    soundVolume: num('soundVolume', defaults.soundVolume, 0, 1),
    dayCutoffHour: normalizeDayCutoffHour(num('dayCutoffHour', defaults.dayCutoffHour, 0, 6)),
    dynamicCalories: bool('dynamicCalories', defaults.dynamicCalories),
    fastingTracker: bool('fastingTracker', defaults.fastingTracker),
    fastingTargetHours: [12, 14, 16].includes(value.fastingTargetHours as number)
      ? value.fastingTargetHours as number
      : defaults.fastingTargetHours ?? 14,
    glassSizeMl: [100, 150, 200, 250, 300].includes(value.glassSizeMl as number)
      ? value.glassSizeMl as number
      : defaults.glassSizeMl,
    waterUnit: value.waterUnit === 'floz' ? 'floz' : 'ml',
    homeNutrients: Array.isArray(value.homeNutrients)
      ? [...new Set(value.homeNutrients.filter(
        (item): item is string => typeof item === 'string'
          && (HOME_NUTRIENT_PICKS as readonly string[]).includes(item),
      ))].slice(0, 2)
      : [...defaults.homeNutrients].filter(
        item => (HOME_NUTRIENT_PICKS as readonly string[]).includes(item),
      ).slice(0, 2),
    wakingTime: clock('wakingTime', defaults.wakingTime),
    sleepingTime: clock('sleepingTime', defaults.sleepingTime),
    reminderFrequency: Math.round(num('reminderFrequency', defaults.reminderFrequency, 1, 6)),
    automaticReminders: bool('automaticReminders', defaults.automaticReminders),
    healthSourcePriority: Array.isArray(value.healthSourcePriority)
      ? [...new Set(value.healthSourcePriority.filter((item): item is string => typeof item === 'string'))]
      : [...defaults.healthSourcePriority],
  };
}

/**
 * Age in whole years for a YYYY-MM-DD date of birth, judged on the local
 * calendar day. Parsing as UTC keeps IST mornings from shifting the day.
 * Returns null for a malformed, impossible or future date.
 */
export function ageFromDateOfBirth(dob: string, today: Date = new Date()): number | null {
  const text = String(dob ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const parsed = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) return null;
  const birthYear = parsed.getUTCFullYear();
  const birthMonth = parsed.getUTCMonth();
  const birthDay = parsed.getUTCDate();
  let age = today.getFullYear() - birthYear;
  const birthdayPassed = today.getMonth() > birthMonth
    || (today.getMonth() === birthMonth && today.getDate() >= birthDay);
  if (!birthdayPassed) age -= 1;
  return age < 0 ? null : age;
}

export function isValidWeightKg(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value >= 30 && value <= 400;
}
/** Restored weight rows can contain invalid calendar dates. Match Progress's
 * chart cutoff and keep those rows from becoming a journey endpoint or
 * updating the account's current weight after a sync. */
function validWeightDate(date: string): boolean {
  try { calendarDayNumber(date); return true; } catch { return false; }
}
/** First/last valid history weights. Only potential extrema need date
 * validation; canonical YYYY-MM-DD values compare in calendar order. */
export function weightHistoryBounds(weights: readonly WeightLog[], today: string): { first?: number; last?: number } {
  let firstDate: string | undefined, lastDate: string | undefined;
  let first: number | undefined, last: number | undefined;
  for (const entry of weights) {
    const date = entry.date, weight = entry.weight;
    if (typeof date !== 'string' || date > today || !isValidWeightKg(weight)) continue;
    const earlier = firstDate === undefined || date < firstDate;
    const later = lastDate === undefined || date >= lastDate;
    if ((!earlier && !later) || !validWeightDate(date)) continue;
    if (earlier) { firstDate = date; first = weight; }
    if (later) { lastDate = date; last = weight; }
  }
  return { first, last };
}
/** Last valid weight on or before today. Same-day ties keep the last
 * supplied record, without copying and sorting the user's history. */
export function latestPastWeight(weights: readonly WeightLog[], today: string): WeightLog | undefined {
  let latest: WeightLog | undefined;
  let latestDate = '';
  for (const entry of weights) {
    const date = entry.date;
    if (typeof date !== 'string' || date > today || !isValidWeightKg(entry.weight)) continue;
    if ((!latest || date >= latestDate) && validWeightDate(date)) {
      latest = entry;
      latestDate = date;
    }
  }
  return latest;
}
export function ageToSyncFromDob(dob: string, currentAge: number, today: Date = new Date()): number | null {
  const age = ageFromDateOfBirth(dob, today);
  return age !== null && age >= 18 && age <= 100 && age !== currentAge ? age : null;
}
export function normalizeDayCutoffHour(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(6, Math.round(value))) : 0;
}
export function diaryDateFor(now: Date = new Date(), cutoffHour = 0): string {
  // The cutoff is a local clock time, even on 23- and 25-hour days.
  const boundary = new Date(now);
  boundary.setHours(normalizeDayCutoffHour(cutoffHour), 0, 0, 0);
  const today = localDate(now);
  return now < boundary ? shiftDate(today, -1) : today;
}
export function diaryDayWindow(date: string, cutoffHour = 0): { start: Date; end: Date } {
  const start = parseLocalDate(date);
  // Resolve each boundary independently. A skipped hour on the first
  // morning must not shift the next morning's cutoff.
  const end = parseLocalDate(shiftDate(date, 1));
  const hour = normalizeDayCutoffHour(cutoffHour);
  start.setHours(hour, 0, 0, 0);
  end.setHours(hour, 0, 0, 0);
  return { start, end };
}
export interface PersonalInfo { phone: string; dob: string }
export function parsePersonalInfo(raw: string | null): PersonalInfo | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { phone?: unknown; dob?: unknown };
    if (!value || typeof value !== 'object') return null;
    return {
      phone: typeof value.phone === 'string' ? value.phone : '',
      dob: typeof value.dob === 'string' ? value.dob : '',
    };
  } catch { return null; }
}
export function mergeClaimedGuestPersonalInfo(
  account: PersonalInfo | null,
  guest: PersonalInfo,
): PersonalInfo {
  return {
    phone: account?.phone.trim() ? account.phone : guest.phone,
    dob: account?.dob.trim() ? account.dob : guest.dob,
  };
}
export function healthExportTimestamp(log: Pick<FoodLog, 'date' | 'createdAt'>): Date {
  const created = new Date(log.createdAt);
  if (Number.isFinite(created.getTime())) {
    const createdDate = localDate(created);
    const nextDiaryDate = shiftDate(log.date, 1);
    if (createdDate === log.date || (createdDate === nextDiaryDate && created.getHours() < 6)) return created;
  }
  return parseLocalDate(log.date);
}

export function isValidClockTime(value: string): boolean {
  const text = String(value ?? '').trim().toUpperCase();
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/.exec(text);
  if (!match) return false;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (minute > 59) return false;
  return match[3] ? hour >= 1 && hour <= 12 : hour <= 23;
}
export function parseClockTime(value: string, fallbackMinutes = 8 * 60): number {
  const text = String(value ?? '').trim().toUpperCase();
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/.exec(text);
  if (!match) return fallbackMinutes;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  if (minute > 59) return fallbackMinutes;
  if (match[3]) {
    if (hour < 1 || hour > 12) return fallbackMinutes;
    if (match[3] === 'PM' && hour !== 12) hour += 12;
    if (match[3] === 'AM' && hour === 12) hour = 0;
  } else if (hour > 23) return fallbackMinutes;
  return hour * 60 + minute;
}

export interface ReminderPlanItem {
  key: string;
  hour: number;
  minute: number;
  title: string;
  body: string;
  url: string;
}

const REMINDER_COPY = [
  { key: 'breakfast', title: 'A fresh start', body: 'Take a moment to log your breakfast.', url: '/log' },
  { key: 'water-morning', title: 'A little hydration break', body: 'Have some water and update your hydration log.', url: '/' },
  { key: 'lunch', title: 'Your midday check in', body: 'Remember to log your lunch.', url: '/log' },
  { key: 'water-afternoon', title: 'Time for a sip', body: 'Check in with your hydration for the afternoon.', url: '/' },
  { key: 'water-evening', title: 'Keep your water close', body: 'Take a water break and log what you drink.', url: '/' },
  { key: 'dinner', title: 'How was dinner?', body: 'Log your evening meal when you are ready.', url: '/log' },
] as const;

export function reminderPlan(wakingTime: string, frequency: number, sleepingTime = '11:00 PM'): ReminderPlanItem[] {
  const count = Number.isFinite(frequency) ? Math.max(1, Math.min(6, Math.round(frequency))) : 3;
  const wake = parseClockTime(wakingTime, 8 * 60);
  let sleep = parseClockTime(sleepingTime, 23 * 60);
  if (sleep <= wake) sleep += 24 * 60;
  const start = wake + 30;
  // Sleeping time has no visible field any more. An evening wake
  // time with the untouched late evening default means a night
  // shift day that runs past midnight. Rolling that default to
  // the next day stops a wake time near it leaving no reminders
  // at all and stops a night shift plan squeezing into the short
  // gap before it. A stored sleeping time that is not the
  // default stays exact. The one exception is an evening wake
  // time with no fitting minute before it. That stored value
  // cannot be edited in the app now so it rolls to the next day
  // instead of silently turning every reminder off.
  if (wake >= 17 * 60 && (start >= sleep || (sleep === 23 * 60 && sleep - wake < 8 * 60))) {
    sleep += 24 * 60;
  }
  // A normal daytime schedule keeps the evening cap. An evening wake time
  // shifts the whole day later, so reminders spread through the awake
  // window instead of collapsing onto the cap. The window may cross
  // midnight and the hour below wraps back into the next day.
  const eveningWake = wake >= 17 * 60;
  const windowEnd = eveningWake
    ? Math.min(sleep - 60, wake + 13 * 60)
    : Math.min(sleep - 60, wake + 13 * 60, 21 * 60 + 30);
  // No reminder may land at or after sleeping time. A normal window keeps
  // its exact old end. A short window spreads over every minute left
  // before sleep, and extra reminders drop when distinct minutes run out.
  if (start >= sleep) return [];
  const desiredEnd = eveningWake
    ? Math.max(windowEnd, start + (count - 1) * 30)
    : windowEnd;
  const end = desiredEnd >= start && desiredEnd < sleep && (count === 1 || desiredEnd - start >= count - 1)
    ? desiredEnd
    : count === 1 ? start : sleep - 1;
  const indexes = count === 1
    ? [2]
    : Array.from({ length: count }, (_, index) => Math.round(index * (REMINDER_COPY.length - 1) / (count - 1)));
  const seenMinutes = new Set<number>();
  return indexes.flatMap((copyIndex, index) => {
    const minuteOfDay = count === 1
      ? Math.max(start, Math.min(end, 13 * 60))
      : Math.round(start + (end - start) * index / (count - 1));
    if (seenMinutes.has(minuteOfDay)) return [];
    seenMinutes.add(minuteOfDay);
    const copy = REMINDER_COPY[copyIndex]!;
    return [{
      ...copy,
      hour: Math.floor(minuteOfDay / 60) % 24,
      minute: minuteOfDay % 60,
    }];
  });
}

export function normalizedHealthPriority(priority: readonly string[] | undefined, platform: string): string[] {
  const provider = platform === 'android' ? 'Health Connect' : 'Apple Health';
  const allowed = [provider, 'Phone'];
  const saved = [...new Set((Array.isArray(priority) ? priority : []).map(source => source === 'Apple Health' || source === 'Health Connect' ? provider : source).filter(source => allowed.includes(source)))];
  return [...saved, ...allowed.filter(source => !saved.includes(source))];
}
export function healthProviderFirst(priority: readonly string[] | undefined, platform: string): boolean {
  return normalizedHealthPriority(priority, platform)[0] !== 'Phone';
}
export function chooseByHealthPriority<T>(input: {
  priority: readonly string[] | undefined;
  platform: string;
  providerValue: T | null | undefined;
  phoneValue: T | null | undefined;
}): T | null {
  const provider = input.providerValue ?? null;
  const phone = input.phoneValue ?? null;
  return healthProviderFirst(input.priority, input.platform) ? provider ?? phone : phone ?? provider;
}
export function mergeWeightsByHealthPriority(
  current: readonly WeightLog[],
  imported: readonly WeightLog[],
  priority: readonly string[] | undefined,
  platform: string,
): WeightLog[] {
  const byDate = new Map(current.map(entry => [entry.date, entry]));
  const providerWins = healthProviderFirst(priority, platform);
  for (const entry of imported) {
    const existing = byDate.get(entry.date);
    const existingImported = Boolean(existing?.note?.startsWith('Imported from '));
    if (!existing || existingImported || providerWins) byDate.set(entry.date, entry);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function baselineStepsForActivity(activity: number): number {
  if (activity <= 1.2) return 4000;
  if (activity <= 1.375) return 6000;
  if (activity <= 1.45 || activity === 1.55) return 8000;
  if (activity <= 1.625 || activity === 1.725) return 10000;
  return 12000;
}

export function resolveDynamicCalories(profile: Pick<Profile, 'dynamicCalories'>, settings: Pick<AppSettingsState, 'dynamicCalories'>): boolean {
  return profile.dynamicCalories ?? settings.dynamicCalories;
}
export interface DynamicCalorieResult {
  goals: Goals;
  extraCalories: number;
  extraSteps: number;
  baselineSteps: number;
}

export function dynamicCalorieGoals(input: {
  enabled: boolean;
  profile: Profile;
  baseGoals: Goals;
  steps: number | null | undefined;
}): DynamicCalorieResult {
  const baselineSteps = baselineStepsForActivity(input.profile.activity);
  const steps = input.steps;
  if (!input.enabled || steps === null || steps === undefined || !Number.isFinite(steps) || steps <= baselineSteps) {
    return { goals: input.baseGoals, extraCalories: 0, extraSteps: 0, baselineSteps };
  }
  const extraSteps = Math.floor(steps - baselineSteps);
  const extraCalories = Math.min(600, stepsKcal(extraSteps, input.profile.weight));
  if (!Number.isFinite(extraCalories) || extraCalories <= 0) return { goals: input.baseGoals, extraCalories: 0, extraSteps, baselineSteps };
  const goals: Goals = {
    ...input.baseGoals,
    calories: input.baseGoals.calories + extraCalories,
    carbs: input.baseGoals.carbs + Math.round(extraCalories / 4),
  };
  return { goals, extraCalories, extraSteps, baselineSteps };
}

export interface HomeNutrientValue {
  label: string;
  value: number | null;
  unit: string;
  target: number;
  fraction: number;
  display: string;
}

const HOME_NUTRIENT_TARGETS: Record<string, { unit: string; target: number }> = {
  Protein: { unit: 'g', target: 0 },
  Fiber: { unit: 'g', target: 0 },
  Carbs: { unit: 'g', target: 0 },
  Fat: { unit: 'g', target: 0 },
  Sugar: { unit: 'g', target: 50 },
  Sodium: { unit: 'mg', target: 2300 },
  Iron: { unit: 'mg', target: 18 },
  Calcium: { unit: 'mg', target: 1000 },
  'Vitamin C': { unit: 'mg', target: 90 },
  'Vitamin D': { unit: 'mcg', target: 15 },
  Potassium: { unit: 'mg', target: 3500 },
  Magnesium: { unit: 'mg', target: 400 },
};

export function homeNutrientValues(
  selected: readonly string[],
  entries: readonly FoodLog[],
  goals: Goals,
  microRows: readonly { label: string; value: number; unit: string; rda: number; known: boolean; coveragePct?: number; estimated?: boolean }[] = [],
  macroTotals?: Macros,
): HomeNutrientValue[] {
  const labels = [...new Set(Array.isArray(selected) ? selected : [])].slice(0, 2);
  // The default dashboard has no extra selections; optional nutrients
  // must not scan the diary at all. When an existing micronutrient row
  // supplies the value, use it directly rather than recomputing totals.
  const directTarget = (label: string): number | undefined => {
    if (label === 'Protein') return goals.protein;
    if (label === 'Carbs') return goals.carbs;
    if (label === 'Fat') return goals.fat;
    if (label === 'Fiber') return goals.fiber ?? 30;
    if (label === 'Sugar') return 50;
    if (label === 'Sodium') return 2300;
    return undefined;
  };
  return labels.flatMap(label => {
    const meta = HOME_NUTRIENT_TARGETS[label];
    if (!meta) return [];
    const micro = microRows.find(row => row.label === label);
    const targetValue = directTarget(label);
    const microSource = micro
      ? { value: micro.known ? micro.value : null, target: targetValue ?? micro.rda, partial: micro.known && (micro.coveragePct ?? 100) < 100, estimated: micro.estimated }
      : null;
    const isMacro = label === 'Protein' || label === 'Carbs' || label === 'Fat';
    let source: { value: number | null; target: number; partial?: boolean; estimated?: boolean };
    if (!isMacro && microSource) {
      source = microSource;
    } else if (isMacro && macroTotals) {
      // Home already computed the day's macros in the same row order.
      const value = label === 'Protein' ? macroTotals.protein : label === 'Carbs' ? macroTotals.carbs : macroTotals.fat;
      source = { value, target: targetValue ?? meta.target, partial: false };
    } else if (isMacro || targetValue !== undefined) {
      let value = 0;
      let known = 0;
      for (const entry of entries) {
        const item = label === 'Protein' ? entry.macros.protein
          : label === 'Carbs' ? entry.macros.carbs
          : label === 'Fat' ? entry.macros.fat
          : label === 'Fiber' ? entry.fiber ?? entry.micronutrients?.fiber_g
          : label === 'Sugar' ? entry.sugar ?? entry.micronutrients?.sugar_g
          : entry.sodiumMg ?? entry.micronutrients?.sodium_mg;
        if (item !== undefined) known += 1;
        value += isMacro ? item as number : item ?? 0;
      }
      source = { value: isMacro || known ? value : null, target: targetValue ?? meta.target, partial: !isMacro && known > 0 && known < entries.length };
    } else source = { value: null, target: meta.target };
    const target = Number.isFinite(source.target) && source.target > 0 ? source.target : meta.target;
    const value = source.value !== null && Number.isFinite(source.value) ? source.value : null;
    return [{
      label,
      value,
      unit: micro?.unit ?? meta.unit,
      target,
      fraction: value === null || target <= 0 ? 0 : Math.max(0, Math.min(1, value / target)),
      display: value === null
        ? `Unknown / ${trim(target, target < 10 ? 1 : 0)} ${micro?.unit ?? meta.unit}`
        : `${source.estimated ? '≈' : source.partial ? '≥' : ''}${trim(value, value > 0 && value < 1 ? 3 : value < 10 ? 2 : value < 100 ? 1 : 0)} / ${trim(target, target < 10 ? 1 : 0)} ${micro?.unit ?? meta.unit}${source.estimated && source.partial ? ' partial' : ''}`,
    }];
  });
}

export function soundGain(enabled: boolean, volume: number): number {
  if (!enabled) return 0;
  return Math.max(0, Math.min(1, finite(volume, 0.7))) * 0.45;
}
export function navigationBarLayout(style: AppSettingsState['navigationStyle'], bottomInset: number) {
  const inset = Math.max(0, finite(bottomInset));
  return style === 'classic'
    ? { classic: true, left: 0, right: 0, bottom: 0, borderRadius: 0, padding: 6, paddingBottom: 6 + inset }
    : { classic: false, left: 16, right: 16, bottom: Math.max(12, inset), borderRadius: 32, padding: 6, paddingBottom: 6 };
}
