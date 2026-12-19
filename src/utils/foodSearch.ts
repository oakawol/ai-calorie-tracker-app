import type { Food, FoodLog, IndianFood } from '../../shared/types';

export function normalizeFoodName(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Bounded edit distance keeps a few hundred local names inexpensive to search. */
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...next) > 2) return 3;
    row = next;
  }
  return row[b.length]!;
}

const SYNONYMS: Record<string, string[]> = {
  sabzi: ['curry','masala','gravy','vegetable','vegetarian'], sabji: ['curry','masala','gravy','vegetable','vegetarian'],
  sabjii: ['curry','masala','gravy','vegetable','vegetarian'], sabazi: ['curry','masala','gravy','vegetable','vegetarian'], curry: ['masala','gravy','sabzi'],
  dal: ['daal','lentil'], daal: ['dal','lentil'], roti: ['chapati','phulka'], chapati: ['roti','phulka'],
  chawal: ['rice','bhaat'], bhaat: ['rice','chawal'], chai: ['tea'], chaai: ['tea','chai'],
  doodh: ['milk'], dahi: ['curd','yogurt','yoghurt'], curd: ['dahi','yogurt'],
  aloo: ['potato'], aalu: ['potato','aloo'], gajar: ['carrot'], matar: ['peas','pea'],
  pyaaz: ['onion'], pyaz: ['onion','pyaaz'], tamatar: ['tomato'], adrak: ['ginger'],
  lehsun: ['garlic'], haldi: ['turmeric'], mirchi: ['chilli','chili'], mirch: ['chilli','chili'],
  chilli: ['chili','mirchi'], chili: ['chilli','mirchi'], murgh: ['chicken'], murgi: ['chicken'],
  anda: ['egg'], andaa: ['egg','anda'], machli: ['fish'], machhli: ['fish'],
  mithaas: ['sweet','mithai'], mithai: ['sweet'], namkeen: ['snack','namkin'],
  nashta: ['breakfast','snack'], khana: ['meal','thali'], tiffin: ['thali','meal'],
  paratha: ['parantha'], parantha: ['paratha'], poha: ['pohe'], upma: ['uppma'],
  idli: ['idly'], dosa: ['dosai'], sambar: ['sambhar'], sambhar: ['sambar'],
  rajma: ['rajmah','kidney'], chole: ['chana','chickpea'], chana: ['chole','chickpea'],
  bhindi: ['okra'], baingan: ['brinjal','eggplant','aubergine'], lauki: ['bottle','gourd'],
  karela: ['bitter','gourd'], palak: ['spinach'], methi: ['fenugreek'], sarso: ['mustard'],
  imli: ['tamarind'], nimbu: ['lemon','lime'], aam: ['mango'], kela: ['banana'],
  seb: ['apple'], angoor: ['grapes','grape'], santra: ['orange'], tarbooz: ['watermelon'],
  phal: ['fruit'], fal: ['fruit'], fruits: ['fruit'], kivi: ['kiwi'],
  lychee: ['litchi'], litchi: ['lychee'], amrood: ['guava'], papita: ['papaya'],
  anar: ['pomegranate'], ananas: ['pineapple'], nashpati: ['pear'], aadu: ['peach'],
  kharbuja: ['muskmelon','cantaloupe'], narangi: ['orange'], khajoor: ['dates'],
  anjeer: ['fig'], kishmish: ['raisins'], shahtoot: ['mulberry'], rasbhari: ['goldenberry'],
  ber: ['jujube'], bel: ['bael'], kamrakh: ['star'], nariyal: ['coconut'],
  chikoo: ['sapota'], sitaphal: ['custard'], kathal: ['jackfruit'], aamla: ['amla'],
  chakotra: ['grapefruit'], strawberi: ['strawberry'], avacado: ['avocado'],
};
/** Light plural stemming so strawberries/cherries/grapes find the singular entry. */
function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith('oes')) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('ches')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}
const STEM_CACHE = new Map<string, string>();
function stemCached(word: string): string {
  let value = STEM_CACHE.get(word);
  if (value === undefined) {
    value = stem(word);
    if (STEM_CACHE.size > 20000) STEM_CACHE.clear();
    STEM_CACHE.set(word, value);
  }
  return value;
}
const WORDS_CACHE = new Map<string, string[]>();
function nameWords(name: string): string[] {
  let words = WORDS_CACHE.get(name);
  if (!words) {
    words = name.split(' ');
    if (WORDS_CACHE.size > 20000) WORDS_CACHE.clear();
    WORDS_CACHE.set(name, words);
  }
  return words;
}
function termMatches(term: string, words: string[]): number {
  let best = 0;
  const variants = [term, ...(SYNONYMS[term] ?? [])];
  for (const variant of variants) {
    const synonym = variant !== term;
    const stemmedVariant = stemCached(variant);
    for (const word of words) {
      const stemmedWord = stemCached(word);
      if (word === variant || stemmedWord === stemmedVariant) best = Math.max(best, synonym ? 14 : 20);
      // A two-letter word like "ki" must not prefix-match a typo like "kiwii".
      else if (word.startsWith(variant) || (word.length >= 3 && variant.startsWith(word)) || stemmedWord.startsWith(stemmedVariant)) best = Math.max(best, synonym ? 10 : 16);
      else if (variant.length >= 3) {
        const edits = distance(stemmedVariant, stemmedWord);
        if (edits <= (variant.length >= 6 ? 2 : 1)) best = Math.max(best, (synonym ? 8 : 12) - edits * 3);
      }
    }
  }
  return best;
}
function relevance(name: string, query: string): number {
  if (name === query) return 120;
  // Mango the fruit beats mangosteen for "mango": a whole first word scores
  // more than the query merely being a prefix of a longer word.
  if (name.startsWith(query)) return name.length === query.length || name[query.length] === ' ' ? 100 : 88;
  // Whole-word phrase (custard apple for apple) beats a substring (pineapple).
  if (` ${name} `.includes(` ${query} `)) return 92;
  if (name.includes(query)) return 85;
  const terms = query.split(' ').filter(term => !/^\d+(?:\.\d+)?$/.test(term)), words = nameWords(name);
  if (!terms.length) return 0;
  let score = 70, matched = 0;
  for (const term of terms) {
    const best = termMatches(term, words);
    if (best) matched++;
    score += best / terms.length;
  }
  if (!matched) return 0;
  // One strong term plus a dish word like sabzi still surfaces real dishes.
  if (matched < terms.length) score -= (terms.length - matched) * 9;
  return score > 72 ? score : 0;
}
export function indianFoodToFood(food: IndianFood): Food {
  const per100 = food.serving_grams > 0 ? 100 / food.serving_grams : 1;
  return { id: food.id, foodId: food.id, name: food.name, source: 'search', category: food.category,
    serving: /\d\s*g\b/i.test(food.serving_label) ? food.serving_label : `${food.serving_label} (~${food.serving_grams} g)`,
    servingGrams: food.serving_grams,
    macros: { calories: food.calories, protein: food.protein_g, carbs: food.carbs_g, fat: food.fat_g },
    fiber: food.fiber_g,
    ...(food.micronutrients ? { micronutrients: { ...food.micronutrients } } : {}),
    ...(food.micronutrients?.sugar_g !== undefined ? { sugar: food.micronutrients.sugar_g } : {}),
    ...(food.micronutrients?.sodium_mg !== undefined ? { sodiumMg: food.micronutrients.sodium_mg } : {}),
    ...(food.micronutrients?.saturated_fat_g !== undefined ? { saturatedFat: food.micronutrients.saturated_fat_g } : {}),
    nutritionPer100g: {
      calories: Math.round(food.calories * per100),
      protein: Math.round(food.protein_g * per100 * 10) / 10,
      carbs: Math.round(food.carbs_g * per100 * 10) / 10,
      fat: Math.round(food.fat_g * per100 * 10) / 10,
      fiber: Math.round(food.fiber_g * per100 * 10) / 10,
      ...(food.micronutrients?.sugar_g !== undefined ? { sugar: Math.round(food.micronutrients.sugar_g * per100 * 10) / 10 } : {}),
    },
    sourceName: food.id.startsWith('usda-') ? 'USDA FoodData Central' : 'Oakawol curated database',
  };
}

const PREPARED_WORDS = new Set(['chaat','lassi','juice','smoothie','shake','salad','pickle','chutney','jam','jelly','cake','pastry','raita','sharbat','squash','syrup','candy','halwa','kheer','bajji','pakoda','icecream','kulfi','panna','murabba','curry','masala']);
const PRODUCE_WORDS = new Set(['salad','kachumber','raw','boiled']);
const COMMON_FRUITS = ['Apple','Banana','Mango','Orange','Kiwi','Strawberry','Grapes','Papaya','Guava','Pomegranate','Watermelon','Pineapple','Avocado','Dragon Fruit','Blueberry','Pear','Peach','Plum','Cherry','Fig','Litchi','Muskmelon','Chikoo','Custard Apple','Jackfruit Ripe'];

const NAME_CACHE = new WeakMap<IndianFood, string[]>();
function foodNames(food: IndianFood): string[] {
  let names = NAME_CACHE.get(food);
  if (!names) {
    names = [food.name, ...food.local_names, `${food.name} ${food.category}`].map(normalizeFoodName);
    NAME_CACHE.set(food, names);
  }
  return names;
}

const HISTORY_CACHE = new WeakMap<readonly FoodLog[], Map<string, { count: number; latest: number }>>();
function foodHistoryIndex(logs: readonly FoodLog[]): Map<string, { count: number; latest: number }> {
  let history = HISTORY_CACHE.get(logs);
  if (history) return history;
  history = new Map();
  for (const log of logs) {
    const key = log.foodId ?? normalizeFoodName(log.name);
    const entry = history.get(key) ?? { count: 0, latest: 0 };
    entry.count++; entry.latest = Math.max(entry.latest, Date.parse(log.createdAt) || 0); history.set(key, entry);
  }
  HISTORY_CACHE.set(logs, history);
  return history;
}

/** Relevance leads; bounded personal boosts never introduce unrelated foods. */
export function searchIndianFoods(query: string, foods: readonly IndianFood[], logs: readonly FoodLog[], limit = 20, now = Date.now()): Food[] {
  const normalized = normalizeFoodName(query).slice(0, 120);
  const genericFruit = ['fruit','fruits','phal','fal'].includes(normalized);
  // "kiwi fruit" / "apple phal" means the plain fruit, not a dish with fruit in it.
  const effective = genericFruit ? normalized : normalized.replace(/ (?:fruit|fruits|phal)$/, '');
  const history = foodHistoryIndex(logs);
  return foods.map(food => {
    const names = foodNames(food);
    const primary = effective ? relevance(names[0]!, effective) : 0;
    let match = effective ? Math.max(
      primary ? primary + 6 : 0,
      ...names.slice(1, -1).map(name => relevance(name, effective)),
      // Category text may surface a dish but never outrank a real name match.
      Math.min(relevance(names[names.length - 1]!, effective), 74),
    ) : 1;
    if (effective && match > 0) {
      const firstNameWords = nameWords(names[0]!);
      const plainFruit = food.category.toLowerCase().startsWith('fruit') && !firstNameWords.some(word => PRODUCE_WORDS.has(word));
      if (genericFruit) {
        // Plain fruit first, common fruit before obscure; chaat and salads trail.
        const commonIndex = COMMON_FRUITS.indexOf(food.name);
        match = plainFruit ? (commonIndex >= 0 ? 120 - commonIndex * 0.1 : 110) : match - 30;
      } else {
        if (plainFruit && (names.includes(effective) || names.includes(normalized))) match += 10;
        // A single fruit word means the plain fruit before chaat/lassi/juice,
        // including prepared aliases such as apple gourd curry for tinda.
        if (!effective.includes(' ') && names.slice(0, -1).join(' ').split(' ').some(word => word !== effective && PREPARED_WORDS.has(word))) match -= 22;
      }
    }
    const personal = history.get(food.id) ?? history.get(names[0]!);
    const age = personal ? Math.max(0, (now - personal.latest) / 86400000) : Infinity;
    const boost = personal ? Math.min(8, Math.log2(personal.count + 1) * 2) + 7 * Math.exp(-age / 14) : 0;
    return { food, score: match > 0 ? match + boost : 0 };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score || a.food.name.length - b.food.name.length || a.food.name.localeCompare(b.food.name)).slice(0, Math.max(0, Math.min(50, Math.trunc(limit)))).map(item => indianFoodToFood(item.food));
}
