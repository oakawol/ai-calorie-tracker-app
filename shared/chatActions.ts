import { foodWaterEstimateMl, scaleMacros } from './nutrition';
import type { Food, FoodLog, MealType, WaterLog } from './types';

export type ChatAction =
  | { kind: 'add_water'; amountMl: number }
  | { kind: 'add_food'; query: string; quantity: number; grams?: number; meal: MealType }
  | { kind: 'log_weight'; weightKg: number }
  | { kind: 'set_steps_goal'; stepsGoal: number }
  | { kind: 'invalid_action'; message: string };

export interface ChatActionOptions {
  glassSizeMl?: number;
  hour?: number;
}

const WORD_NUMBERS: Record<string, number> = {
  aadha: 0.5, aadhi: 0.5, half: 0.5, dedh: 1.5, dhai: 2.5,
  ek: 1, one: 1, do: 2, two: 2, teen: 3, tin: 3, three: 3,
  char: 4, chaar: 4, four: 4, paanch: 5, panch: 5, five: 5,
  chhe: 6, chhah: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8,
  nau: 9, nine: 9, dus: 10, das: 10, ten: 10,
};
const NUM = String.raw`(\d+(?:\.\d+)?|aadha|aadhi|half|dedh|dhai|ek|one|do|two|teen|tin|three|char|chaar|four|paanch|panch|five|chhe|chhah|six|saat|seven|aath|eight|nau|nine|dus|das|ten)`;
const ACTION_VERB = /\b(add|log|record|note|update|set|change|daalo|dalo|jodo|karo|kardo|kar do|karna hai|jod do|daal do|dal do)\b/;
const ADVICE = /\b(kitna|kitni|kaise|kab|kyun|kyu|should|how much|how many|add karun|add karu|khana chahiye|khaun|piun|piyun|peena chahiye)\b/;

function normalize(text: string): string {
  const digits = '०१२३४५६७८९';
  let value = String(text || '').replace(/[०-९]/g, char => String(digits.indexOf(char)));
  value = value.toLowerCase().replace(/(\d),(?=\d)/g, '$1').replace(/(\d),(?=\d)/g, '$1');
  value = value.replace(/[-_]/g, ' ').replace(/[!?,:;()[\]{}"']/g, ' ');
  return value.replace(/\s+/g, ' ').trim();
}

function numberValue(token: string | undefined): number | null {
  if (!token) return null;
  const value = WORD_NUMBERS[token] ?? Number(token);
  return Number.isFinite(value) ? value : null;
}

function mealForHour(hour: number): MealType {
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 19 && hour < 23) return 'dinner';
  return 'snack';
}

function parseSteps(text: string): ChatAction | null {
  if (!/\b(steps?|kadam)\b/.test(text)) return null;
  if (!/\b(goal|target|set|update|change|karo|kardo|kar do)\b/.test(text)) return null;
  if (ADVICE.test(text) && !/\b(set|karo|kardo|kar do)\b/.test(text)) return null;
  let steps: number | null = null;
  const thousand = text.match(new RegExp(`${NUM}\\s*(k|hazaar|hazar|thousand)\\b`));
  if (thousand) {
    const base = numberValue(thousand[1]);
    steps = base === null ? null : base * 1000;
  } else {
    const plain = text.match(/\b(\d{3,6})\b/);
    steps = plain ? Number(plain[1]) : null;
  }
  if (steps === null || !Number.isFinite(steps)) {
    return { kind: 'invalid_action', message: 'I could not understand that steps goal, so I did not change anything. Try: set my steps goal to 10000.' };
  }
  steps = Math.round(steps);
  if (steps < 100 || steps > 30000) {
    return { kind: 'invalid_action', message: 'Keep your steps goal between 100 and 30,000. I did not change anything.' };
  }
  return { kind: 'set_steps_goal', stepsGoal: steps };
}

function parseWeight(text: string): ChatAction | null {
  const hasWeightWord = /\b(weight|wazan|vajan)\b/.test(text) || text.includes('वजन');
  if (!hasWeightWord) return null;
  const shortWeight = new RegExp(`^(?:mera\\s+)?(?:aaj ka\\s+)?(?:weight|wazan|vajan)\\s+${NUM}\\s*(?:kg|kilo|kilogram)?$`).test(text);
  if (!ACTION_VERB.test(text) && !shortWeight) return null;
  if (ADVICE.test(text)) return null;
  const withUnit = text.match(new RegExp(`${NUM}\\s*(?:kg|kilo|kilograms?|किलो)\\b`));
  const afterWord = text.match(new RegExp(`(?:weight|wazan|vajan)\\s*(?:hai\\s*)?${NUM}\\b`));
  const weight = numberValue(withUnit?.[1] ?? afterWord?.[1]);
  if (weight === null) {
    return { kind: 'invalid_action', message: 'I could not understand that weight, so I did not log anything. Try: log my weight as 68.5 kg.' };
  }
  if (weight < 30 || weight > 400) {
    return { kind: 'invalid_action', message: 'Weight must be between 30 and 400 kg. I did not log anything.' };
  }
  return { kind: 'log_weight', weightKg: Math.round(weight * 10) / 10 };
}

function parseWater(text: string, glassSizeMl: number): ChatAction | null {
  const hasWaterWord = /\b(water|paani|pani)\b/.test(text) || text.includes('पानी');
  if (!hasWaterWord) return null;
  const drank = /\b(piya|piyi|pi liya|pi li|peeya|drank|drink)\b/.test(text);
  if (!ACTION_VERB.test(text) && !drank) return null;
  if (ADVICE.test(text) && !/\b(karo|kardo|kar do|log|record)\b/.test(text)) return null;
  let amountMl: number | null = null;
  const ml = text.match(new RegExp(`${NUM}\\s*(?:ml|millilitres?|milliliters?)\\b`));
  const litre = text.match(new RegExp(`${NUM}\\s*(?:litres?|liters?|ltr|l)\\b`));
  const glass = text.match(new RegExp(`${NUM}\\s*(?:glass|gilas|गिलास)\\b`));
  if (ml) {
    const value = numberValue(ml[1]);
    amountMl = value === null ? null : value;
  } else if (litre) {
    const value = numberValue(litre[1]);
    amountMl = value === null ? null : value * 1000;
  } else if (glass) {
    const value = numberValue(glass[1]);
    amountMl = value === null ? null : value * glassSizeMl;
  } else if (/\b(glass|gilas)\b/.test(text)) {
    amountMl = glassSizeMl;
  } else {
    const bare = text.match(new RegExp(`${NUM}\\s*(?:water|paani|pani)\\b`))
      ?? text.match(new RegExp(`(?:water|paani|pani)\\s*${NUM}\\b`));
    const value = numberValue(bare?.[1]);
    if (value !== null && value >= 50) amountMl = value;
  }
  if (amountMl === null) {
    return { kind: 'invalid_action', message: 'I could not understand the water amount, so I did not add anything. Try: add 250 ml water, or add a glass of water.' };
  }
  amountMl = Math.round(amountMl);
  if (amountMl < 1 || amountMl > 5000) {
    return { kind: 'invalid_action', message: 'You can add between 1 and 5,000 ml of water at a time. I did not add anything.' };
  }
  return { kind: 'add_water', amountMl };
}

function parseFood(text: string, hour: number): ChatAction | null {
  const eaten = /\b(khaya|khayi|khaye|kha liya|kha li|ate|eaten)\b/.test(text);
  const explicit = /^(add|log|record)\b/.test(text)
    || /\b(add|log|record|daalo|dalo|jodo)\b.*\b(karo|kardo|kar do)?\b/.test(text) && ACTION_VERB.test(text)
    || /\bdiary\b/.test(text) && ACTION_VERB.test(text);
  const shortEaten = eaten && text.split(' ').length <= 9 && !ADVICE.test(text) && !/\b(kya|karun|karu|chahiye)\b/.test(text);
  if (!explicit && !shortEaten) return null;
  if (ADVICE.test(text) && !/\b(karo|kardo|kar do|log karo|add karo)\b/.test(text)) return null;

  let meal = mealForHour(hour);
  let rest = ` ${text} `;
  const mealPatterns: [MealType, RegExp][] = [
    ['breakfast', /\b(breakfast|nashta|nashte|subah ka khana)\b/],
    ['lunch', /\b(lunch|dopahar ka khana|dopahar)\b/],
    ['dinner', /\b(dinner|raat ka khana|raat)\b/],
    ['snack', /\b(snacks?|shaam ka nashta)\b/],
  ];
  for (const [candidate, pattern] of mealPatterns) {
    if (pattern.test(rest)) {
      meal = candidate;
      rest = rest.replace(pattern, ' ');
      break;
    }
  }

  let grams: number | undefined;
  const gramMatch = rest.match(new RegExp(`${NUM}\\s*(?:grams?|gm|g)\\b`));
  const volumeMatch = gramMatch ? null : rest.match(new RegExp(`${NUM}\\s*(ml|litres?|liters?|ltr|l)\\b`));
  if (gramMatch) {
    const value = numberValue(gramMatch[1]);
    if (value !== null && value >= 1 && value <= 2000) grams = value;
    rest = rest.replace(gramMatch[0], ' ');
  } else if (volumeMatch) {
    const value = numberValue(volumeMatch[1]);
    const volumeMl = value === null ? null : volumeMatch[2] === 'ml' ? value : value * 1000;
    if (volumeMl !== null && volumeMl >= 1 && volumeMl <= 2000) grams = volumeMl;
    rest = rest.replace(volumeMatch[0], ' ');
  }

  let quantity = 1;
  const timesMatch = rest.match(/\bx\s*(\d+(?:\.\d+)?)\b/) ?? rest.match(/\b(\d+(?:\.\d+)?)\s*x\b/);
  if (timesMatch) {
    quantity = Number(timesMatch[1]);
    rest = rest.replace(timesMatch[0], ' ');
  }

  rest = rest
    .replace(/\b(add karo|log karo|record karo|daal do|dal do|jod do|kar do|kha liya|kha li)\b/g, ' ')
    .replace(/\b(add|log|record|daalo|dalo|jodo|karo|kardo|kar|please|bhai|diary|entry|note|update|set)\b/g, ' ')
    .replace(/\b(maine|mene|main|aaj|today|khaya|khayi|khaye|ate|eaten|hai|tha|thi|liya|li)\b/g, ' ')
    .replace(/\b(mein|me|mai|ka|ki|ke|for|to|my|the|a|an|in|on|food|khana)\b/g, ' ')
    .replace(/\b(servings?|pieces?|plate|bowl|katori|cup|glass|gilas)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!timesMatch && !grams) {
    const quantityMatch = rest.match(new RegExp(`^${NUM}\\s+`)) ?? rest.match(new RegExp(`\\s${NUM}$`));
    if (quantityMatch) {
      const value = numberValue(quantityMatch[1]);
      if (value !== null && value > 0 && value <= 20) {
        quantity = value;
        rest = rest.replace(quantityMatch[0], ' ').replace(/\s+/g, ' ').trim();
      }
    }
  }

  if (!rest || rest.length < 2) {
    return { kind: 'invalid_action', message: 'I could not understand the food name, so I did not add anything. Try: add 2 roti.' };
  }
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 20) {
    return { kind: 'invalid_action', message: 'I could not understand the food quantity, so I did not add anything. Keep the quantity between 1 and 20.' };
  }
  return { kind: 'add_food', query: rest, quantity, ...(grams ? { grams } : {}), meal };
}

export function parseChatAction(text: string, options: ChatActionOptions = {}): ChatAction | null {
  const normalized = normalize(text);
  if (!normalized) return null;
  const glassSizeMl = options.glassSizeMl && options.glassSizeMl > 0 ? Math.round(options.glassSizeMl) : 250;
  const hour = options.hour ?? new Date().getHours();
  return parseSteps(normalized)
    ?? parseWeight(normalized)
    ?? parseWater(normalized, glassSizeMl)
    ?? parseFood(normalized, hour);
}

export function waterTotalMlForDay(
  waterLogs: readonly WaterLog[],
  foodLogs: readonly FoodLog[],
  date: string,
): number {
  const logged = waterLogs.filter(log => log.date === date).reduce((sum, log) => sum + log.amountMl, 0);
  const fromFood = foodLogs
    .filter(log => log.date === date)
    .reduce((sum, log) => sum + (log.waterMl ?? foodWaterEstimateMl(log.name, log.macros.calories)), 0);
  return Math.round(logged + fromFood);
}

export function scaleChatFood(food: Food, quantity: number, grams?: number): Food {
  const multiplier = grams && food.servingGrams && food.servingGrams > 0
    ? grams / food.servingGrams
    : quantity;
  const macros = scaleMacros(food.macros, multiplier);
  const serving = grams
    ? `${grams} g (${food.serving})`
    : quantity !== 1
      ? `${quantity} × ${food.serving}`
      : food.serving;
  return {
    ...food,
    serving,
    macros,
    ...(food.servingGrams ? { servingGrams: Math.round(food.servingGrams * multiplier * 10) / 10 } : {}),
    ...(food.fiber !== undefined ? { fiber: Math.round(food.fiber * multiplier * 10) / 10 } : {}),
    ...(food.sugar !== undefined ? { sugar: Math.round(food.sugar * multiplier * 10) / 10 } : {}),
    ...(food.sodiumMg !== undefined ? { sodiumMg: Math.round(food.sodiumMg * multiplier) } : {}),
    ...(food.saturatedFat !== undefined ? { saturatedFat: Math.round(food.saturatedFat * multiplier * 10) / 10 } : {}),
    ...(food.micronutrients ? { micronutrients: Object.fromEntries(Object.entries(food.micronutrients).filter(([, value]) => Number.isFinite(value) && value >= 0).map(([key, value]) => [key, Math.round(value * multiplier * 1000) / 1000])) } : {}),
    waterMl: Math.round(food.waterMl !== undefined ? food.waterMl * multiplier : foodWaterEstimateMl(food.name, macros.calories)),
  };
}
