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
    let rowMin = Infinity;
    for (const value of next) if (value < rowMin) rowMin = value;
    if (rowMin > 2) return 3;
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
/**
 * One search, one context: query terms, their synonym variants and the
 * exact term score of every distinct word already seen. Candidate foods
 * share most of their words (curry, masala, paneer), so scoring a word
 * once per search instead of once per food name is the same maximum with
 * far less repeated fuzzy matching.
 */
interface FoodQueryContext {
  terms: string[];
  variants: Map<string, { variant: string; synonym: boolean; stemmedVariant: string }[]>;
  wordScores: Map<string, Map<string, number>>;
}
function foodQueryContext(effective: string): FoodQueryContext {
  const terms = effective.split(' ').filter(term => !/^\d+(?:\.\d+)?$/.test(term));
  const variants = new Map<string, { variant: string; synonym: boolean; stemmedVariant: string }[]>();
  for (const term of terms) {
    if (!variants.has(term)) {
      variants.set(term, [term, ...(SYNONYMS[term] ?? [])].map(variant => ({
        variant, synonym: variant !== term, stemmedVariant: stemCached(variant),
      })));
    }
  }
  return { terms, variants, wordScores: new Map() };
}
function wordTermScore(term: string, word: string, context: FoodQueryContext): number {
  let scores = context.wordScores.get(term);
  if (!scores) { scores = new Map(); context.wordScores.set(term, scores); }
  let best = scores.get(word);
  if (best !== undefined) return best;
  best = 0;
  const stemmedWord = stemCached(word);
  for (const { variant, synonym, stemmedVariant } of context.variants.get(term) ?? []) {
    if (word === variant || stemmedWord === stemmedVariant) best = Math.max(best, synonym ? 14 : 20);
    // A two-letter word like "ki" must not prefix-match a typo like "kiwii".
    else if (word.startsWith(variant) || (word.length >= 3 && variant.startsWith(word)) || stemmedWord.startsWith(stemmedVariant)) best = Math.max(best, synonym ? 10 : 16);
    else if (variant.length >= 3) {
      const edits = distance(stemmedVariant, stemmedWord);
      if (edits <= (variant.length >= 6 ? 2 : 1)) best = Math.max(best, (synonym ? 8 : 12) - edits * 3);
    }
    if (best === 20) break;
  }
  scores.set(word, best);
  return best;
}
function termMatches(term: string, words: string[], context: FoodQueryContext): number {
  let best = 0;
  for (const word of words) {
    const score = wordTermScore(term, word, context);
    if (score > best) best = score;
    if (best === 20) break;
  }
  return best;
}
function relevance(name: string, query: string, context: FoodQueryContext): number {
  if (name === query) return 120;
  // Mango the fruit beats mangosteen for "mango": a whole first word scores
  // more than the query merely being a prefix of a longer word.
  if (name.startsWith(query)) return name.length === query.length || name[query.length] === ' ' ? 100 : 88;
  // Whole-word phrase (custard apple for apple) beats a substring (pineapple).
  if (` ${name} `.includes(` ${query} `)) return 92;
  if (name.includes(query)) return 85;
  const terms = context.terms, words = nameWords(name);
  if (!terms.length) return 0;
  let score = 70, matched = 0;
  for (const term of terms) {
    const best = termMatches(term, words, context);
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

const PREPARED_CACHE = new WeakMap<IndianFood, Set<string>>();
function preparedWords(food: IndianFood, names: string[]): Set<string> {
  let prepared = PREPARED_CACHE.get(food);
  if (!prepared) {
    prepared = new Set(names.slice(0, -1).join(' ').split(' ').filter(word => PREPARED_WORDS.has(word)));
    PREPARED_CACHE.set(food, prepared);
  }
  return prepared;
}
const PLAIN_FRUIT_CACHE = new WeakMap<IndianFood, boolean>();
function isPlainFruit(food: IndianFood, names: string[]): boolean {
  let plain = PLAIN_FRUIT_CACHE.get(food);
  if (plain === undefined) {
    plain = food.category.toLowerCase().startsWith('fruit')
      && !nameWords(names[0]!).some(word => PRODUCE_WORDS.has(word));
    PLAIN_FRUIT_CACHE.set(food, plain);
  }
  return plain;
}
const COMMON_FRUIT_INDEX = new Map(COMMON_FRUITS.map((name, index) => [name, index]));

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

/**
 * Distinct word postings over every searchable name (primary, local names
 * and the name plus category text).
 *
 * Scoring every food on every keystroke meant running the fuzzy term
 * matcher over thousands of names that share no word with the query. The
 * index instead walks the distinct vocabulary once per query and collects
 * a candidate superset: every food that could score above zero. Candidates
 * then go through the exact same relevance and ranking code as before, in
 * the original catalogue order, so results and tie breaks are unchanged.
 *
 * A food can only score when some name either contains the query text
 * (exact, prefix, phrase or substring relevance) or has a word that
 * termMatches a query term or one of its synonyms. Containing the query
 * means some word contains the first query term. A term match means some
 * word equals, prefixes, is prefixed by, stem matches or is within the
 * bounded edit distance of a variant. candidateMarks checks exactly those
 * shapes against each distinct word, so no scoring food is ever dropped.
 *
 * Keyed by the foods array itself, like the name and history caches: the
 * bundled catalogue is one stable array for the whole session. Small lists
 * skip the index and score directly.
 */
interface FoodWordPosting { word: string; stemmed: string; foods: number[] }
const FOOD_INDEX_CACHE = new WeakMap<readonly IndianFood[], FoodWordPosting[]>();
const FOOD_INDEX_MIN_FOODS = 64;

function foodWordPostings(foods: readonly IndianFood[]): FoodWordPosting[] {
  let postings = FOOD_INDEX_CACHE.get(foods);
  if (postings) return postings;
  const byWord = new Map<string, number[]>();
  foods.forEach((food, index) => {
    const distinct = new Set<string>();
    for (const name of foodNames(food)) {
      for (const word of name.split(' ')) if (word) distinct.add(word);
    }
    for (const word of distinct) {
      const list = byWord.get(word);
      if (list) list.push(index);
      else byWord.set(word, [index]);
    }
  });
  postings = [...byWord].map(([word, list]) => ({ word, stemmed: stemCached(word), foods: list }));
  FOOD_INDEX_CACHE.set(foods, postings);
  return postings;
}

/** Marks every food that could score above zero for this query. */
function candidateMarks(effective: string, foods: readonly IndianFood[]): Uint8Array {
  const marks = new Uint8Array(foods.length);
  const terms = [...new Set(effective.split(' '))];
  // Every variant termMatches would try, deduplicated across terms.
  const variants = new Map<string, { stemmed: string; maxEdits: number }>();
  for (const term of terms) {
    if (/^\d+(?:\.\d+)?$/.test(term)) continue;
    for (const variant of [term, ...(SYNONYMS[term] ?? [])]) {
      if (!variants.has(variant)) {
        variants.set(variant, { stemmed: stemCached(variant), maxEdits: variant.length >= 6 ? 2 : 1 });
      }
    }
  }
  for (const posting of foodWordPostings(foods)) {
    const { word, stemmed } = posting;
    let candidate = false;
    // Query text inside a name: some word contains a query term.
    for (const term of terms) {
      if (word.includes(term)) { candidate = true; break; }
    }
    if (!candidate) {
      for (const [variant, { stemmed: stemmedVariant, maxEdits }] of variants) {
        if (
          word.startsWith(variant)
          || (word.length >= 3 && variant.startsWith(word))
          || stemmed === stemmedVariant
          || stemmed.startsWith(stemmedVariant)
          || (variant.length >= 3
            && Math.abs(stemmedVariant.length - stemmed.length) <= maxEdits
            && distance(stemmedVariant, stemmed) <= maxEdits)
        ) { candidate = true; break; }
      }
    }
    if (candidate) for (const index of posting.foods) marks[index] = 1;
  }
  return marks;
}

/** Relevance leads; bounded personal boosts never introduce unrelated foods. */
export function searchIndianFoods(query: string, foods: readonly IndianFood[], logs: readonly FoodLog[], limit = 20, now = Date.now()): Food[] {
  const normalized = normalizeFoodName(query).slice(0, 120);
  const genericFruit = ['fruit','fruits','phal','fal'].includes(normalized);
  // "kiwi fruit" / "apple phal" means the plain fruit, not a dish with fruit in it.
  const effective = genericFruit ? normalized : normalized.replace(/ (?:fruit|fruits|phal)$/, '');
  const history = foodHistoryIndex(logs);
  // Empty query ranks the whole catalogue by personal history, so it has
  // no candidate subset. Any real query only scores the index candidates.
  const marks = effective && foods.length >= FOOD_INDEX_MIN_FOODS ? candidateMarks(effective, foods) : null;
  const context = foodQueryContext(effective);
  return foods.flatMap((food, index) => {
    if (marks && !marks[index]) return [];
    const names = foodNames(food);
    const primary = effective ? relevance(names[0]!, effective, context) : 0;
    let match = effective ? Math.max(
      primary ? primary + 6 : 0,
      ...names.slice(1, -1).map(name => relevance(name, effective, context)),
      // Category text may surface a dish but never outrank a real name match.
      Math.min(relevance(names[names.length - 1]!, effective, context), 74),
    ) : 1;
    if (effective && match > 0) {
      const plainFruit = isPlainFruit(food, names);
      if (genericFruit) {
        // Plain fruit first, common fruit before obscure; chaat and salads trail.
        const commonIndex = COMMON_FRUIT_INDEX.get(food.name) ?? -1;
        match = plainFruit ? (commonIndex >= 0 ? 120 - commonIndex * 0.1 : 110) : match - 30;
      } else {
        if (plainFruit && (names.includes(effective) || names.includes(normalized))) match += 10;
        // A single fruit word means the plain fruit before chaat/lassi/juice,
        // including prepared aliases such as apple gourd curry for tinda.
        if (!effective.includes(' ') && [...preparedWords(food, names)].some(word => word !== effective)) match -= 22;
      }
    }
    const personal = history.get(food.id) ?? history.get(names[0]!);
    const age = personal ? Math.max(0, (now - personal.latest) / 86400000) : Infinity;
    const boost = personal ? Math.min(8, Math.log2(personal.count + 1) * 2) + 7 * Math.exp(-age / 14) : 0;
    return [{ food, score: match > 0 ? match + boost : 0 }];
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score || a.food.name.length - b.food.name.length || a.food.name.localeCompare(b.food.name)).slice(0, Math.max(0, Math.min(50, Math.trunc(limit)))).map(item => indianFoodToFood(item.food));
}
