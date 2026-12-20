import { foodHistoryKey } from './foodHistory';
import { mealForHour, scaleMacros } from './nutrition';
import type { Food, FoodHistoryEntry, FoodLog, Macros, MealType, WaterLog } from './types';

export type ChatAction =
  | { kind: 'add_water'; amountMl: number }
  | { kind: 'add_food'; query: string; quantity: number; grams?: number; meal: MealType }
  | { kind: 'add_saved_meal'; query: string; meal?: MealType }
  | { kind: 'delete_food'; query: string; meal?: MealType; requiresConfirmation: true }
  | { kind: 'edit_food'; query: string; meal?: MealType; multiplier?: number; quantity?: number }
  | { kind: 'delete_latest_water'; requiresConfirmation: true }
  | { kind: 'delete_weight'; requiresConfirmation: true }
  | { kind: 'remember_memory'; text: string }
  | { kind: 'forget_memory'; text: string; requiresConfirmation: true }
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
const QUESTION_OR_ADVICE = /\b(kya|should|karun|karu|chahiye|kaise|kitna|kitni|kyun|kyu|how much|how many|delete karun|hataun|batao)\b/;
const DELETE_VERB = /\b(delete|remove|hatao|hata do|hatado|mitao|mita do|undo)\b/;
const NON_FOOD_NOUNS = /\b(account|profile|chat|history|photo|goal|steps|kadam|water|paani|pani|weight|wazan|vajan|memory|memories|routine|saved)\b/;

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

function extractMeal(text: string): { meal?: MealType; rest: string } {
  let rest = ` ${text} `;
  const mealPatterns: [MealType, RegExp][] = [
    ['breakfast', /\b(breakfast|nashta|nashte|subah ka khana)\b/],
    ['lunch', /\b(lunch|dopahar ka khana|dopahar)\b/],
    ['dinner', /\b(dinner|raat ka khana|raat)\b/],
    ['snack', /\b(snacks?|shaam ka nashta)\b/],
  ];
  for (const [meal, pattern] of mealPatterns) {
    if (pattern.test(rest)) {
      rest = rest.replace(pattern, ' ');
      return { meal, rest: rest.replace(/\s+/g, ' ').trim() };
    }
  }
  return { rest: text };
}

function cleanQuery(text: string): string {
  return ` ${text} `
    .replace(/\b(add karo|log karo|record karo|daal do|dal do|jod do|kar do|delete karo|remove karo|hata do|mita do|edit karo|change karo|update karo|badal do)\b/g, ' ')
    .replace(/\b(add|log|record|daalo|dalo|jodo|karo|kardo|kar|delete|remove|hatao|hatado|mitao|undo|edit|change|update|badlo|please|bhai|diary|entry)\b/g, ' ')
    .replace(/\b(maine|mene|main|mera|meri|mere|my|aaj|today|kal|wali|wala|wale|hai|tha|thi)\b/g, ' ')
    .replace(/\b(mein|me|mai|ka|ki|ke|ko|se|from|for|to|the|a|an|in|on|food|khana)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanMemoryText(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .replace(/[.!]+$/, '')
    .trim();
}

/**
 * Memory commands keep the user's own wording, so these patterns run on the
 * original text instead of the lowercased normalized text.
 */
function parseMemory(original: string, normalized: string): ChatAction | null {
  if (/\b(yaad rakhun|yaad rakhu|remember karun|remember karu|bhool jaun|bhool jau)\b/.test(normalized)) return null;
  if (/^(kya|should|do you|tumhe|aapko)\b/.test(normalized)) return null;
  const text = original.replace(/\s+/g, ' ').trim();
  if (/^(please )?(remember|yaad rakho)$/.test(normalized)) return { kind: 'invalid_action', message: 'Tell me what to remember. Try: remember that I am vegetarian.' };
  if (/^(please )?(forget|bhool jao)$/.test(normalized)) return { kind: 'invalid_action', message: 'Tell me which memory to forget. Try: forget that I like paneer.' };
  const forgetPatterns = [
    /^(?:please\s+)?(?:forget|bhool\s+jao|bhul\s+jao|भूल\s+जाओ)(?:\s+karo|\s+kar\s+do)?(?:\s+that|\s+ki|\s+ke)?\s*[:,-]?\s*(.+)$/i,
    /^(?:yaad\s+mat\s+rakho|mat\s+yaad\s+rakho|याद\s+मत\s+रखो)(?:\s+ki)?\s*[:,-]?\s*(.+)$/i,
    /^(?:delete|remove|hata\s+do)\s+(?:my\s+|meri\s+)?memory\s*(?:that|ki|:)?\s*(.+)$/i,
    /^(.+?)\s+(?:bhool\s+jao|bhul\s+jao|भूल\s+जाओ|forget\s+kar\s+do|forget\s+karo)[.!]?$/i,
  ];
  for (const pattern of forgetPatterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const memory = cleanMemoryText(match[1] ?? '');
    if (memory.length < 3) {
      return { kind: 'invalid_action', message: 'Tell me which memory to forget. Try: forget that I like paneer.' };
    }
    if (memory.length > 1000) {
      return { kind: 'invalid_action', message: 'That memory is too long, so I did not change anything. Keep it under 1,000 characters.' };
    }
    return { kind: 'forget_memory', text: memory, requiresConfirmation: true };
  }
  const rememberPatterns = [
    /^(?:please\s+)?(?:remember|yaad\s+rakho|yaad\s+rakhna|याद\s+रखो)(?:\s+karo|\s+kar\s+lo)?(?:\s+that|\s+ki|\s+ke)?\s*[:,-]?\s*(.+)$/i,
    /^(?:save|add)\s+(?:this\s+)?(?:as\s+a\s+)?memory\s*(?:that|ki|:)?\s*(.+)$/i,
    /^memory\s+(?:me|mein|mai)\s+(?:save|add)\s+(?:karo|kar\s+do)(?:\s+ki)?\s*[:,-]?\s*(.+)$/i,
    /^(.+?)\s+(?:yaad\s+rakho|yaad\s+rakhna|याद\s+रखो|remember\s+kar\s+lo|remember\s+karo)[.!]?$/i,
  ];
  for (const pattern of rememberPatterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const memory = cleanMemoryText(match[1] ?? '');
    if (memory.length < 3) {
      return { kind: 'invalid_action', message: 'Tell me what to remember. Try: remember that I am vegetarian.' };
    }
    if (memory.length > 1000) {
      return { kind: 'invalid_action', message: 'That memory is too long, so I did not save anything. Keep it under 1,000 characters.' };
    }
    return { kind: 'remember_memory', text: memory };
  }
  return null;
}

function parseDelete(text: string): ChatAction | null {
  if (!DELETE_VERB.test(text)) return null;
  if (QUESTION_OR_ADVICE.test(text)) return null;
  const deletesAll = /\b(all|saara|sara|saari|pura|poora|total|everything|sab)\b/.test(text);
  if (/\b(water|paani|pani)\b/.test(text) || text.includes('पानी')) {
    if (deletesAll) {
      return { kind: 'invalid_action', message: 'I can only delete the latest water entry from chat. I did not delete anything.' };
    }
    return { kind: 'delete_latest_water', requiresConfirmation: true };
  }
  if (/\b(weight|wazan|vajan)\b/.test(text) || text.includes('वजन')) {
    if (deletesAll) {
      return { kind: 'invalid_action', message: 'I can only delete one weight entry from chat. I did not delete anything.' };
    }
    return { kind: 'delete_weight', requiresConfirmation: true };
  }
  if (NON_FOOD_NOUNS.test(text)) {
    return { kind: 'invalid_action', message: 'I cannot delete that from chat, so I did not delete anything.' };
  }
  const { meal, rest } = extractMeal(text);
  let query = cleanQuery(rest);
  query = query
    .replace(new RegExp(`^${NUM}\\s+`), '')
    .replace(new RegExp(`\\s${NUM}$`), '')
    .replace(/\b(last|latest|recent|entry|log|wala|wali)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (deletesAll || !query || query.length < 2) {
    return { kind: 'invalid_action', message: 'Tell me which food to delete. Try: delete roti. Nothing was deleted.' };
  }
  return { kind: 'delete_food', query, ...(meal ? { meal } : {}), requiresConfirmation: true };
}

const MULTIPLIER_WORDS: Record<string, number> = {
  double: 2, dugna: 2, dugni: 2, dugne: 2,
  triple: 3, tiguna: 3, tiguni: 3,
  half: 0.5, aadha: 0.5, aadhi: 0.5,
  quarter: 0.25, chauthai: 0.25,
};

function parseEditFood(text: string): ChatAction | null {
  const editVerb = /\b(edit|change|update|badlo|badal do|badal)\b/.test(text);
  const multiplierWord = text.match(/\b(double|dugna|dugni|dugne|triple|tiguna|tiguni|half|aadha|aadhi|quarter|chauthai)\b/);
  const timesMatch = text.match(new RegExp(`${NUM}\\s*(?:times|guna|x)\\b`))
    ?? text.match(/\bx\s*(\d+(?:\.\d+)?)\b/);
  const quantityMatch = text.match(new RegExp(`(?:quantity|qty|servings?|pieces?)\\s*(?:to|ko|=)?\\s*${NUM}\\b`))
    ?? text.match(new RegExp(`${NUM}\\s*(?:servings?|pieces?|plates?|bowls?|katori|cups?)\\b`))
    ?? text.match(new RegExp(`\\b(?:to|ko)\\s+${NUM}\\b`))
    ?? text.match(new RegExp(`\\b${NUM}\\s+(?:kar do|karo|kardo)\\b`))
    ?? text.match(new RegExp(`\\bmake\\b.*\\b${NUM}$`));
  const hasAmount = Boolean(multiplierWord || timesMatch || quantityMatch);
  const makeVerb = /\b(kar do|karo|kardo|make)\b/.test(text);
  if (!editVerb && !(hasAmount && makeVerb)) return null;
  if (!editVerb && /\b(add|log|record|daalo|dalo|jodo)\b/.test(text)) return null;
  if (QUESTION_OR_ADVICE.test(text)) return null;
  if (NON_FOOD_NOUNS.test(text)) return null;

  const { meal, rest } = extractMeal(text);
  let query = rest;
  let multiplier: number | undefined;
  let quantity: number | undefined;
  if (multiplierWord) {
    multiplier = MULTIPLIER_WORDS[multiplierWord[1]!];
    query = query.replace(multiplierWord[0], ' ');
  } else if (timesMatch) {
    const value = numberValue(timesMatch[1]);
    if (value === null) {
      return { kind: 'invalid_action', message: 'I could not understand that edit, so I did not change anything. Try: roti double kar do.' };
    }
    multiplier = value;
    query = query.replace(timesMatch[0], ' ');
  } else if (quantityMatch) {
    const value = numberValue(quantityMatch[1]);
    if (value === null) {
      return { kind: 'invalid_action', message: 'I could not understand that quantity, so I did not change anything. Try: roti ko 2 kar do.' };
    }
    quantity = value;
    query = query.replace(quantityMatch[0], ' ');
  }
  query = cleanQuery(query)
    .replace(/\b(quantity|qty|servings?|pieces?|make|last|latest)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!query || query.length < 2) {
    return { kind: 'invalid_action', message: 'Tell me which food to edit. Try: roti double kar do.' };
  }
  if (multiplier === undefined && quantity === undefined) {
    return { kind: 'invalid_action', message: `Tell me the new quantity for ${query}. Try: ${query} ko 2 kar do, or ${query} double kar do.` };
  }
  const value = multiplier ?? quantity ?? 0;
  if (!Number.isFinite(value) || value <= 0 || value > 20) {
    return { kind: 'invalid_action', message: 'Keep the edited quantity between 0 and 20. I did not change anything.' };
  }
  return {
    kind: 'edit_food',
    query,
    ...(meal ? { meal } : {}),
    ...(multiplier !== undefined ? { multiplier } : { quantity }),
  };
}

function parseSavedMeal(text: string): ChatAction | null {
  if (!/\b(saved|routine)\b/.test(text)) return null;
  if (!/\b(add|log|record|daalo|dalo|jodo|daal do|dal do|jod do|add karo|log karo)\b/.test(text)) return null;
  if (QUESTION_OR_ADVICE.test(text)) return null;
  const { meal, rest } = extractMeal(text);
  const query = cleanQuery(rest)
    .replace(/\b(saved|routine|meal|meals|wala|wali|wale)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!query || query.length < 2) {
    return { kind: 'invalid_action', message: 'Tell me which saved meal to add. Try: add my saved dal roti.' };
  }
  return { kind: 'add_saved_meal', query, ...(meal ? { meal } : {}) };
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
  const shortWeight = new RegExp(`^(?:mera\\s+)?(?:aaj ka\\s+)?(?:weight|wazan|vajan)\\s+${NUM}\\s*(?:kg|kilo|kilograms?|lbs?|pounds?)?$`).test(text);
  if (!ACTION_VERB.test(text) && !shortWeight) return null;
  if (ADVICE.test(text)) return null;
  if (/\b(tomorrow|next day)\b/.test(text)) {
    return { kind: 'invalid_action', message: 'Weight cannot be logged for a future day. I did not log anything.' };
  }
  const pounds = text.match(new RegExp(`${NUM}\\s*(?:lbs?|pounds?)\\b`));
  const withUnit = text.match(new RegExp(`${NUM}\\s*(?:kg|kilo|kilograms?|किलो)\\b`));
  const afterWord = text.match(new RegExp(`(?:weight|wazan|vajan)\\s*(?:ko\\s*)?(?:hai\\s*)?${NUM}\\b`));
  const raw = numberValue(pounds?.[1] ?? withUnit?.[1] ?? afterWord?.[1]);
  const weight = raw === null ? null : pounds ? raw / 2.2046226218 : raw;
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
  const fluidOunces = text.match(new RegExp(`${NUM}\\s*(?:fl\\s*oz|fluid\\s*ounces?)\\b`));
  const litre = text.match(new RegExp(`${NUM}\\s*(?:litres?|liters?|ltr|l)\\b`));
  const glass = text.match(new RegExp(`${NUM}\\s*(?:glass|gilas|गिलास)\\b`));
  if (fluidOunces) {
    const value = numberValue(fluidOunces[1]);
    amountMl = value === null ? null : value * 29.5735295625;
  } else if (ml) {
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
  return parseMemory(text, normalized)
    ?? parseDelete(normalized)
    ?? parseEditFood(normalized)
    ?? parseSavedMeal(normalized)
    ?? parseSteps(normalized)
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
    .reduce((sum, log) => sum + (log.waterMl ?? 0), 0);
  return Math.round(logged + fromFood);
}

export function scaleChatFood(food: Food, quantity: number, grams?: number): Food {
  if (grams && !(food.servingGrams && food.servingGrams > 0)) {
    const per100 = food.nutritionPer100g;
    if (!per100 || !Object.values(per100).every(value => value === undefined || (Number.isFinite(value) && value >= 0))) {
      throw new RangeError('The serving weight is unknown so gram nutrition cannot be worked out.');
    }
    const factor = grams / 100;
    const scaled: Food = {
      ...food,
      serving: `${grams} g`,
      servingGrams: grams,
      macros: scaleMacros(per100, factor),
      fiber: per100.fiber === undefined ? undefined : Math.round(per100.fiber * factor * 10) / 10,
      sugar: per100.sugar === undefined ? undefined : Math.round(per100.sugar * factor * 10) / 10,
      sodiumMg: per100.sodiumMg === undefined ? undefined : Math.round(per100.sodiumMg * factor),
      saturatedFat: per100.saturatedFat === undefined ? undefined : Math.round(per100.saturatedFat * factor * 10) / 10,
      micronutrients: undefined,
      waterMl: undefined,
    };
    return scaled;
  }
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
    ...(food.waterMl !== undefined ? { waterMl: Math.round(food.waterMl * multiplier) } : { waterMl: undefined }),
  };
}

/**
 * Patch accepted by the store food editor. Identity fields are excluded from
 * the type and also stripped at runtime, so a scaled Food or FoodLog can be
 * passed without moving the entry to another day or meal.
 */
export type FoodLogPatch = Omit<Partial<FoodLog>, 'id' | 'date' | 'meal' | 'createdAt' | 'macros'> & {
  macros?: Partial<Macros>;
};

export function mergeFoodLogUpdate(existing: FoodLog, patch: FoodLogPatch | Food | FoodLog): FoodLog {
  const rest = { ...(patch as Partial<FoodLog>) };
  delete rest.id;
  delete rest.date;
  delete rest.meal;
  delete rest.createdAt;
  const merged: FoodLog = {
    ...existing,
    ...rest,
    macros: { ...existing.macros, ...(patch.macros ?? {}) },
    id: existing.id,
    date: existing.date,
    meal: existing.meal,
    createdAt: existing.createdAt,
  };
  merged.name = merged.name.trim();
  merged.serving = merged.serving.trim();
  if (!merged.name || merged.name.length > 300 || !merged.serving || merged.serving.length > 500
    || !Object.values(merged.macros).every(value => Number.isFinite(value) && value >= 0)
    || merged.macros.calories > 20000
    || Math.max(merged.macros.protein, merged.macros.carbs, merged.macros.fat) > 3000) {
    throw new RangeError('Enter a food name and valid nutrition values.');
  }
  return merged;
}

function historyKeyOf(food: Food): string | null {
  try { return foodHistoryKey(food); } catch { return null; }
}

function historyEntryFor(log: FoodLog, lastLoggedAt: string, logCount: number): FoodHistoryEntry {
  const food: Partial<FoodLog> = { ...log };
  delete food.date;
  delete food.meal;
  delete food.createdAt;
  return {
    ...(food as Food),
    id: foodHistoryKey(log),
    macros: { ...log.macros },
    ...(log.micronutrients ? { micronutrients: { ...log.micronutrients } } : {}),
    lastLoggedAt,
    logCount,
  };
}

/**
 * Reconcile food history after an in-place edit without recounting the log.
 * The edited entry keeps its original count and last-logged time when it is
 * the only log with that identity. When other logs share the old identity,
 * one count moves to the new identity and the old entry stays for them.
 */
export function updateFoodHistoryForEdit(
  history: readonly FoodHistoryEntry[],
  before: FoodLog,
  after: FoodLog,
  logsAfter: readonly FoodLog[],
): FoodHistoryEntry[] {
  const oldKey = historyKeyOf(before);
  const newKey = historyKeyOf(after);
  if (!oldKey || !newKey) return [...history];
  const matches = (entry: FoodHistoryEntry, key: string) => entry.id === key || historyKeyOf(entry) === key;
  const oldEntry = history.find(entry => matches(entry, oldKey));
  const newEntry = oldKey === newKey ? oldEntry : history.find(entry => matches(entry, newKey));
  const otherOldLogs = logsAfter.filter(log => log.id !== after.id && historyKeyOf(log) === oldKey).length;

  let next: FoodHistoryEntry[];
  if (oldKey === newKey) {
    const updated = historyEntryFor(after, oldEntry?.lastLoggedAt ?? after.createdAt, oldEntry?.logCount ?? 1);
    next = oldEntry
      ? history.map(entry => (matches(entry, oldKey) ? updated : entry))
      : [...history, updated];
  } else if (!oldEntry && !newEntry) {
    next = [...history, historyEntryFor(after, after.createdAt, 1)];
  } else if (!oldEntry && newEntry) {
    const updated = historyEntryFor(
      after,
      Date.parse(newEntry.lastLoggedAt) >= Date.parse(after.createdAt) ? newEntry.lastLoggedAt : after.createdAt,
      newEntry.logCount + 1,
    );
    next = history.map(entry => (matches(entry, newKey) ? updated : entry));
  } else if (oldEntry && !newEntry && otherOldLogs === 0) {
    const updated = historyEntryFor(after, oldEntry.lastLoggedAt, oldEntry.logCount);
    next = history.map(entry => (matches(entry, oldKey) ? updated : entry));
  } else if (oldEntry && !newEntry) {
    const keptOld = { ...oldEntry, logCount: Math.max(otherOldLogs, oldEntry.logCount - 1) };
    next = [
      ...history.map(entry => (matches(entry, oldKey) ? keptOld : entry)),
      historyEntryFor(after, after.createdAt, 1),
    ];
  } else if (oldEntry && newEntry && otherOldLogs === 0) {
    const updated = historyEntryFor(
      after,
      Date.parse(newEntry.lastLoggedAt) >= Date.parse(oldEntry.lastLoggedAt) ? newEntry.lastLoggedAt : oldEntry.lastLoggedAt,
      newEntry.logCount + oldEntry.logCount,
    );
    next = history
      .filter(entry => !matches(entry, oldKey))
      .map(entry => (matches(entry, newKey) ? updated : entry));
  } else {
    const keptOld = { ...oldEntry!, logCount: Math.max(otherOldLogs, oldEntry!.logCount - 1) };
    const updated = historyEntryFor(
      after,
      Date.parse(newEntry!.lastLoggedAt) >= Date.parse(after.createdAt) ? newEntry!.lastLoggedAt : after.createdAt,
      newEntry!.logCount + 1,
    );
    next = history.map(entry => {
      if (matches(entry, oldKey)) return keptOld;
      if (matches(entry, newKey)) return updated;
      return entry;
    });
  }
  return next.sort((a, b) => Date.parse(b.lastLoggedAt) - Date.parse(a.lastLoggedAt)
    || b.logCount - a.logCount
    || a.id.localeCompare(b.id));
}
