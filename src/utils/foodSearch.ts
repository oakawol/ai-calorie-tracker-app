import type { Food, FoodHistoryEntry, IndianFood } from '../../shared/types';

export function normalizeFoodName(value: string): string {
  // Fold accents on Latin text only. Hindi and other Indic vowel marks
  // carry meaning and must survive normalization.
  return value.normalize('NFKD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC')
    .toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
}

/**
 * Bounded edit distance keeps a few hundred local names inexpensive to
 * search. Two scratch rows are reused so the fuzzy checks allocate
 * nothing per word. Distance never calls itself, so sharing is safe.
 */
let distanceRow = new Int16Array(64);
let distanceNext = new Int16Array(64);
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2 || a.length > 120 || b.length > 122) return 3;
  if (b.length + 1 > distanceRow.length) {
    distanceRow = new Int16Array(b.length + 1);
    distanceNext = new Int16Array(b.length + 1);
  }
  let row = distanceRow;
  let next = distanceNext;
  for (let j = 0; j <= b.length; j++) row[j] = j;
  for (let i = 1; i <= a.length; i++) {
    next[0] = i;
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (next[j]! < rowMin) rowMin = next[j]!;
    }
    if (rowMin > 2) return 3;
    const swap = row;
    row = next;
    next = swap;
  }
  return row[b.length]!;
}

const SYNONYMS = new Map<string, string[]>(Object.entries({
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
}));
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
 * One search, one context: query terms and their synonym variants.
 * Candidate foods share most of their words so
 * scoring a word once instead of once per food name is the same maximum
 * with far less repeated fuzzy matching. A word score depends only on
 * the term and the word so scores for longer terms also survive across
 * searches: while typing the finished terms keep their scores and a
 * repeated query scores nothing twice. Short terms score cheaply and
 * change on every keystroke so they stay in the per search cache and
 * never fill the shared one. The shared cache is bounded and clears
 * whole when full which only costs recomputation.
 */
interface FoodQueryContext {
  terms: string[];
  variants: Map<string, { variant: string; synonym: boolean; stemmedVariant: string }[]>;
  localScores: Map<string, Map<string, number>>;
  spaceQuery: string;
  spaceQuerySpace: string;
}
function foodQueryContext(effective: string): FoodQueryContext {
  const terms = effective.split(' ').filter(term => !/^\d+(?:\.\d+)?$/.test(term));
  const variants = new Map<string, { variant: string; synonym: boolean; stemmedVariant: string }[]>();
  for (const term of terms) {
    if (!variants.has(term)) {
      variants.set(term, [term, ...(SYNONYMS.get(term) ?? [])].map(variant => ({
        variant, synonym: variant !== term, stemmedVariant: stemCached(variant),
      })));
    }
  }
  return { terms, variants, localScores: new Map(), spaceQuery: ` ${effective}`, spaceQuerySpace: ` ${effective} ` };
}
const WORD_SCORE_CACHE = new Map<string, Map<string, number>>();
const WORD_SCORE_CACHE_MAX = 20000;
let wordScoreCacheSize = 0;
function wordTermScore(term: string, word: string, context: FoodQueryContext): number {
  const shared = term.length >= 4;
  const cache = shared ? WORD_SCORE_CACHE : context.localScores;
  let scores = cache.get(term);
  if (!scores) { scores = new Map(); cache.set(term, scores); }
  let best = scores.get(word);
  if (best !== undefined) return best;
  best = 0;
  const stemmedWord = stemCached(word);
  for (const { variant, synonym, stemmedVariant } of context.variants.get(term) ?? []) {
    if (variant.length === 1) {
      // One letter can only match exactly or as the first letter of a word
      if (word === variant) best = Math.max(best, synonym ? 14 : 20);
      else if (word.startsWith(variant)) best = Math.max(best, synonym ? 10 : 16);
    }
    else if (word === variant || stemmedWord === stemmedVariant) best = Math.max(best, synonym ? 14 : 20);
    // A short word like "ki" must not match a typo like "kiwii" by prefix.
    else if (word.startsWith(variant) || (word.length >= 3 && variant.startsWith(word)) || stemmedWord.startsWith(stemmedVariant)) best = Math.max(best, synonym ? 10 : 16);
    else if (variant.length >= 3) {
      const edits = distance(stemmedVariant, stemmedWord);
      if (edits <= (variant.length >= 6 ? 2 : 1)) best = Math.max(best, (synonym ? 8 : 12) - edits * 3);
    }
    if (best === 20) break;
  }
  if (shared && wordScoreCacheSize >= WORD_SCORE_CACHE_MAX) {
    WORD_SCORE_CACHE.clear();
    wordScoreCacheSize = 0;
    scores = new Map();
    WORD_SCORE_CACHE.set(term, scores);
  }
  scores.set(word, best);
  if (shared) wordScoreCacheSize++;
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
  // A whole word phrase beats a substring inside a longer word.
  // A phrase at the start already returned above so only a middle or
  // ending phrase can still match here.
  if (name.includes(context.spaceQuerySpace) || name.endsWith(context.spaceQuery)) return 92;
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
  const knownWeight = Number.isFinite(food.serving_grams) && food.serving_grams > 0;
  const per100 = knownWeight ? 100 / food.serving_grams : 0;
  // Unknown stays unknown: a nutrient the catalogue does not report is
  // named as missing instead of silently reading as zero downstream.
  const missingNutrients = [
    ...(food.micronutrients?.sugar_g === undefined ? ['sugar'] : []),
    ...(food.micronutrients?.sodium_mg === undefined ? ['sodium'] : []),
    ...(food.micronutrients?.saturated_fat_g === undefined ? ['saturated fat'] : []),
  ];
  return { id: food.id, foodId: food.id, name: food.name, source: 'search', category: food.category,
    serving: !knownWeight || /\d\s*g\b/i.test(food.serving_label) ? food.serving_label : `${food.serving_label} (~${food.serving_grams} g)`,
    ...(knownWeight ? { servingGrams: food.serving_grams } : {}),
    macros: { calories: food.calories, protein: food.protein_g, carbs: food.carbs_g, fat: food.fat_g },
    fiber: food.fiber_g,
    ...(food.micronutrients ? { micronutrients: { ...food.micronutrients } } : {}),
    ...(food.micronutrients?.sugar_g !== undefined ? { sugar: food.micronutrients.sugar_g } : {}),
    ...(food.micronutrients?.sodium_mg !== undefined ? { sodiumMg: food.micronutrients.sodium_mg } : {}),
    ...(food.micronutrients?.saturated_fat_g !== undefined ? { saturatedFat: food.micronutrients.saturated_fat_g } : {}),
    ...(knownWeight ? { nutritionPer100g: {
      calories: food.calories * per100,
      protein: food.protein_g * per100,
      carbs: food.carbs_g * per100,
      fat: food.fat_g * per100,
      fiber: food.fiber_g * per100,
      ...(food.micronutrients?.sugar_g !== undefined ? { sugar: food.micronutrients.sugar_g * per100 } : {}),
      ...(food.micronutrients?.sodium_mg !== undefined ? { sodiumMg: food.micronutrients.sodium_mg * per100 } : {}),
      ...(food.micronutrients?.saturated_fat_g !== undefined ? { saturatedFat: food.micronutrients.saturated_fat_g * per100 } : {}),
    } } : {}),
    ...(missingNutrients.length ? { missingNutrients } : {}),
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

/**
 * Personal boost index from the aggregated food history, not the raw
 * logs. History already carries each food's log count and last logged
 * time, including foods whose logs were later deleted, and it is far
 * smaller than the whole diary: rebuilding from every log on the first
 * search after each add scaled with diary size for no extra signal.
 * Entries index under both their catalogue id and their normalized
 * name, so a food logged from search and the same food logged by name
 * both boost the catalogue entry. Serving variants of one food sum,
 * matching the old per log count.
 */
const HISTORY_CACHE = new WeakMap<readonly FoodHistoryEntry[], Map<string, { count: number; latest: number }>>();
function foodHistoryIndex(foodHistory: readonly FoodHistoryEntry[]): Map<string, { count: number; latest: number }> {
  let history = HISTORY_CACHE.get(foodHistory);
  if (history) return history;
  history = new Map();
  for (const item of foodHistory) {
    const count = Number.isFinite(item.logCount) ? Math.max(0, Math.trunc(item.logCount)) : 0;
    if (!count) continue;
    const latest = Date.parse(item.lastLoggedAt) || 0;
    const keys = item.foodId ? [item.foodId, normalizeFoodName(item.name)] : [normalizeFoodName(item.name)];
    for (const key of keys) {
      if (!key) continue;
      const entry = history.get(key) ?? { count: 0, latest: 0 };
      entry.count += count;
      entry.latest = Math.max(entry.latest, latest);
      history.set(key, entry);
    }
  }
  HISTORY_CACHE.set(foodHistory, history);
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
 * With exactly two non numeric terms the candidate set is the intersection
 * of the two per term sets plus phrase substring candidates. One matched
 * term alone tops out at 70 plus 20 over 2 minus the 9 point unmatched
 * penalty, which is 71 and relevance needs above 72, so a food scoring
 * through term matching must match both terms. A food scoring through
 * exact, prefix, phrase or substring relevance contains the whole query
 * text in some name, which the phrase candidates add back after checking
 * the name really contains it. Three or more terms keep the union set.
 * Candidates still score in catalogue order, so relevance order is kept.
 *
 * Keyed by the foods array itself, like the name and history caches: the
 * bundled catalogue is one stable array for the whole session. Small lists
 * skip the index and score directly.
 */
interface FoodWordPosting { word: string; stemmed: string; foods: number[] }
const FOOD_INDEX_CACHE = new WeakMap<readonly IndianFood[], FoodWordPosting[]>();
const FOOD_INDEX_MIN_FOODS = 64;

interface FoodIndexBuild {
  next: number;
  byWord: Map<string, number[]>;
  warming?: Promise<void>;
}
const FOOD_INDEX_BUILD = new WeakMap<readonly IndianFood[], FoodIndexBuild>();
function getFoodIndexBuild(foods: readonly IndianFood[]): FoodIndexBuild {
  let build = FOOD_INDEX_BUILD.get(foods);
  if (!build) {
    build = { next: 0, byWord: new Map() };
    FOOD_INDEX_BUILD.set(foods, build);
  }
  return build;
}
function advanceFoodIndex(foods: readonly IndianFood[], build: FoodIndexBuild, count: number): void {
  const limit = Math.min(foods.length, build.next + count);
  for (; build.next < limit; build.next += 1) {
    const index = build.next;
    const food = foods[index]!;
    const distinct = new Set<string>();
    for (const name of foodNames(food)) {
      for (const word of name.split(' ')) if (word) distinct.add(word);
    }
    for (const word of distinct) {
      const list = build.byWord.get(word);
      if (list) list.push(index);
      else build.byWord.set(word, [index]);
    }
  }
}
function finishFoodIndex(foods: readonly IndianFood[], build: FoodIndexBuild): FoodWordPosting[] {
  const postings = [...build.byWord].map(([word, list]) => ({ word, stemmed: stemCached(word), foods: list }));
  FOOD_INDEX_CACHE.set(foods, postings);
  FOOD_INDEX_BUILD.delete(foods);
  return postings;
}
function foodWordPostings(foods: readonly IndianFood[]): FoodWordPosting[] {
  const cached = FOOD_INDEX_CACHE.get(foods);
  if (cached) return cached;
  const build = getFoodIndexBuild(foods);
  // If typing starts during warm up, finish the remaining portion only.
  advanceFoodIndex(foods, build, foods.length);
  return finishFoodIndex(foods, build);
}

/** Prepare the stable bundled index in small slices, leaving frames for
 * touch/scroll. A real search can safely finish an incomplete index. */
export function warmFoodSearchIndex(
  foods: readonly IndianFood[],
  schedule: (step: () => void) => void = step => { setTimeout(step, 16); },
): Promise<void> {
  if (foods.length < FOOD_INDEX_MIN_FOODS || FOOD_INDEX_CACHE.has(foods)) return Promise.resolve();
  const build = getFoodIndexBuild(foods);
  if (build.warming) return build.warming;
  build.warming = new Promise<void>((resolve, reject) => {
    const step = () => {
      try {
        if (FOOD_INDEX_CACHE.has(foods)) { resolve(); return; }
        advanceFoodIndex(foods, build, 96);
        if (build.next >= foods.length) { finishFoodIndex(foods, build); resolve(); }
        else schedule(step);
      } catch (error) {
        FOOD_INDEX_BUILD.delete(foods);
        reject(error);
      }
    };
    schedule(step);
  });
  return build.warming;
}

/**
 * Marks every food that could score above zero for this query.
 *
 * Marks depend only on the query text and the foods array so repeat
 * queries and backspacing through typed prefixes reuse them. The cache
 * holds a bounded number of queries per foods array and clears whole
 * when full. Callers only read the marks and never write them.
 */
const CANDIDATE_MARKS_CACHE = new WeakMap<readonly IndianFood[], Map<string, Uint8Array>>();
const CANDIDATE_MARKS_CACHE_MAX = 64;

interface VariantShape { variant: string; stemmed: string; maxEdits: number }
function variantShapes(term: string): VariantShape[] {
  return [term, ...(SYNONYMS.get(term) ?? [])].map(variant => ({
    variant,
    stemmed: stemCached(variant),
    maxEdits: variant.length >= 6 ? 2 : 1,
  }));
}
function wordMatchesVariantShapes(word: string, stemmed: string, shapes: readonly VariantShape[]): boolean {
  for (const { variant, stemmed: stemmedVariant, maxEdits } of shapes) {
    if (variant.length === 1) {
      // One letter can only match as the first letter of a word
      if (word.startsWith(variant)) return true;
      continue;
    }
    if (
      word.startsWith(variant)
      || (word.length >= 3 && variant.startsWith(word))
      || stemmed === stemmedVariant
      || stemmed.startsWith(stemmedVariant)
      || (variant.length >= 3
        && Math.abs(stemmedVariant.length - stemmed.length) <= maxEdits
        && distance(stemmedVariant, stemmed) <= maxEdits)
    ) return true;
  }
  return false;
}

function candidateMarks(effective: string, foods: readonly IndianFood[]): Uint8Array {
  let byQuery = CANDIDATE_MARKS_CACHE.get(foods);
  if (!byQuery) { byQuery = new Map(); CANDIDATE_MARKS_CACHE.set(foods, byQuery); }
  const cached = byQuery.get(effective);
  if (cached) return cached;
  const marks = new Uint8Array(foods.length);
  const tokens = effective.split(' ');
  const nonNumericTerms = tokens.filter(term => !/^\d+(?:\.\d+)?$/.test(term));
  if (nonNumericTerms.length === 2) {
    const shapes = nonNumericTerms.map(variantShapes);
    const termMarks = [new Uint8Array(foods.length), new Uint8Array(foods.length)];
    const phraseStartMarks = new Uint8Array(foods.length);
    const phraseEndMarks = new Uint8Array(foods.length);
    const firstToken = tokens[0]!;
    const lastToken = tokens[tokens.length - 1]!;
    for (const posting of foodWordPostings(foods)) {
      const { word, stemmed } = posting;
      const matched = [
        wordMatchesVariantShapes(word, stemmed, shapes[0]!),
        wordMatchesVariantShapes(word, stemmed, shapes[1]!),
      ];
      // A name holding the whole query has a word ending with the first
      // token and a word starting with the last token. Both together keep
      // the phrase check below to a small set of foods.
      const phraseStart = word.endsWith(firstToken);
      const phraseEnd = word.startsWith(lastToken);
      if (!matched[0] && !matched[1] && !phraseStart && !phraseEnd) continue;
      for (const index of posting.foods) {
        if (matched[0]) termMarks[0]![index] = 1;
        if (matched[1]) termMarks[1]![index] = 1;
        if (phraseStart) phraseStartMarks[index] = 1;
        if (phraseEnd) phraseEndMarks[index] = 1;
      }
    }
    for (let index = 0; index < foods.length; index++) {
      if (termMarks[0]![index] && termMarks[1]![index]) {
        marks[index] = 1;
      } else if (phraseStartMarks[index] && phraseEndMarks[index]
        && foodNames(foods[index]!).some(name => name.includes(effective))) {
        marks[index] = 1;
      }
    }
  } else {
    const terms = [...new Set(tokens)];
    // Every variant termMatches would try, deduplicated across terms.
    const variants = new Map<string, VariantShape>();
    for (const term of terms) {
      if (/^\d+(?:\.\d+)?$/.test(term)) continue;
      for (const shape of variantShapes(term)) {
        if (!variants.has(shape.variant)) variants.set(shape.variant, shape);
      }
    }
    const variantList = [...variants.values()];
    const firstTerm = terms[0]!;
    const phrase = effective.includes(' ');
    for (const posting of foodWordPostings(foods)) {
      const { word, stemmed } = posting;
      // Query text inside a name means the first term sits inside one word.
      // In a phrase the space after it ends that word, so the word must end
      // with the first term. Later terms add nothing here because a name
      // holding the whole query already passes this check and a name that
      // only matches a later term is caught by the variant checks below.
      const candidate = (phrase ? word.endsWith(firstTerm) : word.includes(firstTerm))
        || wordMatchesVariantShapes(word, stemmed, variantList);
      if (candidate) for (const index of posting.foods) marks[index] = 1;
    }
  }
  if (byQuery.size >= CANDIDATE_MARKS_CACHE_MAX) byQuery.clear();
  byQuery.set(effective, marks);
  return marks;
}

/** Relevance leads; bounded personal boosts never introduce unrelated foods. */
export function searchIndianFoods(query: string, foods: readonly IndianFood[], foodHistory: readonly FoodHistoryEntry[], limit = 20, now = Date.now()): Food[] {
  const cap = Math.min(50, Math.trunc(limit));
  if (!(cap > 0)) return [];
  const normalized = normalizeFoodName(query).slice(0, 120);
  const genericFruit = ['fruit','fruits','phal','fal'].includes(normalized);
  // "kiwi fruit" / "apple phal" means the plain fruit, not a dish with fruit in it.
  const effective = genericFruit ? normalized : normalized.replace(/ (?:fruit|fruits|phal)$/, '');
  // One character matches a large slice of the catalogue and ranks it
  // almost arbitrarily, at the highest scoring cost of any keystroke.
  // Skip catalogue scoring until a second character narrows it; recent
  // and saved matches in the panel still show for one character.
  if (effective.length === 1) return [];
  const history = foodHistoryIndex(foodHistory);
  // Empty query ranks the whole catalogue by personal history, so it has
  // no candidate subset. Any real query only scores the index candidates.
  const marks = effective && foods.length >= FOOD_INDEX_MIN_FOODS ? candidateMarks(effective, foods) : null;
  const context = foodQueryContext(effective);
  const singleTerm = !effective.includes(' ');
  // The panel displays at most 50 foods. Keep the worst retained match
  // at the root instead of retaining/sorting every match. The source index
  // preserves the previous stable-sort order for otherwise identical rows.
  type Ranked = { food: IndianFood; score: number; index: number };
  const scored: Ranked[] = [];
  const rank = (food: IndianFood, score: number, index: number, other: Ranked) =>
    other.score - score || food.name.length - other.food.name.length
    || food.name.localeCompare(other.food.name) || index - other.index;
  const compare = (a: Ranked, b: Ranked) => rank(a.food, a.score, a.index, b);

  for (let index = 0; index < foods.length; index++) {
    if (marks && !marks[index]) continue;
    const food = foods[index]!;
    const names = foodNames(food);
    let match = 1;
    if (effective) {
      const primary = relevance(names[0]!, effective, context);
      match = primary ? primary + 6 : 0;
      // No alias can beat an exact match (120), and category text is
      // capped at 74. Skip only scores that cannot change this maximum.
      for (let nameIndex = 1; match < 120 && nameIndex < names.length - 1; nameIndex++) {
        match = Math.max(match, relevance(names[nameIndex]!, effective, context));
      }
      // Category text may surface a dish but never outrank a real name match.
      if (match < 74) match = Math.max(match, Math.min(relevance(names[names.length - 1]!, effective, context), 74));
    }
    if (effective && match > 0) {
      const plainFruit = isPlainFruit(food, names);
      if (genericFruit) {
        // Plain fruit first and common fruit before obscure fruit.
        const commonIndex = COMMON_FRUIT_INDEX.get(food.name) ?? -1;
        match = plainFruit ? (commonIndex >= 0 ? 120 - commonIndex * 0.1 : 110) : match - 30;
      } else {
        if (plainFruit && (names.includes(effective) || names.includes(normalized))) match += 10;
        // A single fruit word means the plain fruit before chaat/lassi/juice,
        // including prepared aliases such as apple gourd curry for tinda.
        if (singleTerm) {
          for (const word of preparedWords(food, names)) {
            if (word !== effective) { match -= 22; break; }
          }
        }
      }
    }
    if (match <= 0) continue;
    const personal = history.get(food.id) ?? history.get(names[0]!);
    const age = personal ? Math.max(0, (now - personal.latest) / 86400000) : Infinity;
    const boost = personal ? Math.min(8, Math.log2(personal.count + 1) * 2) + 7 * Math.exp(-age / 14) : 0;
    const score = match + boost;
    if (scored.length < cap) {
      let at = scored.length;
      while (at > 0) {
        const parent = (at - 1) >> 1;
        if (rank(food, score, index, scored[parent]!) <= 0) break;
        scored[at] = scored[parent]!;
        at = parent;
      }
      scored[at] = { food, score, index };
    } else if (rank(food, score, index, scored[0]!) < 0) {
      let at = 0;
      for (;;) {
        let worst = at * 2 + 1;
        if (worst >= cap) break;
        if (worst + 1 < cap && compare(scored[worst + 1]!, scored[worst]!) > 0) worst++;
        if (rank(food, score, index, scored[worst]!) >= 0) break;
        scored[at] = scored[worst]!;
        at = worst;
      }
      scored[at] = { food, score, index };
    }
  }
  return scored.sort(compare).map(item => indianFoodToFood(item.food));
}
