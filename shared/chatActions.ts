import { diaryValuesEqual } from './diaryMerge';
import { foodHistoryKey, sortRecentFoodHistory } from './foodHistory';
import { scaleIngredientEstimates } from './ingredientEstimate';
import { estimateCapsForGrams, mealForHour, scaleMacros } from './nutrition';
import { validWaterMl } from './water';
import type { Food, FoodHistoryEntry, FoodLog, Macros, MealType, SavedFood, WaterLog } from './types';

export type ChatAction =
  | { kind: 'add_water'; amountMl: number }
  | { kind: 'add_food'; query: string; quantity: number; grams?: number; meal: MealType }
  | { kind: 'add_saved_meal'; query: string; meal?: MealType }
  | { kind: 'delete_food'; query: string; meal?: MealType; requiresConfirmation: true }
  | { kind: 'edit_food'; query: string; meal?: MealType; multiplier?: number; quantity?: number; grams?: number }
  | { kind: 'delete_latest_water'; requiresConfirmation: true }
  | { kind: 'delete_weight'; requiresConfirmation: true }
  | { kind: 'remember_memory'; text: string; followUp?: string }
  | { kind: 'forget_memory'; text: string; requiresConfirmation: true; followUp?: string }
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
const FOOD_WATER = /\b(coconut water|nariyal paani|nariyal pani|narial paani|water chestnut|singhara|singhada)\b/;
const COMMAND_WORDS = /\b(add|log|record|note|update|set|change|edit|delete|remove|daalo|dalo|jodo|karo|kardo|kar do|hatao|hata do|mitao|badlo|badal|khaya|khayi|piya|piyi|drank|ate)\b/;
const QUESTION_WORDS = /\b(kya|what|how|should|kitna|kitni|kaise|kab|kyun|kyu|chahiye|karun|karu|batao)\b/;

function isQuestionText(normalized: string): boolean {
  return QUESTION_WORDS.test(normalized);
}

function hasNegation(normalized: string): boolean {
  if (/\b(do not|don t|dont|never)\b/.test(normalized)) return true;
  if (/\b(not|no)\s+(add|log|record|delete|remove|change|set|edit|update)\b/.test(normalized)) return true;
  if (/\b(add|log|record|delete|remove|change|set|edit|update)\s+(no|nahi|nahin)\b/.test(normalized)) return true;
  if (/\bmat\b/.test(normalized) && COMMAND_WORDS.test(normalized)) return true;
  if (/\b(nahi|nahin)\s+(add|log|record|delete|remove|change|set|edit|update|karna|karo|kardo|khaya|khayi|piya|piyi)\b/.test(normalized)) return true;
  if (/\bna\s+(karo|karna|add|log|delete)\b/.test(normalized)) return true;
  if (/\b(karna|karo|kardo)\s+(nahi|nahin)\b/.test(normalized)) return true;
  if (/\b(steps?|kadam)\b/.test(normalized) && /\b(goal|target)\b/.test(normalized)
    && /\b(nahi|nahin|mat|not|never|no)\b/.test(normalized)) return true;
  if (/\b(weight|wazan|vajan)\b/.test(normalized)
    && /\b(nahi|nahin|mat)\b/.test(normalized) && COMMAND_WORDS.test(normalized)) return true;
  return false;
}

function hasCommandIntent(normalized: string): boolean {
  if (COMMAND_WORDS.test(normalized)) return true;
  if (/\b(steps?|kadam)\b/.test(normalized) && /\b(goal|target)\b/.test(normalized)) return true;
  if (/\b(weight|wazan|vajan)\b/.test(normalized) && /\d/.test(normalized)) return true;
  return false;
}

// A real advice question goes to the coach model. It never runs a
// diary action. A Hinglish imperative still counts as a command
// even when a question word sits beside it.
function isAdviceQuestion(normalized: string): boolean {
  if (/\b(karo|kardo|kar do|daalo|dalo|jodo|hatao|hatado|mitao|badlo)\b/.test(normalized)) return false;
  if (/^(add|log|record|delete|remove|set|change|edit)\b/.test(normalized)) return false;
  return /\b(should|chahiye|karun|karu|khaun|piun|piyun|how much|how many|kitna|kitni|kaise|kab|kyun|kyu|how do i|how to|can i|could i|what if|kya main|kya mujhe)\b/.test(normalized);
}

function hasNonTodayDate(normalized: string): boolean {
  if (/\b(yesterday|tomorrow|kal|parso|parson|beeta kal|aane wala kal|next day|next week|last week|next month|last month|not today|aaj nahi|pichhle hafte|pichle hafte|agle hafte|agla hafta|agle din|pichhle din|pichle din|agle mahine|pichhle mahine|pichle mahine)\b/.test(normalized)) return true;
  if (/\b\d{4} \d{1,2} \d{1,2}\b/.test(normalized)) return true;
  if (/\b\d{1,2} \d{1,2} \d{2,4}\b/.test(normalized)) return true;
  if (/\b\d{1,2}(st|nd|rd|th)? (jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\b/.test(normalized)) return true;
  if (/\b(jan|january|feb|february|mar|march|apr|april|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december) \d{1,2}(st|nd|rd|th)?\b/.test(normalized)) return true;
  return false;
}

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
    /^(?:please\s+)?(?:do\s+not|don'?t|dont|never)\s+remember(?:\s+that)?\s*[:,-]?\s*(.+)$/i,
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
    /^(?:please\s+)?(?:do\s+not|don'?t|dont|never)\s+forget(?:\s+that)?\s*[:,-]?\s*(.+)$/i,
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
  if ((/\b(water|paani|pani)\b/.test(text) || text.includes('पानी')) && !FOOD_WATER.test(text)) {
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
  if (NON_FOOD_NOUNS.test(text.replace(FOOD_WATER, 'food'))) {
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
  const gramMatch = text.match(new RegExp(`${NUM}\\s*(kg|kilo|kilograms?|grams?|gm|g)\\b`));
  const quantityMatch = text.match(new RegExp(`(?:quantity|qty|servings?|pieces?)\\s*(?:to|ko|=)?\\s*${NUM}\\b`))
    ?? text.match(new RegExp(`${NUM}\\s*(?:servings?|pieces?|plates?|bowls?|katori|cups?)\\b`))
    ?? text.match(new RegExp(`\\b(?:to|ko)\\s+${NUM}\\b`))
    ?? text.match(new RegExp(`\\b${NUM}\\s+(?:kar do|karo|kardo)\\b`))
    ?? text.match(new RegExp(`\\bmake\\b.*\\b${NUM}$`));
  const hasAmount = Boolean(multiplierWord || timesMatch || quantityMatch || gramMatch);
  const makeVerb = /\b(kar do|karo|kardo|make)\b/.test(text);
  if (!editVerb && !(hasAmount && makeVerb)) return null;
  if (!editVerb && /\b(add|log|record|daalo|dalo|jodo)\b/.test(text)) return null;
  if (QUESTION_OR_ADVICE.test(text)) return null;
  if (NON_FOOD_NOUNS.test(text.replace(FOOD_WATER, 'food'))) return null;

  const { meal, rest } = extractMeal(text);
  let query = rest;
  let multiplier: number | undefined;
  let quantity: number | undefined;
  let grams: number | undefined;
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
  } else if (gramMatch) {
    const value = numberValue(gramMatch[1]);
    if (value === null) {
      return { kind: 'invalid_action', message: 'I could not understand that weight, so I did not change anything. Try: paneer ko 200 gram kar do.' };
    }
    grams = /kg|kilo/.test(gramMatch[2]!) ? value * 1000 : value;
    query = query.replace(gramMatch[0], ' ');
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
  if (multiplier === undefined && quantity === undefined && grams === undefined) {
    return { kind: 'invalid_action', message: `Tell me the new quantity for ${query}. Try: ${query} ko 2 kar do, or ${query} double kar do.` };
  }
  const value = multiplier ?? quantity ?? 0;
  if (grams !== undefined) {
    if (!Number.isFinite(grams) || grams <= 0 || grams > 5000) {
      return { kind: 'invalid_action', message: 'Keep the edited food weight between 1 and 5000 grams. I did not change anything.' };
    }
  } else if (!Number.isFinite(value) || value <= 0 || value > 100) {
    return { kind: 'invalid_action', message: 'Keep the edited quantity between 0 and 100. I did not change anything.' };
  }
  return {
    kind: 'edit_food',
    query,
    ...(meal ? { meal } : {}),
    ...(multiplier !== undefined ? { multiplier } : grams !== undefined ? { grams } : { quantity }),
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
  // Every amount in the command with its place in the text.
  // A from old to new command must take the new target value.
  // Two amounts with no clear target ask instead of guessing.
  const amounts: { value: number; index: number }[] = [];
  const amountPattern = new RegExp(`${NUM}\\s*(k|hazaar|hazar|thousand)?\\b`, 'g');
  for (const match of text.matchAll(amountPattern)) {
    const base = numberValue(match[1]);
    if (base === null) continue;
    const value = match[2] ? base * 1000 : base;
    if (!match[2] && (value < 100 || !Number.isInteger(value))) continue;
    amounts.push({ value, index: match.index ?? 0 });
  }
  let steps: number | null = null;
  const distinct = [...new Set(amounts.map(amount => amount.value))];
  if (distinct.length === 1) {
    steps = distinct[0]!;
  } else if (distinct.length > 1) {
    const targetMatches = [...text.matchAll(/\b(?:to|tak)\b/g)];
    const lastTargetAt = targetMatches.length ? targetMatches[targetMatches.length - 1]!.index ?? -1 : -1;
    const afterTarget = lastTargetAt >= 0
      ? amounts.filter(amount => amount.index > lastTargetAt)
      : [];
    const targetValues = [...new Set(afterTarget.map(amount => amount.value))];
    if (targetValues.length === 1 && /\bfrom\b/.test(text.slice(0, lastTargetAt))) {
      steps = targetValues[0]!;
    } else {
      return { kind: 'invalid_action', message: 'That steps goal has two amounts so I did not change anything. Tell me only the new goal. Try: set my steps goal to 10000.' };
    }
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
  const kgGram = text.match(new RegExp(`${NUM}\\s*(?:kg|kilo|kilograms?|किलो)\\s*(?:and\\s+|aur\\s+)?${NUM}\\s*(?:grams?|gm|g)\\b`));
  const withUnit = text.match(new RegExp(`${NUM}\\s*(?:kg|kilo|kilograms?|किलो)\\b`));
  const gramOnly = text.match(new RegExp(`${NUM}\\s*(?:grams?|gm|g)\\b`));
  const afterWord = text.match(new RegExp(`(?:weight|wazan|vajan)\\s*(?:ko\\s*)?(?:hai\\s*)?${NUM}\\b`));
  let weight: number | null = null;
  if (kgGram) {
    const kg = numberValue(kgGram[1]);
    const gram = numberValue(kgGram[2]);
    if (kg === null || gram === null || !Number.isInteger(kg) || gram < 0 || gram >= 1000) {
      return { kind: 'invalid_action', message: 'Write weight as whole kg plus grams under 1000. Try: log weight 68 kg 500 gram. I did not log anything.' };
    }
    weight = kg + gram / 1000;
  } else if (gramOnly && withUnit) {
    return { kind: 'invalid_action', message: 'That weight has two amounts so I did not log anything. Try: log weight 68 kg 500 gram.' };
  } else {
    const raw = numberValue(pounds?.[1] ?? withUnit?.[1] ?? afterWord?.[1]);
    weight = raw === null ? null : pounds ? raw / 2.2046226218 : raw;
  }
  if (weight === null) {
    return { kind: 'invalid_action', message: 'I could not understand that weight, so I did not log anything. Try: log my weight as 68.5 kg.' };
  }
  if (weight < 30 || weight > 400) {
    return { kind: 'invalid_action', message: 'Weight must be between 30 and 400 kg. I did not log anything.' };
  }
  return { kind: 'log_weight', weightKg: Math.round(weight * 1000) / 1000 };
}

function parseWater(text: string, glassSizeMl: number): ChatAction | null {
  if (FOOD_WATER.test(text)) return null;
  const hasWaterWord = /\b(water|paani|pani)\b/.test(text) || text.includes('पानी');
  if (!hasWaterWord) return null;
  const drank = /\b(piya|piyi|pi liya|pi li|peeya|drank|drink)\b/.test(text);
  if (!ACTION_VERB.test(text) && !drank) return null;
  if (ADVICE.test(text) && !/\b(karo|kardo|kar do|log|record)\b/.test(text)) return null;
  let amountMl: number | null = null;
  const ml = text.match(new RegExp(`${NUM}\\s*(?:ml|millilitres?|milliliters?)\\b`));
  const fluidOunces = text.match(new RegExp(`${NUM}\\s*(?:fl\\s*oz|fluid\\s*ounces?)\\b`));
  const litre = text.match(new RegExp(`${NUM}\\s*(?:litres?|liters?|ltr|l)\\b`));
  const glass = text.match(new RegExp(`${NUM}\\s*(?:glasses|glass|gilas|गिलास)\\b`));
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
  } else if (/\b(glasses|glass|gilas)\b/.test(text)) {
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
  const eaten = /\b(khaya|khayi|khaye|kha liya|kha li|ate|eaten|piya|piyi|pi liya|pi li|drank)\b/.test(text);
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
  const gramMatch = rest.match(new RegExp(`${NUM}\\s*(kg|kilo|kilograms?|grams?|gm|g)\\b`));
  const volumeMatch = gramMatch ? null : rest.match(new RegExp(`${NUM}\\s*(ml|litres?|liters?|ltr|l)\\b`));
  if (gramMatch) {
    const value = numberValue(gramMatch[1]);
    const exactGrams = value === null ? null : /kg|kilo/.test(gramMatch[2]!) ? value * 1000 : value;
    if (exactGrams === null || exactGrams < 1 || exactGrams > 5000) {
      return { kind: 'invalid_action', message: 'Keep the food weight between 1 and 5000 grams. I did not add anything.' };
    }
    grams = exactGrams;
    rest = rest.replace(gramMatch[0], ' ');
  } else if (volumeMatch) {
    const value = numberValue(volumeMatch[1]);
    const volumeMl = value === null ? null : volumeMatch[2] === 'ml' ? value : value * 1000;
    if (volumeMl === null || volumeMl < 1 || volumeMl > 5000) {
      return { kind: 'invalid_action', message: 'Keep the food amount between 1 and 5000 ml. I did not add anything.' };
    }
    grams = volumeMl;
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
    .replace(/\b(maine|mene|main|aaj|today|khaya|khayi|khaye|ate|eaten|piya|piyi|drank|hai|tha|thi|liya|li)\b/g, ' ')
    .replace(/\b(mein|me|mai|ka|ki|ke|for|to|my|the|a|an|in|on|food|khana)\b/g, ' ')
    .replace(/\b(servings?|pieces?|plates?|bowls?|katori|cups?|glasses|glass|gilas|of)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!timesMatch && !grams) {
    const quantityMatch = rest.match(new RegExp(`^${NUM}\\s+`)) ?? rest.match(new RegExp(`\\s${NUM}$`));
    if (quantityMatch) {
      const value = numberValue(quantityMatch[1]);
      if (value !== null && (value <= 0 || value > 100)) {
        return { kind: 'invalid_action', message: 'Keep the food quantity between 1 and 100. I did not add anything.' };
      }
      if (value !== null) {
        quantity = value;
        rest = rest.replace(quantityMatch[0], ' ').replace(/\s+/g, ' ').trim();
      }
    }
  }

  if (!rest || rest.length < 2) {
    return { kind: 'invalid_action', message: 'I could not understand the food name, so I did not add anything. Try: add 2 roti.' };
  }
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100) {
    return { kind: 'invalid_action', message: 'I could not understand the food quantity, so I did not add anything. Keep the quantity between 1 and 100.' };
  }
  if (grams && quantity !== 1) {
    // A times count beside a gram amount multiplies the amount.
    // Two lots of 200 g paneer save as 400 g in one entry.
    const totalGrams = Math.round(grams * quantity * 1000) / 1000;
    if (totalGrams > 5000) {
      return { kind: 'invalid_action', message: 'Keep the total food weight up to 5000 grams. I did not add anything.' };
    }
    grams = totalGrams;
    quantity = 1;
  }
  return { kind: 'add_food', query: rest, quantity, ...(grams ? { grams } : {}), meal };
}

function parseSingleAction(text: string, normalized: string, glassSizeMl: number, hour: number): ChatAction | null {
  return parseMemory(text, normalized)
    ?? parseDelete(normalized)
    ?? parseEditFood(normalized)
    ?? parseSavedMeal(normalized)
    ?? parseSteps(normalized)
    ?? parseWeight(normalized)
    ?? parseWater(normalized, glassSizeMl)
    ?? parseFood(normalized, hour);
}

function splitSegments(text: string): string[] {
  return text
    .split(/(?<!\d)[.;]\s+|(?<!\d),\s+|\n+|\s*\+\s*|\s*&\s*|\s+(?:and|aur|plus|then|phir)\s+/i)
    .map(part => part.replace(/[.;]+$/, '').trim())
    .filter(part => part.length > 1);
}

function startsWithQuestion(normalized: string): boolean {
  return /^(what|how|should|kya|kitna|kitni|kaise|kab|kyun|kyu|batao)\b/.test(normalized);
}

function isSplitQuestion(original: string, normalized: string): boolean {
  return original.trim().endsWith('?')
    || /\b(should|chahiye|karun|karu|khaun|piun|batao)\b/.test(normalized)
    || /^(how much|how many|kitna|kitni)\b/.test(normalized);
}

function splitMemoryAction(text: string, glassSizeMl: number, hour: number): ChatAction | null {
  const boundary = /(\.\s+|;\s*|,\s+|\s+(?:and|aur|plus|then|phir)\s+)/gi;
  let match: RegExpExecArray | null;
  while ((match = boundary.exec(text)) !== null) {
    const left = text.slice(0, match.index).trim();
    const right = text.slice(match.index + match[0].length).trim();
    if (left.length < 3 || right.length < 3) continue;
    const leftMemory = parseMemory(left, normalize(left));
    const rightMemory = parseMemory(right, normalize(right));
    const rightAction = parseSingleAction(right, normalize(right), glassSizeMl, hour);
    const leftAction = parseSingleAction(left, normalize(left), glassSizeMl, hour);
    if (leftMemory && (leftMemory.kind === 'remember_memory' || leftMemory.kind === 'forget_memory')
      && (isSplitQuestion(right, normalize(right)) || (rightAction && COMMAND_WORDS.test(normalize(right))))) {
      return { ...leftMemory, followUp: right };
    }
    if (rightMemory && (rightMemory.kind === 'remember_memory' || rightMemory.kind === 'forget_memory')
      && (isSplitQuestion(left, normalize(left)) || (leftAction && leftAction.kind !== 'invalid_action'))) {
      return { ...rightMemory, followUp: left };
    }
  }
  return null;
}

function compoundAction(text: string, normalized: string, glassSizeMl: number, hour: number): ChatAction | null {
  const kgGram = normalized.match(/\b\d+(?:\.\d+)?\s*(kg|kilo|kilograms?)\s+(and\s+|aur\s+)?\d+(?:\.\d+)?\s*(grams?|gm|g)\b/);
  const kgGramWeight = Boolean(kgGram) && /\b(weight|wazan|vajan)\b/.test(normalized);
  if (kgGramWeight && kgGram) {
    // The kg gram amount is one weight command. Any other command
    // or question outside that amount must wait its turn. Words
    // that only frame the weight itself stay allowed.
    const outside = `${normalized.slice(0, kgGram.index ?? 0)} ${normalized.slice((kgGram.index ?? 0) + kgGram[0].length)}`;
    const secondCommand = /\b(add|delete|remove|edit|daalo|dalo|jodo|hatao|hatado|mitao|badlo|badal|khaya|khayi|piya|piyi|drank|ate|steps?|kadam|goal|target|water|paani|pani|double|triple|half|aadha|aadhi|saved|routine|remember|forget)\b/.test(outside)
      || isQuestionText(outside);
    if (secondCommand) {
      return { kind: 'invalid_action', message: 'Please send one command at a time so nothing is changed by mistake. I did not change anything yet.' };
    }
  }
  const segments = splitSegments(text);
  if (segments.length < 2) return null;
  let actions = kgGramWeight ? 1 : 0;
  let questions = 0;
  let memories = 0;
  for (const segment of segments) {
    const segmentNorm = normalize(segment);
    if (kgGramWeight
      && (/\b(weight|wazan|vajan)\b/.test(segmentNorm)
        || /\b\d+(?:\.\d+)?\s*(kg|kilo|kilograms?|grams?|gm|g)\b/.test(segmentNorm))
      && !/\b(add|delete|remove|edit|daalo|dalo|jodo|hatao|hatado|mitao|badlo|badal|steps?|kadam|water|paani|pani)\b/.test(segmentNorm)) {
      continue;
    }
    const action = parseSingleAction(segment, segmentNorm, glassSizeMl, hour);
    if (action?.kind === 'remember_memory' || action?.kind === 'forget_memory') {
      memories += 1;
      continue;
    }
    if (action && action.kind !== 'invalid_action') {
      actions += 1;
      continue;
    }
    if (startsWithQuestion(segmentNorm) || isQuestionText(segmentNorm)) {
      questions += 1;
      continue;
    }
    const bareFood = segmentNorm.split(' ').length <= 4
      && !/\b(walk|run|sleep|rest|exercise|workout|gym)\b/.test(segmentNorm)
      && /\b(add|log|record|daalo|dalo|jodo)\b/.test(normalized);
    if (bareFood) {
      const inherited = parseSingleAction(`add ${segment}`, `add ${segmentNorm}`, glassSizeMl, hour);
      if (inherited && inherited.kind !== 'invalid_action') actions += 1;
      else if (/\b(water|paani|pani)\b/.test(segmentNorm)) actions += 1;
    }
  }
  if (memories > 0) return null;
  if (actions >= 2 || (actions >= 1 && questions >= 1)) {
    return { kind: 'invalid_action', message: 'Please send one command at a time so nothing is changed by mistake. I did not change anything yet.' };
  }
  return null;
}

export function parseChatAction(text: string, options: ChatActionOptions = {}): ChatAction | null {
  const normalized = normalize(text);
  if (!normalized) return null;
  const glassSizeMl = options.glassSizeMl && options.glassSizeMl > 0 ? Math.round(options.glassSizeMl) : 250;
  const hour = options.hour ?? new Date().getHours();
  const split = splitMemoryAction(text, glassSizeMl, hour);
  if (split) return split;
  const memory = parseMemory(text, normalized);
  if (memory) return memory;
  const compound = compoundAction(text, normalized, glassSizeMl, hour);
  if (compound) return compound;
  if (isAdviceQuestion(normalized)) return null;
  // A question word beside a command never skips the negation
  // check or the today only check below.
  if (hasNegation(normalized) && hasCommandIntent(normalized)) {
    return { kind: 'invalid_action', message: 'Okay. I did not add, change or delete anything.' };
  }
  if (hasNonTodayDate(normalized) && hasCommandIntent(normalized)) {
    return { kind: 'invalid_action', message: 'Chat actions work for today only, so I did not change anything. Send the command again on that day.' };
  }
  return parseSingleAction(text, normalized, glassSizeMl, hour);
}

export function waterTotalMlForDay(
  waterLogs: readonly WaterLog[],
  foodLogs: readonly FoodLog[],
  date: string,
): number {
  const logged = waterLogs.filter(log => log.date === date && validWaterMl(log.amountMl)).reduce((sum, log) => sum + log.amountMl, 0);
  const fromFood = foodLogs
    .filter(log => log.date === date)
    .reduce((sum, log) => sum + (validWaterMl(log.waterMl) ? log.waterMl : 0), 0);
  return Math.round(logged + fromFood);
}

// Count-bearing portions can be used by a later absolute-quantity edit.
// Pack descriptions (e.g. "6 x 50 g") and fluid/weight units are not counts.
const SERVING_COUNT = /^(\d+(?:\.\d+)?)(\s*(?:servings?|pieces?|pcs?|plates?|bowls?|katori|cups?|medium|small|large|roti|rotis|chapati|chapatis|banana|bananas|egg|eggs|idli|idlis|dosa|dosas|samosa|samosas|biscuit|biscuits|cookie|cookies|slice|slices))?$/i;

function countedServing(food: Food): RegExpMatchArray | null {
  if (food.quantity?.trim()) return food.quantity.trim().match(SERVING_COUNT);
  // Catalogue results have a serving label, not a quantity. Only use
  // explicit counts; never infer a number of pieces from a mass or pack.
  const label = food.serving.trim().replace(/\s*\(\s*~?\s*\d+(?:\.\d+)?\s*g\s*\)\s*$/i, '');
  const match = label.match(SERVING_COUNT);
  return match?.[2]?.trim() ? match : null;
}

export function scaleChatFood(food: Food, quantity: number, grams?: number): Food {
  if (grams !== undefined && (!Number.isFinite(grams) || grams <= 0)) {
    throw new RangeError('Gram quantity must be positive.');
  }
  if (grams && !(food.servingGrams && food.servingGrams > 0)) {
    const per100 = food.nutritionPer100g;
    if (!per100 || ![per100.calories, per100.protein, per100.carbs, per100.fat].every(value => Number.isFinite(value) && value >= 0)
      || !Object.values(per100).every(value => value === undefined || (Number.isFinite(value) && value >= 0))) {
      throw new RangeError('The serving weight is unknown so gram nutrition cannot be worked out.');
    }
    const factor = grams / 100;
    const scaled: Food = {
      ...food,
      serving: `${grams} g`,
      servingGrams: grams,
      // quantity can also describe a retail pack; preserve it unless it
      // is a piece count that the next edit would misread as this portion.
      ...(food.quantity && SERVING_COUNT.test(food.quantity.trim()) ? { quantity: `${grams} g` } : {}),
      // Label macros are per 100 g. The original recipe is per serving,
      // and without that serving's weight there is no conversion factor.
      ingredients: undefined,
      macros: scaleMacros(per100, factor),
      fiber: per100.fiber === undefined ? undefined : Math.round(per100.fiber * factor * 10) / 10,
      sugar: per100.sugar === undefined ? undefined : Math.round(per100.sugar * factor * 10) / 10,
      sodiumMg: per100.sodiumMg === undefined ? undefined : Math.round(per100.sodiumMg * factor),
      saturatedFat: per100.saturatedFat === undefined ? undefined : Math.round(per100.saturatedFat * factor * 10) / 10,
      transFat: per100.transFat === undefined ? undefined : Math.round(per100.transFat * factor * 10) / 10,
      addedSugar: per100.addedSugar === undefined ? undefined : Math.round(per100.addedSugar * factor * 10) / 10,
      micronutrients: undefined,
      waterMl: undefined,
    };
    return scaled;
  }
  const multiplier = grams && food.servingGrams && food.servingGrams > 0
    ? grams / food.servingGrams
    : quantity;
  const macros = scaleMacros(food.macros, multiplier);
  const count = multiplier === 1 && food.quantity?.trim() ? null : countedServing(food);
  const serving = grams
    ? `${grams} g (${food.serving})`
    : quantity !== 1
      ? `${quantity} × ${food.serving}`
      : food.serving;
  return {
    ...food,
    serving,
    macros,
    ...(count ? { quantity: `${Math.round(Number(count[1]) * multiplier * 100) / 100}${count[2] ?? ''}` } : {}),
    ...(multiplier !== 1 && food.ingredients?.length
      ? { ingredients: scaleIngredientEstimates(food.ingredients, multiplier) } : {}),
    ...(food.servingGrams ? { servingGrams: Math.round(food.servingGrams * multiplier * 10) / 10 } : {}),
    ...(food.fiber !== undefined ? { fiber: Math.round(food.fiber * multiplier * 10) / 10 } : {}),
    ...(food.sugar !== undefined ? { sugar: Math.round(food.sugar * multiplier * 10) / 10 } : {}),
    ...(food.sodiumMg !== undefined ? { sodiumMg: Math.round(food.sodiumMg * multiplier) } : {}),
    ...(food.saturatedFat !== undefined ? { saturatedFat: Math.round(food.saturatedFat * multiplier * 10) / 10 } : {}),
    ...(food.transFat !== undefined ? { transFat: Math.round(food.transFat * multiplier * 10) / 10 } : {}),
    ...(food.addedSugar !== undefined ? { addedSugar: Math.round(food.addedSugar * multiplier * 10) / 10 } : {}),
    ...(food.micronutrients ? { micronutrients: Object.fromEntries(Object.entries(food.micronutrients).filter(([, value]) => Number.isFinite(value) && value >= 0).map(([key, value]) => [key, Math.round(value * multiplier * 1000) / 1000])) } : {}),
    ...(food.waterMl !== undefined ? { waterMl: Math.round(food.waterMl * multiplier) } : { waterMl: undefined }),
  };
}

export function scaleChatFoodEdit(
  log: FoodLog,
  action: Extract<ChatAction, { kind: 'edit_food' }>,
): Food | null {
  let multiplier: number | null = null;
  if (action.multiplier !== undefined) {
    multiplier = action.multiplier;
  } else if (action.grams !== undefined) {
    if (!log.servingGrams || !(log.servingGrams > 0)) return null;
    multiplier = action.grams / log.servingGrams;
  } else if (action.quantity !== undefined) {
    const count = countedServing(log);
    if (!count) return null;
    const base = Number(count[1]);
    if (!(base > 0)) return null;
    multiplier = action.quantity / base;
  }
  if (multiplier === null || !Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 100) return null;
  const scaled = scaleChatFood(log, multiplier, action.grams);
  const stored = String(log.quantity ?? '').trim();
  const count = stored.match(/^(\d+(?:\.\d+)?)(\s+.+)?$/);
  if (SERVING_COUNT.test(stored)) return scaled; // Already scaled with the portion.
  if (count && !/\b(kg|kilo|kilograms?|grams?|gm|g|ml|litres?|liters?|l)\b/i.test(stored)) {
    const nextCount = Math.round(Number(count[1]) * multiplier * 100) / 100;
    scaled.quantity = `${nextCount}${count[2] ?? ''}`;
  } else if (scaled.servingGrams && /\b(kg|kilo|kilograms?|grams?|gm|g)\b/i.test(stored)) {
    scaled.quantity = `${scaled.servingGrams} g`;
  }
  return scaled;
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
  delete rest.micronutrientEnrichment;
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
  // Caps scale with the known serving weight, so editing an honest
  // 5 kg pack log is not rejected. Unknown weight keeps old caps.
  const caps = estimateCapsForGrams(merged.servingGrams);
  if (!merged.name || merged.name.length > 300 || !merged.serving || merged.serving.length > 500
    || !Object.values(merged.macros).every(value => Number.isFinite(value) && value >= 0)
    || merged.macros.calories > caps.calories
    || Math.max(merged.macros.protein, merged.macros.carbs, merged.macros.fat) > caps.macro) {
    throw new RangeError('Enter a food name and valid nutrition values.');
  }
  return merged;
}

// Confirm and undo compare the whole entry. Name and serving and
// quantity and every macro and extra nutrient must still match.
// Any later revision makes the card stale. A generated sprite is
// only a picture change from the app itself so it stays allowed.
export function sameFoodLogEntry(
  current: FoodLog | null | undefined,
  expected: FoodLog | null | undefined,
): boolean {
  if (!current || !expected) return false;
  const withoutSprite = (log: FoodLog) => {
    const rest = { ...log };
    delete rest.generatedSpriteKey;
    delete rest.generatedImagePending;
    delete rest.micronutrientEnrichment;
    return rest;
  };
  return diaryValuesEqual(withoutSprite(current), withoutSprite(expected));
}

export function sameCoachSavedMeal(
  current: SavedFood | null | undefined,
  expected: SavedFood | null | undefined,
): boolean {
  if (!current || !expected) return false;
  return diaryValuesEqual(current, expected);
}

function historyKeyOf(food: Food): string | null {
  try { return foodHistoryKey(food); } catch { return null; }
}

function historyEntryFor(log: FoodLog, lastLoggedAt: string, logCount: number): FoodHistoryEntry {
  const food: Partial<FoodLog> = { ...log };
  delete food.date;
  delete food.meal;
  delete food.createdAt;
  delete food.micronutrientEnrichment;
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
  // Legacy rows may have an old id, so keep the exact fallback rather
  // than assuming every id was produced by the current history builder.
  // The same row is probed by find/map/filter for both keys: hash once.
  const historyKeys = new Map<FoodHistoryEntry, string | null>();
  const matches = (entry: FoodHistoryEntry, key: string) => {
    if (entry.id === key) return true;
    if (!historyKeys.has(entry)) historyKeys.set(entry, historyKeyOf(entry));
    return historyKeys.get(entry) === key;
  };
  const oldEntry = history.find(entry => matches(entry, oldKey));
  const newEntry = oldKey === newKey ? oldEntry : history.find(entry => matches(entry, newKey));
  // Same-identity edits (e.g. label extras and photo changes) retain
  // the existing count, and an absent old entry has nothing to split.
  // No reason to hash years of unrelated diary logs in either case.
  let otherOldLogs = 0;
  if (oldKey !== newKey && oldEntry) {
    for (const log of logsAfter) {
      if (log.id !== after.id && historyKeyOf(log) === oldKey) otherOldLogs++;
    }
  }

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
  return sortRecentFoodHistory(next);
}
