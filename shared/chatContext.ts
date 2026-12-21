import { localDate, parseLocalDate, shiftDate } from './dates';
import { balanceScores } from './insights';
import { resolveFiberGoalG, resolveWaterGoalMl, sumMacros } from './nutrition';
import { latestBodyPerField } from './progressLatest';
import { validWaterMl, waterIsFloor } from './water';
import type { BodyLog, FoodLog, Goals, Macros, MealType, Profile, Routine, SavedFood, SleepLog, Streak, WaterLog, WeightLog } from './types';
import type { IndoreWeather } from './weather';

/** A saved coach memory, as returned by the memory API. Plain strings are also accepted. */
export interface ChatContextMemory {
  id?: string;
  text?: string;
  content?: string;
  memory?: string;
  createdAt?: number | string;
  updatedAt?: number | string;
}

/** Weather fields the coach can use. A full IndoreWeather value fits this shape. */
export interface ChatContextWeather {
  city?: string;
  temperature?: number;
  feelsLike?: number;
  condition?: string;
  isDay?: boolean;
  high?: number;
  low?: number;
  humidity?: number;
  windKph?: number;
  rainChance?: number | null;
  sunrise?: string;
  sunset?: string;
  stale?: boolean;
}

export interface ChatContextInput {
  /** Diary date for "today". Derived from `now` when omitted. */
  today?: string;
  /** Current moment, as a Date or a millisecond timestamp. Defaults to the device clock. */
  now?: Date | number;
  profile: Profile;
  goals: Goals;
  logs: readonly FoodLog[];
  waterLogs: readonly WaterLog[];
  weights: readonly WeightLog[];
  sleepLogs: readonly SleepLog[];
  streak: Streak;
  steps: number | null;
  sleepHours: number | null;
  fiberG: number | null;
  fiberCoveragePct?: number;
  dynamicCalories?: {
    enabled: boolean;
    baseCalories: number;
    extraCalories: number;
    baselineSteps: number;
    steps: number | null;
  };
  savedFoods?: readonly SavedFood[];
  routines?: readonly Routine[];
  bodyLogs?: readonly BodyLog[];
  memories?: readonly (string | ChatContextMemory)[];
  weather?: ChatContextWeather | IndoreWeather | null;
}

/** Hard cap for the whole context string sent to the coach. */
export const CHAT_CONTEXT_MAX_CHARS = 7000;

const MEALS: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const round = (value: number) => Math.round(value);
const oneDecimal = (value: number) => Math.round(value * 10) / 10;
const isRegexSpace = (code: number) => code === 32
  || (code >= 9 && code <= 13)
  || code === 160 || code === 5760
  || (code >= 8192 && code <= 8202)
  || code === 8232 || code === 8233 || code === 8239 || code === 8287 || code === 12288 || code === 65279;
const clean = (value: string, max: number) => {
  if (value.length > 4096 && max <= 1000) {
    let result = '';
    let started = false;
    let pendingSpace = false;
    for (let index = 0; index < value.length; index += 1) {
      const code = value.charCodeAt(index);
      if (isRegexSpace(code)) {
        if (started) pendingSpace = true;
        continue;
      }
      if (pendingSpace) {
        result += ' ';
        if (result.length >= max) return result.slice(0, max);
        pendingSpace = false;
      }
      started = true;
      result += value[index];
      if (result.length >= max) return result.slice(0, max);
    }
    return result;
  }
  if (!/^\s|\s$|\s\s|[^\S ]/.test(value)) return value.length <= max ? value : value.slice(0, max);
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
};
const finite = (value: number | undefined | null): value is number => typeof value === 'number' && Number.isFinite(value);

function fitWholeLines(lines: readonly string[], budget: number): { lines: string[]; dropped: number } {
  const kept: string[] = [];
  let used = 0;
  let dropped = 0;
  for (const line of lines) {
    const cost = line.length + (kept.length ? 1 : 0);
    if (used + cost > budget) {
      dropped += 1;
      continue;
    }
    kept.push(line);
    used += cost;
  }
  return { lines: kept, dropped };
}

function addCleanLowerBound(
  current: number,
  value: string,
  max: number,
  remaining: number,
  emptyFallback = 0,
): number {
  if (current > remaining) return current;
  const needed = remaining + 1 - current;
  let count = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code > 32 && code < 160) {
      count += 1;
      if (count >= needed || count >= max) break;
    }
  }
  if (count === 0) return current + emptyFallback;
  return current + Math.min(count, max);
}

function savedLineLowerBound(saved: SavedFood, remaining: number): number {
  if (!Array.isArray(saved.foods)) return 0;
  let bound = 13 + (typeof saved.meal === 'string' ? saved.meal.length : String(saved.meal).length) + 3 + 39 + 9 + 1;
  bound = addCleanLowerBound(bound, saved.name, 48, remaining, 10);
  if (bound > remaining) return bound;
  if (!saved.foods.length) return bound + 14;
  const shown = Math.min(8, saved.foods.length);
  bound += 2 * (shown - 1);
  if (saved.foods.length > 8) bound += 18 + String(saved.foods.length - 8).length;
  for (let index = 0; index < shown; index += 1) {
    const food = saved.foods[index]!;
    if (!food || !food.macros) return 0;
    bound += 24;
    if (bound > remaining) return bound;
    bound = addCleanLowerBound(bound, food.name, 40, remaining);
    if (bound > remaining) return bound;
    bound = addCleanLowerBound(bound, food.serving, 28, remaining);
    if (bound > remaining) return bound;
  }
  return bound;
}

function goalText(profile: Profile): string {
  if (profile.goal === 'lose') return 'lose weight';
  if (profile.goal === 'gain') return 'gain weight';
  return 'maintain weight';
}

function macroText(macros: { calories: number; protein: number; carbs: number; fat: number }): string {
  return `${round(macros.calories)} kcal, protein ${round(macros.protein)} g, carbs ${round(macros.carbs)} g, fat ${round(macros.fat)} g`;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

interface RoutineDoneCache {
  length: number;
  first: string | undefined;
  middle: string | undefined;
  last: string | undefined;
  dates: Set<string>;
}

const routineDoneCaches = new WeakMap<string[], RoutineDoneCache>();

function routineDoneOn(doneDates: string[], date: string): boolean {
  if (!Array.isArray(doneDates) || doneDates.length <= 32) return doneDates.includes(date);
  const middle = doneDates[Math.floor(doneDates.length / 2)];
  const cached = routineDoneCaches.get(doneDates);
  if (cached && cached.length === doneDates.length && cached.first === doneDates[0]
    && cached.middle === middle && cached.last === doneDates[doneDates.length - 1]) {
    return cached.dates.has(date);
  }
  const dates = new Set(doneDates);
  routineDoneCaches.set(doneDates, {
    length: doneDates.length,
    first: doneDates[0],
    middle,
    last: doneDates[doneDates.length - 1],
    dates,
  });
  return dates.has(date);
}

/**
 * Compact smart summary for AI Chat. Totals, short labels, saved meal names
 * and saved memories travel. Raw diary rows and photos never leave the phone
 * through this builder. Gender and the calculation basis are never included.
 * Missing data is stated as missing instead of being filled in.
 */
export function buildChatContext(input: ChatContextInput): string {
  const { profile, goals } = input;
  const now = input.now instanceof Date
    ? input.now
    : finite(input.now)
      ? new Date(input.now)
      : new Date();
  const validNow = Number.isFinite(now.getTime()) ? now : new Date();
  const today = input.today ?? localDate(validNow);
  const todayDate = parseLocalDate(today);
  const recentDates = new Array<string>(14);
  for (let index = 0; index < 14; index += 1) {
    recentDates[index] = shiftDate(today, -(index + 1));
  }
  const neededDates = new Set([today, ...recentDates]);
  const oldestNeededDate = recentDates[13]!;
  const newestRecentDate = recentDates[0]!;
  const logsByDate = new Map<string, FoodLog[]>();
  const totalsByDate = new Map<string, Macros>();
  const foodWaterByDate = new Map<string, number>();
  let lastLogDate = '';
  let lastDayLogs: FoodLog[] | null = null;
  let lastDayTotal: Macros | null = null;
  let lastFoodWater = 0;
  for (const log of input.logs) {
    if (log.date !== lastLogDate) {
      if (lastDayLogs) foodWaterByDate.set(lastLogDate, lastFoodWater);
      lastLogDate = log.date;
      if (log.date < oldestNeededDate || log.date > today || !neededDates.has(log.date)) {
        lastDayLogs = null;
        lastDayTotal = null;
      } else {
        const existingDayLogs = logsByDate.get(log.date);
        if (existingDayLogs) {
          lastDayLogs = existingDayLogs;
          lastDayTotal = totalsByDate.get(log.date)!;
        } else {
          lastDayLogs = [];
          logsByDate.set(log.date, lastDayLogs);
          lastDayTotal = { calories: 0, protein: 0, carbs: 0, fat: 0 };
          totalsByDate.set(log.date, lastDayTotal);
        }
        lastFoodWater = foodWaterByDate.get(log.date) ?? 0;
      }
    }
    if (lastDayLogs && lastDayTotal) {
      lastDayLogs.push(log);
      lastDayTotal.calories += log.macros.calories;
      lastDayTotal.protein += log.macros.protein;
      lastDayTotal.carbs += log.macros.carbs;
      lastDayTotal.fat += log.macros.fat;
      lastFoodWater += validWaterMl(log.waterMl) ? log.waterMl : 0;
    }
  }
  if (lastDayLogs) foodWaterByDate.set(lastLogDate, lastFoodWater);
  const loggedWaterByDate = new Map<string, number>();
  const loggedWaterDates = new Set<string>();
  let lastWaterDate = '';
  let lastWaterInRange = false;
  let lastWaterTotal = 0;
  for (const log of input.waterLogs) {
    if (log.date !== lastWaterDate) {
      if (lastWaterInRange) loggedWaterByDate.set(lastWaterDate, lastWaterTotal);
      lastWaterDate = log.date;
      lastWaterInRange = log.date >= oldestNeededDate && log.date <= today && neededDates.has(log.date);
      lastWaterTotal = lastWaterInRange ? loggedWaterByDate.get(log.date) ?? 0 : 0;
    }
    if (lastWaterInRange) {
      if (validWaterMl(log.amountMl)) { lastWaterTotal += log.amountMl; loggedWaterDates.add(log.date); }
    }
  }
  if (lastWaterInRange) loggedWaterByDate.set(lastWaterDate, lastWaterTotal);
  const waterForDate = (date: string) => round(
    (loggedWaterByDate.get(date) ?? 0) + (foodWaterByDate.get(date) ?? 0),
  );
  // Water honesty for one day. A logged food with unknown water
  // makes the total a floor, never an exact total. A day with no
  // water log and no known food water is unknown, never zero.
  const waterStateForDate = (date: string) => {
    const dayEntries = logsByDate.get(date) ?? [];
    const floor = waterIsFloor(dayEntries);
    const known = loggedWaterDates.has(date)
      || (dayEntries.length > 0 && !floor);
    return { total: waterForDate(date), floor, known };
  };
  const entries = logsByDate.get(today) ?? [];
  const total = totalsByDate.get(today) ?? { calories: 0, protein: 0, carbs: 0, fat: 0 };
  // A custom profile goal wins over a stale saved goal, the
  // same source Home uses.
  const fiberGoal = resolveFiberGoalG(profile, goals);
  const waterGoal = resolveWaterGoalMl(profile, goals);
  const water = waterForDate(today);
  const stepsGoal = profile.dailyStepsGoal && profile.dailyStepsGoal > 0 ? profile.dailyStepsGoal : 8000;
  const sleepGoal = profile.sleepGoalHours ?? 8;
  const scores = balanceScores({
    entries,
    goals,
    waterMl: water,
    waterTargetMl: waterGoal,
    fiberG: input.fiberG ?? 0,
    fiberGoalG: fiberGoal,
    steps: input.steps,
    stepsGoal,
    sleepMinutes: input.sleepHours === null ? null : round(input.sleepHours * 60),
  });
  const windowStart = shiftDate(today, -30);
  let weightCount = 0;
  let firstWeight: WeightLog | undefined;
  let latestWeight: WeightLog | undefined;
  let windowFirstWeight: WeightLog | undefined;
  let windowWeightCount = 0;
  const lastFewWeights: WeightLog[] = [];
  const weightByDate = new Map<string, WeightLog>();
  const collectWeight = (weight: WeightLog) => {
    weightCount += 1;
    if (!firstWeight) firstWeight = weight;
    latestWeight = weight;
    lastFewWeights.push(weight);
    if (lastFewWeights.length > 5) lastFewWeights.shift();
    if (weight.date >= windowStart) {
      windowWeightCount += 1;
      if (!windowFirstWeight) windowFirstWeight = weight;
    }
    if (weight.date >= oldestNeededDate && weight.date <= newestRecentDate && neededDates.has(weight.date)) {
      weightByDate.set(weight.date, weight);
    }
  };
  let weightsOrdered = true;
  let previousWeightDate: string | undefined;
  for (const weight of input.weights) {
    if (weight.date > today || !finite(weight.weight) || weight.weight <= 0) continue;
    if (previousWeightDate !== undefined && weight.date < previousWeightDate) {
      weightsOrdered = false;
      break;
    }
    previousWeightDate = weight.date;
    collectWeight(weight);
  }
  if (!weightsOrdered) {
    weightCount = 0;
    firstWeight = undefined;
    latestWeight = undefined;
    windowFirstWeight = undefined;
    windowWeightCount = 0;
    lastFewWeights.length = 0;
    weightByDate.clear();
    const sortedWeights = input.weights
      .filter(weight => weight.date <= today && finite(weight.weight) && weight.weight > 0)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    for (const weight of sortedWeights) collectWeight(weight);
  }

  // Local clock plus day or night, so meal advice matches the user's moment.
  const hour = validNow.getHours();
  const isDay = typeof input.weather?.isDay === 'boolean' ? input.weather.isDay : hour >= 6 && hour < 19;
  const weekday = WEEKDAYS[todayDate.getDay()]!;
  const localTime = `${today} ${pad2(hour)}:${pad2(validNow.getMinutes())}`;

  const name = clean(profile.displayName ?? '', 40);
  const height = finite(profile.height) && profile.height > 0 ? `${round(profile.height)} cm` : 'not set';
  const weightText = latestWeight
    ? `${oneDecimal(latestWeight.weight)} kg (logged ${latestWeight.date})`
    : finite(profile.weight) && profile.weight > 0
      ? `${oneDecimal(profile.weight)} kg (profile weight, no weight logged yet)`
      : 'not logged yet';
  const targetWeight = finite(profile.targetWeight) && profile.targetWeight > 0
    ? `${oneDecimal(profile.targetWeight)} kg`
    : 'not set';

  // Today's meals grouped by meal, with each food and its macros.
  const entriesByMeal = new Map<MealType, FoodLog[]>();
  const totalsByMeal = new Map<MealType, Macros>();
  for (const entry of entries) {
    const mealEntries = entriesByMeal.get(entry.meal);
    if (mealEntries) {
      mealEntries.push(entry);
      const mealTotal = totalsByMeal.get(entry.meal)!;
      mealTotal.calories += entry.macros.calories;
      mealTotal.protein += entry.macros.protein;
      mealTotal.carbs += entry.macros.carbs;
      mealTotal.fat += entry.macros.fat;
    } else {
      entriesByMeal.set(entry.meal, [entry]);
      totalsByMeal.set(entry.meal, {
        calories: entry.macros.calories,
        protein: entry.macros.protein,
        carbs: entry.macros.carbs,
        fat: entry.macros.fat,
      });
    }
  }
  const mealLines: string[] = [];
  for (const meal of MEALS) {
    const mealEntries = entriesByMeal.get(meal) ?? [];
    if (!mealEntries.length) continue;
    const mealTotal = totalsByMeal.get(meal)!;
    const foods = mealEntries
      .slice(0, 10)
      .map(log => `${clean(log.name, 48)} (${clean(log.serving, 32)}, ${macroText(log.macros)}${finite(log.fiber) ? `, fiber ${oneDecimal(log.fiber)} g` : ''})`);
    const extra = mealEntries.length > foods.length ? `; plus ${mealEntries.length - foods.length} more foods` : '';
    mealLines.push(`${meal}: ${macroText(mealTotal)}. Foods: ${foods.join('; ')}${extra}.`);
  }

  // Saved meals with their usual meal, total macros and component foods.
  const savedFoods = input.savedFoods ?? [];
  const savedLines: string[] = [];
  let savedUsed = 0;
  let savedDropped = 0;
  for (const saved of savedFoods) {
    const remaining = 950 - savedUsed - (savedLines.length ? 1 : 0);
    if (savedLineLowerBound(saved, remaining) > remaining) {
      savedDropped += 1;
      continue;
    }
    const savedTotal = sumMacros(saved.foods);
    const foods = saved.foods
      .slice(0, 8)
      .map(food => `${clean(food.name, 40)} (${clean(food.serving, 28)}, ${round(food.macros.calories)} kcal, protein ${round(food.macros.protein)} g)`);
    const extra = saved.foods.length > foods.length ? `; plus ${saved.foods.length - foods.length} more foods` : '';
    const line = `${clean(saved.name, 48) || 'Saved meal'} (usual meal ${saved.meal}): ${macroText(savedTotal)}. Foods: ${foods.join('; ') || 'no foods saved'}${extra}.`;
    if (line.length > remaining) {
      savedDropped += 1;
      continue;
    }
    savedLines.push(line);
    savedUsed += line.length + (savedLines.length > 1 ? 1 : 0);
  }
  const savedText = input.savedFoods === undefined
    ? 'Saved meals: not provided.'
    : savedFoods.length
      ? `Saved meals (${savedFoods.length}): ${savedLines.join(' ')}${savedLines.length < savedFoods.length ? ` Plus ${savedDropped} more saved meals not shown.` : ''}`
      : 'Saved meals: none saved yet.';

  // Saved coach memories, newest last as stored, within a fixed budget.
  const memoryLines: string[] = [];
  let memoryUsed = 0;
  let memoryDropped = 0;
  let memoryCount = 0;
  for (const memory of input.memories ?? []) {
    const raw = typeof memory === 'string' ? memory : memory.text ?? memory.content ?? memory.memory ?? '';
    const remaining = 750 - memoryUsed - (memoryLines.length ? 1 : 0);
    if (remaining < Math.min(raw.length, 1000)) {
      const bound = addCleanLowerBound(0, raw, 1000, Math.max(remaining, 0));
      if (bound > remaining && bound > 0) {
        memoryCount += 1;
        memoryDropped += 1;
        continue;
      }
    }
    const line = clean(raw, 1000);
    if (!line) continue;
    memoryCount += 1;
    if (line.length > remaining) {
      memoryDropped += 1;
      continue;
    }
    memoryLines.push(line);
    memoryUsed += line.length + (memoryLines.length > 1 ? 1 : 0);
  }
  const memoriesText = input.memories === undefined
    ? 'Coach memories: not provided.'
    : memoryCount
      ? `Coach memories (${memoryCount}): ${memoryLines.join(' | ')}${memoryLines.length < memoryCount ? ` Plus ${memoryDropped} more memories not shown.` : ''}`
      : 'Coach memories: none saved yet.';

  // Previous 14 days, one honest line per day, missing days included.
  const sleepByDate = new Map<string, SleepLog>();
  let lastSleepDate = '';
  for (const log of input.sleepLogs) {
    if (log.date === lastSleepDate) continue;
    lastSleepDate = log.date;
    if (log.date < oldestNeededDate || log.date > newestRecentDate) continue;
    if (neededDates.has(log.date) && !sleepByDate.has(log.date)) sleepByDate.set(log.date, log);
  }
  const recent: string[] = [];
  for (const date of recentDates) {
    const dayEntries = logsByDate.get(date) ?? [];
    const daySleep = sleepByDate.get(date);
    const dayWeight = weightByDate.get(date);
    const parts: string[] = [];
    if (dayEntries.length) {
      const dayTotal = totalsByDate.get(date)!;
      parts.push(`${macroText(dayTotal)} from ${dayEntries.length} foods`);
    } else {
      parts.push('no food logged');
    }
    const dayWater = waterStateForDate(date);
    parts.push(!dayWater.known && !dayWater.floor
      ? 'water unknown'
      : dayWater.floor
        ? `water at least ${dayWater.total} ml, some food water unknown`
        : `water ${dayWater.total} ml`);
    parts.push(daySleep ? `sleep ${oneDecimal(daySleep.hours)}h` : 'sleep not logged');
    if (dayWeight) parts.push(`weight ${oneDecimal(dayWeight.weight)} kg`);
    recent.push(`${date}: ${parts.join(', ')}`);
  }

  // Weight trend from real logged weights only.
  let weightTrend: string;
  if (!weightCount) {
    weightTrend = 'Weight trend: no weights logged yet.';
  } else if (weightCount === 1) {
    weightTrend = `Weight trend: only one logged weight, ${oneDecimal(firstWeight!.weight)} kg on ${firstWeight!.date}, so no trend yet.`;
  } else {
    const latest = latestWeight!;
    const base = (windowWeightCount >= 2 ? windowFirstWeight : firstWeight)!;
    const change = oneDecimal(latest.weight - base.weight);
    const direction = change > 0 ? `up ${oneDecimal(Math.abs(change))} kg` : change < 0 ? `down ${oneDecimal(Math.abs(change))} kg` : 'unchanged';
    const lastFew = lastFewWeights.map(weight => `${weight.date} ${oneDecimal(weight.weight)} kg`).join(', ');
    weightTrend = `Weight trend: ${direction} from ${oneDecimal(base.weight)} kg on ${base.date} to ${oneDecimal(latest.weight)} kg on ${latest.date}. Recent logged weights: ${lastFew}.`;
  }

  const weather = input.weather;
  const weatherParts: string[] = [];
  if (weather) {
    if (weather.city) weatherParts.push(clean(weather.city, 40));
    if (weather.condition) weatherParts.push(clean(weather.condition, 40));
    if (finite(weather.temperature)) weatherParts.push(`${oneDecimal(weather.temperature)} C`);
    if (finite(weather.feelsLike)) weatherParts.push(`feels like ${oneDecimal(weather.feelsLike)} C`);
    if (finite(weather.high) && finite(weather.low)) weatherParts.push(`high ${round(weather.high)} C, low ${round(weather.low)} C`);
    if (finite(weather.humidity)) weatherParts.push(`humidity ${round(weather.humidity)} percent`);
    if (finite(weather.windKph)) weatherParts.push(`wind ${round(weather.windKph)} km/h`);
    if (finite(weather.rainChance)) weatherParts.push(`rain chance ${round(weather.rainChance)} percent`);
    if (weather.sunrise) weatherParts.push(`sunrise ${clean(weather.sunrise, 16)}`);
    if (weather.sunset) weatherParts.push(`sunset ${clean(weather.sunset, 16)}`);
    if (weather.stale) weatherParts.push('weather may be stale');
  }
  const weatherText = weatherParts.length
    ? `Weather: ${weatherParts.join(', ')}.`
    : 'Weather: not available.';

  const routines = input.routines ?? [];
  const routineLines: string[] = [];
  let routineUsed = 0;
  let routineDropped = 0;
  for (const routine of routines) {
    const remaining = 350 - routineUsed - (routineLines.length ? 1 : 0);
    if (remaining < 84 && Array.isArray(routine.doneDates)) {
      let bound = 12 + (routine.time ? 4 : 0);
      bound = addCleanLowerBound(bound, routine.name, 48, remaining);
      if (routine.time) bound = addCleanLowerBound(bound, routine.time, 16, remaining);
      if (bound > remaining) {
        routineDropped += 1;
        continue;
      }
    }
    const line = `${clean(routine.name, 48)}${routine.time ? ` at ${clean(routine.time, 16)}` : ''}: ${routine.doneDates.at(-1) === today || routineDoneOn(routine.doneDates, today) ? 'done today' : 'not done today'}`;
    if (line.length > remaining) {
      routineDropped += 1;
      continue;
    }
    routineLines.push(line);
    routineUsed += line.length + (routineLines.length > 1 ? 1 : 0);
  }
  const routinesText = input.routines === undefined
    ? 'Routines: not provided.'
    : routines.length
      ? `Routines today: ${routineLines.join('; ')}${routineDropped ? `; plus ${routineDropped} more routines not shown` : ''}.`
      : 'Routines: none saved yet.';
  // Latest value for each field on its own, with its own date.
  // A newer waist only log must not hide older body fat, and
  // chest, arm and thigh count the same as waist.
  const latestBody = latestBodyPerField(input.bodyLogs ?? [], today);
  const bodyParts = latestBody ? [
    ...(latestBody.bodyFatPct !== undefined ? [`body fat ${oneDecimal(latestBody.bodyFatPct)} percent on ${latestBody.dates.bodyFatPct}`] : []),
    ...(latestBody.waistCm !== undefined ? [`waist ${oneDecimal(latestBody.waistCm)} cm on ${latestBody.dates.waistCm}`] : []),
    ...(latestBody.chestCm !== undefined ? [`chest ${oneDecimal(latestBody.chestCm)} cm on ${latestBody.dates.chestCm}`] : []),
    ...(latestBody.armCm !== undefined ? [`arm ${oneDecimal(latestBody.armCm)} cm on ${latestBody.dates.armCm}`] : []),
    ...(latestBody.thighCm !== undefined ? [`thigh ${oneDecimal(latestBody.thighCm)} cm on ${latestBody.dates.thighCm}`] : []),
  ] : [];
  const bodyText = bodyParts.length ? `Latest body values: ${bodyParts.join(', ')}.` : null;
  const activityText = profile.activity <= 1.2 ? 'sedentary'
    : profile.activity <= 1.375 ? 'lightly active'
      : profile.activity <= 1.45 ? 'moderately active'
        : profile.activity <= 1.625 ? 'very active' : 'extra active';

  const fiberCoverage = finite(input.fiberCoveragePct)
    ? Math.max(0, Math.min(100, input.fiberCoveragePct))
    : entries.length ? 100 : 0;
  const fiberText = input.fiberG === null || !finite(input.fiberG)
    ? entries.length ? 'unknown' : '0 g'
    : fiberCoverage < 100
      ? `at least ${round(input.fiberG)} g with fiber known for ${round(fiberCoverage)} percent of foods`
      : `${round(input.fiberG)} g`;
  const dynamic = input.dynamicCalories;
  const dynamicText = dynamic
    ? dynamic.enabled
      ? `Dynamic Calories: base target ${round(dynamic.baseCalories)} kcal, real diary day steps ${dynamic.steps === null ? 'not available' : dynamic.steps}, baseline ${dynamic.baselineSteps} steps, added ${round(dynamic.extraCalories)} kcal, effective target ${round(goals.calories)} kcal. Step calories are already included in the effective target. Do not add step calories again.`
      : `Dynamic Calories: off. Base and effective target are both ${round(goals.calories)} kcal. Do not add step calories.`
    : null;
  const mealFit = fitWholeLines(mealLines, 1300);
  const mealsText = mealLines.length
    ? `Today meals:\n${mealFit.lines.join('\n')}${mealFit.dropped ? `\nPlus ${mealFit.dropped} meal lines not shown.` : ''}`
    : 'Today meals: nothing logged yet.';
  const recentFit = fitWholeLines(recent, 1000);
  const recentText = `Recent 14 days:\n${recentFit.lines.join('\n')}${recentFit.dropped ? `\nPlus ${recentFit.dropped} recent day lines not shown.` : ''}`;
  const todayWater = waterStateForDate(today);
  const todayWaterText = !todayWater.known && !todayWater.floor
    ? `Today water: unknown of ${round(waterGoal)} ml. No water is logged yet.`
    : todayWater.floor
      ? `Today water: at least ${todayWater.total} ml of ${round(waterGoal)} ml including known food water. Some food water is unknown, so the real total can be higher.`
      : `Today water: ${todayWater.total} ml of ${round(waterGoal)} ml including food water.`;
  const lines = [
    `Date: ${today} (${weekday}). Local time: ${localTime}, ${isDay ? 'daytime' : 'night'}.`,
    `Profile: name ${name || 'not set'}${finite(profile.age) && profile.age > 0 ? `, age ${round(profile.age)}` : ''}, height ${height}, weight ${weightText}, target weight ${targetWeight}, goal ${goalText(profile)}${profile.weeklyRateKg ? ` at ${profile.weeklyRateKg} kg per week` : ''}, activity ${activityText}${profile.trainingExperience ? `, training ${clean(profile.trainingExperience, 24)}` : ''}${finite(profile.bodyFatPct) ? `, body fat ${oneDecimal(profile.bodyFatPct)} percent` : ''}.`,
    `Daily targets: ${round(goals.calories)} kcal, protein ${round(goals.protein)} g, carbs ${round(goals.carbs)} g, fat ${round(goals.fat)} g, fiber ${round(fiberGoal)} g, water ${round(waterGoal)} ml, steps ${stepsGoal}, sleep ${sleepGoal} hours.`,
    ...(dynamicText ? [dynamicText] : []),
    `Today food: ${round(total.calories)} kcal eaten, ${round(goals.calories - total.calories)} kcal left, protein ${round(total.protein)} g, carbs ${round(total.carbs)} g, fat ${round(total.fat)} g, fiber ${fiberText}.`,
    mealsText,
    todayWaterText,
    `Today steps: ${input.steps === null ? 'not connected or not available' : `${input.steps} of ${stepsGoal}`}.`,
    `Sleep last night: ${input.sleepHours === null ? 'not logged' : `${oneDecimal(input.sleepHours)} hours`}. Recovery score ${todayWater.floor || !todayWater.known ? 'at least ' : ''}${scores.recovery} of 100${input.sleepHours === null ? ' (based on known water only, sleep missing)' : todayWater.floor || !todayWater.known ? ' (using known water only)' : ''}. Nutrition score ${scores.nutrition} of 100${entries.length && (input.fiberG === null || fiberCoverage < 100) ? ' using known fiber only' : ''}. Activity score ${input.steps === null ? 'not available, steps missing' : `${scores.activity} of 100`}.`,
    `Streak: ${input.streak.current} days current, ${input.streak.longest} days longest.`,
    routinesText,
    ...(bodyText ? [bodyText] : []),
    weightTrend,
    recentText,
    weatherText,
    savedText,
    memoriesText,
  ];
  const keptLines: string[] = [];
  let keptLength = 0;
  let droppedLines = 0;
  for (const block of lines) {
    for (const line of block.split('\n')) {
      const reserve = 48;
      const nextLength = keptLength + (keptLines.length ? 1 : 0) + line.length;
      if (nextLength + reserve > CHAT_CONTEXT_MAX_CHARS && keptLines.length > 8) {
        droppedLines += 1;
        continue;
      }
      keptLines.push(line);
      keptLength = nextLength;
    }
  }
  if (droppedLines) keptLines.push(`Context lines not shown: ${droppedLines}.`);
  return keptLines.join('\n');
}
