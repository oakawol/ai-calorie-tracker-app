import type { ScanSourceBadge, ScannerEstimate } from './types';
import { parseScannerNumber, type ScannerNumberUnit } from './ingredientEstimate';
import { isServingCountUnit, perPieceGrams, servingTextGrams } from './quantityUnits';

export interface PacketSearchCandidate {
  exact_match: true;
  brand: string;
  product_name: string;
  variant?: string;
  price_inr?: number;
  claims: string[];
  pack_weight_g?: number;
  multi_size?: boolean;
  candidate_weights_g?: number[];
  ingredients?: string;
  serving_size_g?: number;
  nutrition_per_100g: Record<string, number>;
  nutrition_per_pack?: Record<string, number>;
  source_name: string;
  source_url: string;
  source_kind: 'google_search' | 'web_search' | 'open_food_facts';
  confidence: 'high' | 'medium';
}

const NUTRIENTS: Array<[string, string, number, (value: number) => number]> = [
  ['calories_kcal', 'estimated_calories', 2000, Math.round],
  ['protein_g', 'protein_g', 100, round1],
  ['carbs_g', 'carbs_g', 100, round1],
  ['fat_g', 'fat_g', 100, round1],
  ['fiber_g', 'fiber_g', 100, round1],
  ['sugar_g', 'sugar_g', 100, round1],
  ['sodium_mg', 'sodium_mg', 40000, Math.round],
  ['saturated_fat_g', 'saturated_fat_g', 100, round1],
  ['trans_fat_g', 'trans_fat_g', 100, round1],
  ['added_sugar_g', 'added_sugar_g', 100, round1],
];

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function cleanText(value: unknown, max = 200) {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  return cleaned && cleaned.length <= max ? cleaned : undefined;
}

// A long candidate name truncates at a whole word when one
// fits. Code points keep emoji whole and no lone surrogate
// can survive. A single huge word cuts by code point only.
function cleanCandidateName(value: unknown, max = 200) {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (!cleaned) return undefined;
  if (cleaned.length <= max) return cleaned;
  let cut = '';
  for (const point of cleaned) {
    if (cut.length + point.length > max) break;
    cut += point;
  }
  const boundary = cut.lastIndexOf(' ');
  const kept = boundary >= Math.floor(max * 0.4) ? cut.slice(0, boundary) : cut;
  return kept.replace(/[\u200d\ufe0f\s]+$/u, '').trim() || undefined;
}

function cleanNumber(value: unknown, max: number, unit: ScannerNumberUnit = 'plain') {
  const number = parseScannerNumber(value, unit);
  return Number.isFinite(number) && number >= 0 && number <= max ? number : undefined;
}
function nutrientUnit(key: string): ScannerNumberUnit {
  return key === 'calories_kcal' ? 'kcal' : key === 'sodium_mg' ? 'mg' : 'gram';
}

export function normalizePacketText(value: unknown) {
  const joined = String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    // A stylised brand letter, NO!CE, reads as i only between
    // letters. A trailing mark is plain punctuation.
    .replace(/(?<=[a-z])[!|](?=[a-z])/g, 'i')
    // A possessive ending is not part of the identity. The
    // printed logo Haldiram's and a listing Haldiram are one
    // brand, and Lay's beside Lay is one brand too. Drop the
    // possessive s first, then join any other apostrophe inside
    // a word. Other punctuation only separates words. A logo
    // read with a spaced s, Haldiram s, lands the same way.
    .replace(/['’]s(?![a-z0-9])/g, '')
    .replace(/['’](?=[a-z0-9])/g, '')
    // A single letter ampersand brand is one joined token:
    // M&M's, M&Ms, M & M and MM are one identity in every
    // name match, same as the server.
    .replace(/(?<![a-z0-9])([a-z])\s*&\s*([a-z])s(?![a-z0-9])/g, '$1$2')
    .replace(/(?<![a-z0-9])([a-z])\s*&\s*([a-z])(?![a-z0-9])/g, '$1$2')
    // A logo ampersand reads as the word and. Ben and Jerry
    // and the ampersand spelling name one brand. A plus sign
    // after a word reads as plus. Protein plus stays distinct
    // from plain Protein in every identity match.
    .replace(/&/g, ' and ')
    .replace(/(?<=[a-z0-9])\+(?![a-z0-9])/g, ' plus')
    .replace(/(?<=[a-z])\+(?=[a-z])/g, ' plus ')
    // Hindi printed identity stays identity, same as server.
    .replace(/[^a-z0-9\u0900-\u0963\u0970-\u097f]+/g, ' ')
    // A numeric variant token is identity, joined or spaced:
    // 7up and 7 up are one variant, Masala 7 and Masala 8 are
    // not. Split letter and digit runs so both spellings land
    // on the same tokens instead of dropping the number.
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .trim();
  // The same possessive read without its apostrophe, Haldirams
  // or Lays, lands on the same canonical token as Haldiram or
  // Lay. Only the known short logo forms fold below four
  // letters, MMS for M&M's and 7ups for 7 Up. A general
  // three letter fold would collide a different short logo
  // with its neighbour, ABS with AB, so ABS stays ABS.
  return joined.split(' ')
    .filter(token => token && token !== 's')
    .map((token, index, tokens) => (token === 'ups' && tokens[index - 1] === '7'
      ? 'up'
      : foldTrailingS(token)))
    .join(' ');
}

// A trailing possessive s folds on a token of four or more
// letters, Lays to lay and Haldirams to haldiram, plus the
// two known short logo spellings MMS and 7ups. It never
// folds a general three letter token, so ABS never becomes
// AB and a short logo never collides by that s alone.
function foldTrailingS(token: string) {
  if (token === 'mms') return 'mm';
  if (token === '7ups') return '7up';
  // Plural endings fold to the singular identity.
  // Strawberries and strawberry name one flavour.
  // Tomatoes and tomato name one flavour.
  // Cookies and brownies keep their ie singular form.
  const iePlurals: Record<string, string> = {
    cookies: 'cookie', brownies: 'brownie', movies: 'movie',
    calories: 'calorie', smoothies: 'smoothie', veggies: 'veggie',
    aunties: 'auntie', foodies: 'foodie', rookies: 'rookie',
    genies: 'genie', pies: 'pie', ties: 'tie', lies: 'lie',
    chillies: 'chilli', chilies: 'chili', fries: 'fry',
  };
  if (iePlurals[token]) return iePlurals[token]!;
  if (token.length >= 6 && token.endsWith('ies')
    && token !== 'series' && token !== 'species') {
    return `${token.slice(0, -3)}y`;
  }
  if (token.length >= 5 && /(?:ches|shes|xes|sses|zes)$/.test(token)) {
    return token.slice(0, -2);
  }
  if (token.length >= 6 && token.endsWith('oes')) return token.slice(0, -2);
  return token !== 'plus' && token.length >= 4 && token.endsWith('s') && !token.endsWith('ss')
    ? token.slice(0, -1)
    : token;
}

function canonicalBrandText(value: unknown) {
  // The word and is logo filler in a brand. Single letter
  // runs join so A and W lands on the same form as the
  // ampersand logo. Ben and Jerry lands beside Ben Jerry.
  const words = normalizePacketText(value).split(' ')
    .filter(token => token && token !== 'and')
    .map(token => foldTrailingS(token));
  const joined: string[] = [];
  for (const word of words) {
    if (word.length === 1 && joined.at(-1)?.length === 1) joined[joined.length - 1] += word;
    else joined.push(word);
  }
  return joined.join(' ');
}

// Joined before any plural fold so ThumsUp and Thums Up
// both land on thumsup instead of thumup. Haldirams and
// the possessive spelling both fold to haldiram.
function brandJoinedText(value: unknown) {
  const joined = String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/(?<=[a-z])[!|](?=[a-z])/g, 'i')
    .replace(/['’]s(?![a-z0-9])/g, '')
    .replace(/(?<=[a-z0-9])\+(?![a-z0-9])/g, 'plus')
    .split(/[^a-z0-9\u0900-\u0963\u0970-\u097f]+/)
    .filter(word => word && word !== 'and')
    .join('');
  return foldTrailingS(joined);
}

// Brand identity is joined or spaced and never a subset.
// The joined form must match a whole run of words in the
// text so a brand never matches inside a longer word.
function brandTextIncludes(text: unknown, brand: unknown) {
  const needle = brandJoinedText(brand);
  if (!needle) return false;
  const words = String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/(?<=[a-z])[!|](?=[a-z])/g, 'i')
    .split(/[^a-z0-9\u0900-\u0963\u0970-\u097f]+/)
    .filter(word => word && word !== 'and');
  for (let start = 0; start < words.length; start += 1) {
    let joined = '';
    for (let end = start; end < words.length && joined.length <= needle.length + 1; end += 1) {
      joined += words[end];
      if (foldTrailingS(joined) === needle) return true;
      if (joined.length > needle.length + 1) break;
    }
  }
  return false;
}

// Whole phrase match on normalized text. A plain substring let a
// claim match inside a longer word, sugar free inside sugar
// freely, and let a variant match inside another word, classic
// inside classical. The phrase must sit on word boundaries.
export function packetTextIncludes(text: unknown, phrase: unknown) {
  const haystack = normalizePacketText(text);
  const needle = normalizePacketText(phrase);
  if (!haystack || !needle) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

function tokens(value: unknown, canonicalize: (value: unknown) => string = normalizePacketText) {
  // Single numeric and letter tokens are identity too: 7 Up
  // against 8 Up, or Vitamin D against Vitamin C, must not
  // collapse to the shared word alone. Only the articles a and
  // i stay filler, same as the server.
  return new Set(canonicalize(value).split(' ')
    .filter(token => token !== 'and'
      && (token.length > 1 || (token && token !== 'a' && token !== 'i'))));
}

function tokenOverlap(left: unknown, right: unknown, canonicalize: (value: unknown) => string = normalizePacketText) {
  const a = tokens(left, canonicalize);
  const b = tokens(right, canonicalize);
  if (!a.size || !b.size) return 0;
  let matches = 0;
  for (const token of a) if (b.has(token)) matches += 1;
  return matches / Math.min(a.size, b.size);
}

function sourceHost(value: unknown) {
  try {
    if (typeof value !== 'string') return null;
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    return url.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

const RETAIL_HOSTS = [
  'blinkit.com', 'zepto.com', 'zeptonow.com', 'swiggy.com', 'instamart.in',
  'bigbasket.com', 'amazon.in', 'flipkart.com', 'jiomart.com', 'dmart.in',
  'w2rmart.in', 'fatsecret.co.in', 'goodbite.ai', 'nutrifoodindex.com', 'fitia.app',
  'shelfpedia.com', 'openfoodfacts.org', 'in.openfoodfacts.org', 'world.openfoodfacts.org',
];

function registrableLabel(host: string) {
  const labels = host.split('.').filter(Boolean);
  if (labels.length < 2) return labels[0] || '';
  const suffix = labels.slice(-2).join('.');
  if (['co.in', 'com.in', 'org.in', 'net.in', 'ac.in', 'gov.in', 'co.uk', 'com.au'].includes(suffix)) {
    return labels.at(-3) || '';
  }
  return labels.at(-2) || '';
}

function reliableSource(candidate: PacketSearchCandidate, groundingSources: Array<{ uri?: string; url?: string; title?: string }> = []) {
  const host = sourceHost(candidate.source_url);
  if (!host) return false;
  const grounded = groundingSources.some(source => {
    const groundedHost = sourceHost(source?.uri || source?.url);
    const title = normalizePacketText(source?.title);
    return groundedHost === host || title === normalizePacketText(host);
  });
  if (groundingSources.length && !grounded) return false;
  if (RETAIL_HOSTS.some(retail => host === retail || host.endsWith(`.${retail}`))) return true;
  // Manufacturer route, same as the server: the registrable domain
  // label must be exactly the brand, at least 3 characters. A host
  // that merely contains the brand text, like fakeamul.com or
  // amul.example.com, is not the manufacturer.
  const brandToken = canonicalBrandText(candidate.brand).replace(/ /g, '');
  // Known logo domains stay trusted even when the joined
  // brand is short. The ampersand logo maker page is aw.com
  // and the Ben Jerry maker page is benjerry.com.
  const knownLogoDomains: Record<string, string> = { aw: 'aw.com', benjerry: 'benjerry.com' };
  if (knownLogoDomains[brandToken]) {
    const domain = knownLogoDomains[brandToken]!;
    return host === domain || host.endsWith(`.${domain}`);
  }
  if (brandToken.length < 3) return false;
  // The domain carries the possessive form, haldirams.com for the
  // logo Haldiram's. Fold the label through the same canonical
  // form as the brand so both spellings name one manufacturer.
  const hostToken = canonicalBrandText(registrableLabel(host).replace(/-/g, '')).replace(/ /g, '');
  return hostToken === brandToken;
}

export function cleanPacketSearchCandidate(value: unknown, groundingSources: Array<{ uri?: string; url?: string; title?: string }> = [], sourceKind: PacketSearchCandidate['source_kind'] = 'google_search'): PacketSearchCandidate | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, any>;
  if (input.exact_match !== true) return null;
  if (!['high', 'medium'].includes(input.confidence)) return null;
  // Exact match means exactly one candidate weight, same as
  // the server. Two weights, even a rounded 56 beside a
  // precise 56.2, or an empty list is ambiguous, never exact.
  const multiSize = input.multi_size === true;
  if (input.candidate_weights_g !== undefined
    && (!Array.isArray(input.candidate_weights_g)
      || (multiSize ? input.candidate_weights_g.length < 2 : input.candidate_weights_g.length !== 1))) return null;
  const candidateWeights = [...new Set((Array.isArray(input.candidate_weights_g)
    ? input.candidate_weights_g.map(weight => cleanNumber(weight, 5000, 'gram')).filter((weight): weight is number => weight !== undefined && weight > 0)
    : []).map(weight => Math.round(weight * 10) / 10))].sort((a, b) => a - b);
  if (input.candidate_weights_g !== undefined
    && (multiSize ? candidateWeights.length < 2 : candidateWeights.length !== 1)) return null;
  if (multiSize && input.price_inr !== undefined && input.price_inr !== null) return null;
  const brand = cleanText(input.brand, 120);
  const productName = cleanCandidateName(input.product_name, 200) || cleanCandidateName(input.food_name, 200);
  const variant = cleanText(input.variant, 160);
  const packWeight = cleanNumber(input.pack_weight_g, 5000, 'gram');
  const rawServingSize = cleanNumber(input.serving_size_g, 5000, 'gram');
  // A serving larger than the pack is impossible so that
  // serving stays unknown. It never rejects an otherwise
  // exact candidate and the exact core still stands.
  const maxCandidateWeight = candidateWeights.length ? Math.max(...candidateWeights) : packWeight;
  const servingSize = rawServingSize !== undefined && maxCandidateWeight !== undefined
    && rawServingSize > maxCandidateWeight + 0.5 ? undefined : rawServingSize;
  // A zero price is a missing price, never a printed price.
  const rawPrice = cleanNumber(input.price_inr, 100000, 'rupee');
  const price = rawPrice !== undefined && rawPrice > 0 ? rawPrice : undefined;
  const sourceName = cleanText(input.source_name, 160);
  const sourceUrl = cleanText(input.source_url, 1000);
  if (!brand || !productName || (!multiSize && (!packWeight || packWeight <= 0)) || !sourceName || !sourceUrl) return null;
  const distinctCandidateWeights = multiSize ? [] : candidateWeights.filter(weight => Math.abs(weight - (packWeight ?? 0)) > 0.11);
  if (distinctCandidateWeights.length) return null;
  const nutrition: Record<string, number> = {};
  const per100 = input.nutrition_per_100g && typeof input.nutrition_per_100g === 'object' ? input.nutrition_per_100g : {};
  for (const [key, , max] of NUTRIENTS) {
    const number = cleanNumber(per100[key], max, nutrientUnit(key));
    if (number !== undefined) nutrition[key] = number;
  }
  const exactPack: Record<string, number> = {};
  const perPack = !multiSize && input.nutrition_per_pack && typeof input.nutrition_per_pack === 'object' ? input.nutrition_per_pack : {};
  // Per pack caps are separate from per 100 g caps. A one kilogram pack
  // can honestly hold more than one hundred grams of protein or two
  // thousand kilocalories. Each per pack value is capped by the pack
  // weight itself, then the converted per 100 g values are validated
  // below with the usual per 100 g physical limits.
  // Calories scale with pack weight with no flat ceiling: an
  // honest 5 kg pack can hold far past 20000 kcal. Sodium scales
  // at 400 mg per gram, the same 40000 mg per 100 g cap the
  // per 100 g block uses, so a converted sodium value can never
  // pass a cap the printed per 100 g value would have failed.
  const capWeight = packWeight || maxCandidateWeight || 100;
  const perPackCap = (key: string) => key === 'calories_kcal'
    ? capWeight * 9.5 + 10
    : key === 'sodium_mg'
      ? capWeight * 400
      : capWeight + Math.max(0.5, capWeight * 0.02);
  // Copy guard, same as the server: the same core numbers cannot
  // be both per 100 g and per pack when one of them cannot fit in
  // this pack. That copy proves the source mixed bases, so the
  // whole candidate is rejected instead of trusting either basis.
  const coreKeys = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'];
  const perPackCopiesPer100 = coreKeys.every(key => {
    const rawPack = cleanNumber(perPack[key], Number.POSITIVE_INFINITY, nutrientUnit(key));
    const rawPer100 = cleanNumber(per100[key], Number.POSITIVE_INFINITY, nutrientUnit(key));
    return rawPack !== undefined && rawPer100 !== undefined && Math.abs(rawPack - rawPer100) <= 0.001;
  }) && coreKeys.some(key => (cleanNumber(perPack[key], Number.POSITIVE_INFINITY, nutrientUnit(key)) ?? 0) > perPackCap(key));
  if (perPackCopiesPer100) return null;
  const optionalKeys = NUTRIENTS.map(([key]) => key).filter(key => !coreKeys.includes(key));
  for (const [key] of NUTRIENTS) {
    const number = cleanNumber(perPack[key], perPackCap(key), nutrientUnit(key));
    if (number === undefined) continue;
    // A lone exact zero with no printed basis beside it
    // is a placeholder and stays unknown. A zero beside
    // a printed value is judged by rounding below.
    const printed = cleanNumber(per100[key], Number.POSITIVE_INFINITY, nutrientUnit(key));
    if (number === 0 && printed !== 0
      && (coreKeys.includes(key) || printed === undefined)) continue;
    exactPack[key] = number;
  }
  // Per-serve numbers copied into nutrition_per_pack must never become a
  // whole pack. Trust per-pack values only when the serving is the pack, or
  // when printed per-100g values prove the same basis.
  let hasExactPackCore = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].every(key => exactPack[key] !== undefined);
  const hasPer100Core = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].every(key => nutrition[key] !== undefined);
  const servingIsPack = !multiSize && servingSize !== undefined && packWeight !== undefined && Math.abs(servingSize - packWeight) <= Math.max(0.5, packWeight * 0.02);
  if (hasExactPackCore && !servingIsPack && !hasPer100Core) {
    hasExactPackCore = false;
    for (const key of Object.keys(exactPack)) delete exactPack[key];
  }
  // Exact optional values keep their printed basis even
  // when the core came from the other basis. Core exact
  // values without a proven whole pack basis never ride.
  if (!hasExactPackCore && hasPer100Core) {
    for (const key of coreKeys) delete exactPack[key];
  }
  for (const [key] of NUTRIENTS) {
    if (exactPack[key] !== undefined && (hasExactPackCore || !coreKeys.includes(key))) {
      nutrition[key] = exactPack[key]! * 100 / capWeight;
    }
  }
  if (hasExactPackCore) {
    for (const key of ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g']) {
      const printedPer100 = cleanNumber(per100[key], key === 'calories_kcal' ? 2000 : 100, nutrientUnit(key));
      if (printedPer100 === undefined) continue;
      const convertedPer100 = exactPack[key]! * 100 / capWeight;
      const tolerance = key === 'calories_kcal' ? Math.max(25, convertedPer100 * 0.15) : Math.max(2, convertedPer100 * 0.2);
      if (Math.abs(printedPer100 - convertedPer100) > tolerance) return null;
    }
  }
  // An exact optional value contradicting the printed
  // basis past rounding proves a mixed basis for that
  // nutrient alone. It drops to unknown and the exact
  // core stands. An exact zero past rounding never
  // erases the printed value and only the zero drops.
  for (const key of optionalKeys) {
    if (exactPack[key] === undefined) continue;
    const printedPer100 = cleanNumber(per100[key], key === 'sodium_mg' ? 40000 : 100, nutrientUnit(key));
    if (printedPer100 === undefined) continue;
    const convertedPer100 = exactPack[key]! * 100 / capWeight;
    const tolerance = key === 'sodium_mg'
      ? Math.max(30, Math.max(convertedPer100, printedPer100) * 0.2)
      : Math.max(0.6, Math.max(convertedPer100, printedPer100) * 0.2);
    if (Math.abs(printedPer100 - convertedPer100) <= tolerance) continue;
    delete exactPack[key];
    if (convertedPer100 === 0) nutrition[key] = printedPer100;
    else delete nutrition[key];
  }
  if (!['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].every(key => nutrition[key] !== undefined)) return null;
  // An all zero core is a placeholder block, not exact nutrition.
  if (nutrition.calories_kcal === 0 && nutrition.protein_g === 0
    && nutrition.carbs_g === 0 && nutrition.fat_g === 0) return null;
  if ((nutrition.calories_kcal ?? 0) > 950) return null;
  if ((nutrition.protein_g ?? 0) + (nutrition.carbs_g ?? 0) + (nutrition.fat_g ?? 0) > 102) return null;
  // Converted per 100 g values must fit one hundred grams on their own
  // basis, with the same small rounding room as the physical check.
  // An impossible core value rejects the candidate. An impossible
  // optional value is dropped as unknown and never rejects an
  // otherwise exact core candidate, same as the server.
  for (const key of ['protein_g', 'carbs_g', 'fat_g']) {
    if ((nutrition[key] ?? 0) > 102) return null;
  }
  for (const key of ['fiber_g', 'sugar_g', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g']) {
    if (nutrition[key] !== undefined && nutrition[key]! > 102) {
      delete nutrition[key];
      delete exactPack[key];
    }
  }
  if (nutrition.sodium_mg !== undefined && nutrition.sodium_mg > 40000) {
    delete nutrition.sodium_mg;
    delete exactPack.sodium_mg;
  }
  for (const [key, limit] of [['fiber_g', nutrition.carbs_g], ['sugar_g', nutrition.carbs_g], ['saturated_fat_g', nutrition.fat_g], ['trans_fat_g', nutrition.fat_g], ['added_sugar_g', nutrition.sugar_g ?? nutrition.carbs_g]] as [string, number | undefined][]) {
    if (nutrition[key] !== undefined && nutrition[key]! > (limit ?? 0) + 0.2) {
      delete nutrition[key];
      delete exactPack[key];
    }
  }
  // Individual impossibility drops first, so a sound fiber value
  // survives an impossible sugar value.
  // Fiber plus sugar past total carbs cannot both be true. Both
  // stay unknown and the exact core candidate still stands.
  if (nutrition.fiber_g !== undefined && nutrition.sugar_g !== undefined
    && nutrition.fiber_g + nutrition.sugar_g > (nutrition.carbs_g ?? 0) + 0.2) {
    delete nutrition.fiber_g;
    delete exactPack.fiber_g;
    delete nutrition.sugar_g;
    delete exactPack.sugar_g;
  }
  const atwater = (nutrition.protein_g ?? 0) * 4 + (nutrition.carbs_g ?? 0) * 4 + (nutrition.fat_g ?? 0) * 9;
  if (atwater > 50 && Math.abs(atwater - (nutrition.calories_kcal ?? 0)) / Math.max(atwater, nutrition.calories_kcal ?? 0) > 0.35) return null;
  const candidate: PacketSearchCandidate = {
    exact_match: true,
    brand,
    product_name: productName,
    ...(variant ? { variant } : {}),
    ...(price !== undefined ? { price_inr: price } : {}),
    claims: Array.isArray(input.claims) ? input.claims.map(claim => cleanText(claim, 120)).filter((claim): claim is string => Boolean(claim)).slice(0, 8) : [],
    ...(multiSize ? { multi_size: true, candidate_weights_g: candidateWeights } : { pack_weight_g: round1(packWeight!) }),
    ...(typeof input.ingredients === 'string' && input.ingredients.trim() ? { ingredients: input.ingredients.replace(/\s+/g, ' ').trim().slice(0, 600) } : {}),
    ...(servingSize ? { serving_size_g: round1(servingSize) } : {}),
    nutrition_per_100g: nutrition,
    ...(Object.keys(exactPack).length ? { nutrition_per_pack: exactPack } : {}),
    source_name: sourceName,
    source_url: sourceUrl,
    source_kind: sourceHost(sourceUrl)?.includes('openfoodfacts.org') ? 'open_food_facts' : sourceKind,
    confidence: input.confidence,
  };
  if (!reliableSource(candidate, groundingSources)) return null;
  const groundedSource = groundingSources.find(source => {
    const host = sourceHost(candidate.source_url);
    const groundedHost = sourceHost(source?.uri || source?.url);
    const title = normalizePacketText(source?.title);
    return groundedHost === host || title === normalizePacketText(host);
  });
  const groundedUrl = groundedSource?.uri || groundedSource?.url;
  if (groundedUrl) candidate.source_url = groundedUrl;
  return candidate;
}

// One canonical claim form. Punctuation never changes a claim:
// No palm-oil, No Palm Oil and No palm oil! are one claim. A
// filler made with in front of the printed claim is not part of
// it, so Made with No Palm Oil and the Open Food Facts label
// No palm oil are one claim. Flavour spelling folds too.
// Equivalent wordings of one claim land on one form: palm oil
// free, free from palm oil, without palm oil and zero palm oil
// are all no palm oil. Sugar free is no sugar, never no added
// sugar, and no added sugar stays its own claim: added sugar
// free, without added sugar, zero added sugar and no sugar
// added are that claim, not the stronger no sugar.
// Subjects are in normalized form, so trans fat is tran
// fat after the plural fold in normalizePacketText.
const CLAIM_FREE_SUBJECTS = [
  'added sugar', 'refined sugar', 'added salt', 'sugar alcohol',
  'palm oil', 'refined oil', 'tran fat', 'saturated fat', 'added fat',
  'artificial flavoring', 'artificial coloring',
  'artificial flavor', 'artificial color', 'artificial preservative',
  'flavoring', 'coloring', 'flavor', 'color',
  'sugar', 'maida', 'onion', 'garlic', 'gluten', 'preservative', 'cholesterol', 'lactose',
  'dairy', 'caffeine', 'alcohol', 'salt', 'sodium', 'msg', 'nut', 'soy', 'egg', 'fat',
];
export function canonicalPacketClaim(claim: unknown) {
  let text = normalizePacketText(claim)
    .replace(/^made with /, '')
    .replace(/\bflavours?\b/g, 'flavor')
    .replace(/\bcolours?\b/g, 'color')
    .replace(/\bfibres?\b/g, 'fiber')
    .replace(/\bwholegrain\b/g, 'whole grain')
    .replace(/\bwholewheat\b/g, 'whole wheat')
    // A hundred percent claim and the plain claim name one
    // printed claim. All natural lands on natural too.
    // Whole wheat flour lands on whole wheat.
    .replace(/\b(?:100(?: percent)?|all) (organic|natural)\b/g, '$1')
    .replace(/\b(?:100(?: percent)?|made (?:with|from)) whole wheat(?: flour)?\b/g, 'whole wheat')
    .replace(/\bwhole wheat flour\b/g, 'whole wheat')
    .replace(/\b(?:100(?: percent)?|made (?:with|from)) whole grains?\b/g, 'whole grain')
    .replace(/\bmultigrain\b/g, 'multi grain')
    .replace(/\bstoneground\b/g, 'stone ground')
    .replace(/\beggless\b/g, 'no egg')
    .replace(/\blow (?:carbs?|carbohydrates?)\b/g, 'low carb')
    .replace(/\bbaked instead of fried\b/g, 'baked not fried')
    .replace(/\b(?:high|rich) in (protein|fiber)\b/g, 'high $1')
    .replace(/\blow in (fat|sugar|salt|sodium)\b/g, 'low $1')
    .replace(/\blow in (?:carbs?|carbohydrates?)\b/g, 'low carb')
    .replace(/\bgood source of (protein|fiber)\b/g, 'source of $1')
    // Claim plurals fold, no preservatives beside no
    // preservative. This is claim text only, never variant.
    .split(' ')
    .map(token => foldTrailingS(token))
    .join(' ');
  for (const subject of CLAIM_FREE_SUBJECTS) {
    const joinedFree = `${subject.replace(/ /g, '')}free`;
    text = text.replace(new RegExp(`\\b${joinedFree}\\b`, 'g'), `${subject} free`);
  }
  for (const subject of CLAIM_FREE_SUBJECTS) {
    const escaped = subject.replace(/ /g, '\\s+');
    text = text
      .replace(new RegExp(`\\b${escaped} free\\b`, 'g'), `no ${subject}`)
      .replace(new RegExp(`\\b(?:free from|without|zero|0|contains no|with no)(?: any)?(?: g| gram| mg)? ${escaped}\\b`, 'g'), `no ${subject}`)
      .replace(new RegExp(`\\b${escaped}\\s*0(?:\\s*(?:g|gram|mg))?\\b`, 'g'), `no ${subject}`);
  }
  // No sugar added is the no added sugar claim. The same word
  // order for any subject is no added that subject, never the
  // stronger no subject claim.
  text = text.replace(/\bno (added sugar|sugar|added salt|salt|preservative|msg) added\b/g,
    (match, subject) => subject.startsWith('added ') ? `no ${subject}` : `no added ${subject}`);
  return text.replace(/\s+/g, ' ').trim();
}
function canonicalClaim(claim: unknown) {
  return canonicalPacketClaim(claim);
}

const CLAIM_NEGATIONS = new Set(['not', 'never', 'no', 'without', 'non']);

// A claim phrase inside running text counts only on word
// boundaries and only when the text does not negate it. Sugar
// free inside sugar freely is another word, and not sugar free
// or no added sugar in front of a wanted added sugar claim is
// the opposite claim, never proof of it.
function claimPhraseInText(text: unknown, claim: string) {
  const haystack = ` ${canonicalClaim(text)} `;
  const needle = ` ${claim} `;
  let index = haystack.indexOf(needle);
  while (index >= 0) {
    const before = haystack.slice(0, index).trim().split(' ').filter(Boolean);
    const previous = before.at(-1) || '';
    // A negation inside the claim itself, baked not fried, is
    // part of the needle. Only a negation word standing right
    // before the whole phrase turns it into its opposite.
    if (!CLAIM_NEGATIONS.has(previous)) return true;
    index = haystack.indexOf(needle, index + 1);
  }
  return false;
}

function claimsMatch(estimateClaims: unknown, candidateClaims: unknown, candidateText = '') {
  const wanted = (Array.isArray(estimateClaims) ? estimateClaims : [])
    .map(canonicalClaim).filter(Boolean);
  if (!wanted.length) return true;
  const offered = (Array.isArray(candidateClaims) ? candidateClaims : [])
    .map(canonicalClaim).filter(Boolean);
  // A printed claim the candidate does not carry, in its claims
  // or its name, is another SKU. A longer offered claim can carry
  // the wanted phrase, but a negated phrase never does.
  return wanted.every(claim => offered.some(entry => entry === claim || claimPhraseInText(entry, claim))
    || claimPhraseInText(candidateText, claim));
}

const FLAVOUR_TOKENS = new Set([
  'masala', 'chatpata', 'tangy', 'tomato', 'peri', 'piri', 'cheese',
  'cheesy', 'spicy', 'sweet', 'sour', 'salted', 'classic', 'original',
  'pudina', 'mint', 'onion', 'cream', 'barbecue', 'bbq', 'jalapeno',
  'chilli', 'chili', 'lemon', 'lime', 'pepper', 'garlic', 'oregano',
  'roasted', 'smoked', 'tandoori', 'achari', 'hing', 'jeera', 'methi',
  'schezwan', 'manchurian', 'ketchup', 'mustard', 'wasabi', 'salsa',
  'nacho', 'ranch', 'amchur', 'imli', 'tamarind',
  'chocolate', 'choco', 'cocoa', 'vanilla', 'strawberry', 'mango',
  'coffee', 'caramel', 'butterscotch', 'pistachio', 'pista', 'kesar',
  'saffron', 'cardamom', 'elaichi', 'rose', 'banana', 'orange',
  'pineapple', 'coconut', 'almond', 'hazelnut', 'peanut', 'honey',
  'matcha', 'blueberry', 'raspberry', 'blackcurrant', 'lychee',
  'peach', 'apple', 'milk', 'malai', 'kulfi', 'falooda', 'thandai',
  'badam', 'kaju', 'cashew', 'walnut', 'raisin', 'fig',
  'jaggery', 'gur', 'paan', 'supari',
  'paneer', 'tikka', 'aloo', 'bhujia', 'barbeque', 'vinegar',
  'butter', 'ghee', 'korean', 'mexican', 'hakka', 'punjabi',
  'tadka', 'biryani', 'fiery', 'hot',
  'sriracha', 'teriyaki', 'chipotle', 'pesto', 'alfredo',
  'makhani', 'korma', 'vindaloo',
]);
const FLAVOUR_SYNONYMS = new Map(Object.entries({
  pudina: 'mint', imli: 'tamarind', chilli: 'chili', bbq: 'barbecue',
  hing: 'asafoetida', jeera: 'cumin', methi: 'fenugreek',
  choco: 'chocolate', cocoa: 'chocolate', pista: 'pistachio',
  kesar: 'saffron', elaichi: 'cardamom', badam: 'almond',
  kaju: 'cashew', gur: 'jaggery', paan: 'pan', cheesy: 'cheese',
  piri: 'peri', barbeque: 'barbecue',
}));
function flavourTokensIn(text: unknown) {
  return new Set(normalizePacketText(text).split(' ')
    .filter(token => FLAVOUR_TOKENS.has(token))
    .map(token => FLAVOUR_SYNONYMS.get(token) || token));
}
// An estimate naming a flavour names it exactly. An extra
// candidate flavour is another SKU even when the variant
// field is omitted. A generic estimate can be completed.
function flavourIdentityExact(estimateText: unknown, candidateText: unknown) {
  const estimate = flavourTokensIn(estimateText);
  if (!estimate.size) return true;
  const candidate = flavourTokensIn(candidateText);
  return estimate.size === candidate.size
    && [...estimate].every(token => candidate.has(token));
}

// Printed front energy per serve is identity. A candidate
// whose calories cannot make that printed serve is another
// SKU or another serving however well the name matches. A
// known label serving or a candidate serving smaller than
// the pack pins the expected serve calories. With no known
// serving the printed serve still cannot pass the whole pack.
function printedPerServeMatches(estimate: ScannerEstimate, candidate: PacketSearchCandidate) {
  const printed = Number(estimate?.printed_per_serve_calories);
  if (!(printed > 0)) return true;
  const per100 = Number(candidate?.nutrition_per_100g?.calories_kcal);
  if (!(per100 > 0)) return false;
  const packWeight = Number(candidate?.pack_weight_g) || 0;
  const labelServing = Number(estimate?.label_serving_grams) || 0;
  const candidateServing = Number(candidate?.serving_size_g) || 0;
  const serving = labelServing > 0 ? labelServing
    : candidateServing > 0 && (candidate?.multi_size === true || (packWeight > 0 && candidateServing < packWeight - 0.11))
      ? candidateServing : 0;
  if (serving > 0) {
    const expected = per100 * serving / 100;
    return Math.abs(printed - expected) <= Math.max(5, expected * 0.08);
  }
  if (!(packWeight > 0)) return false;
  const whole = per100 * packWeight / 100;
  return printed <= whole + Math.max(5, whole * 0.08);
}

// An Open Food Facts candidate with no price cannot pin the
// pack size from a known printed price. That price waiver
// needs size proof instead. Printed pack weight matching
// the candidate weight is proof. Printed energy per serve
// with label serving grams matching the candidate serving
// grams is proof. Anything else stays unknown in size.
function offPriceWaiverSizeProof(estimate: ScannerEstimate, candidate: PacketSearchCandidate) {
  const packWeight = Number(candidate?.pack_weight_g) || 0;
  const printedWeight = Number(estimate?.pack_weight_grams) || 0;
  if (printedWeight > 0 && packWeight > 0
    && Math.abs(printedWeight - packWeight) <= Math.max(0.11, packWeight * 0.01)) return true;
  const labelServing = Number(estimate?.label_serving_grams) || 0;
  const candidateServing = Number(candidate?.serving_size_g) || 0;
  return Number(estimate?.printed_per_serve_calories) > 0
    && labelServing > 0 && candidateServing > 0
    && Math.abs(labelServing - candidateServing)
      <= Math.max(0.11, candidateServing * 0.01)
    && printedPerServeMatches(estimate, candidate);
}

export function packetIdentityMatches(estimate: ScannerEstimate, candidate: PacketSearchCandidate) {
  if (!estimate || !candidate) return false;
  const estimateBrand = estimate.brand || '';
  const estimateName = estimate.food_name || '';
  const candidateName = `${candidate.brand} ${candidate.product_name} ${candidate.variant || ''}`;
  const brandMatches = tokenOverlap(estimateBrand, candidate.brand, canonicalBrandText) >= 0.99 ||
    (Boolean(brandJoinedText(estimateBrand))
      && brandJoinedText(estimateBrand) === brandJoinedText(candidate.brand)) ||
    brandTextIncludes(estimateName, candidate.brand);
  // A category name carrying a number or a single letter
  // is that exact variant, same as the server: Biscuit 7,
  // Parle G and Vitamin D never collapse to the category.
  const estimateWords = canonicalBrandText(`${estimateName} ${estimate.product_variant || ''}`).split(' ').filter(Boolean);
  const candidateWords = new Set(canonicalBrandText(candidateName).split(' ').filter(Boolean));
  const categoryIdentity = estimateWords.filter((word, index) =>
    (word.length === 1 && word !== 'a' && word !== 'i'
      && !/^\d+$/.test(estimateWords[index - 1] || ''))
    || (/^\d+$/.test(word)
      && ['chip', 'biscuit', 'cookie', 'noodle', 'snack', 'bar', 'drink', 'juice'].includes(estimateWords[index - 1] || '')));
  const joinedEstimateName = brandJoinedText(estimateName);
  const joinedCandidateName = brandJoinedText(candidateName);
  const joinedNameOverlap = Boolean(joinedEstimateName && joinedCandidateName
    && (joinedEstimateName.includes(joinedCandidateName)
      || joinedCandidateName.includes(joinedEstimateName)));
  const productMatches = (tokenOverlap(estimateName, candidateName) >= 0.6
    || joinedNameOverlap)
    && categoryIdentity.every(word => candidateWords.has(word));
  const variantTokens = (value: unknown) => new Set([...tokens(value)]
    .filter(token => !['flavour', 'flavor', 'flavoured', 'flavored', 'taste'].includes(token))
    .map(token => FLAVOUR_SYNONYMS.get(token) || token));
  const estimateVariant = variantTokens(estimate.product_variant);
  const candidateVariant = variantTokens(candidate.variant);
  // A known printed variant is exact identity. A candidate with
  // a known variant must carry the same variant tokens. A
  // candidate with an unknown variant, Open Food Facts carries
  // no variant field, is exact only when the variant phrase
  // itself stands in the product name on word boundaries. An
  // unknown variant never matches a known one by absence.
  const variantMatches = !estimate.product_variant ||
    (candidateVariant.size > 0 && estimateVariant.size === candidateVariant.size &&
      [...estimateVariant].every(token => candidateVariant.has(token))) ||
    (!candidate.variant && packetTextIncludes(candidateName, estimate.product_variant));
  const priceMatches = estimate.price_inr === undefined ||
    (candidate.price_inr !== undefined && Math.abs(Number(estimate.price_inr) - candidate.price_inr) <= 0.01) ||
    (candidate.price_inr === undefined && candidate.source_kind === 'open_food_facts' && productMatches && tokenOverlap(estimateName, candidateName) >= 0.85
      && offPriceWaiverSizeProof(estimate, candidate));
  const identityEvidence = Boolean(estimate.product_variant || estimate.price_inr !== undefined || candidate.variant || candidate.price_inr !== undefined);
  const claimMatches = claimsMatch(estimate.claims, candidate.claims, candidateName);
  // Hindi printed identity beside an English candidate
  // matches only on exact brand, price and weight or
  // printed serve, same as the server.
  const identityText = `${estimateName} ${estimate.product_variant || ''}`;
  if (/[\u0900-\u097f]/.test(identityText)
    && !estimateWords.some(word => /[a-z]/.test(word)
      && normalizePacketText(estimateBrand).split(' ').includes(word) === false
      && word.length > 1)) {
    const priceExact = estimate.price_inr !== undefined
      && candidate.price_inr !== undefined
      && Math.abs(Number(estimate.price_inr) - candidate.price_inr) <= 0.01;
    const weightExact = Boolean(estimate.pack_weight_grams) && Boolean(candidate.pack_weight_g)
      && Math.abs(Number(estimate.pack_weight_grams) - (candidate.pack_weight_g || 0))
        <= Math.max(0.11, (candidate.pack_weight_g || 0) * 0.01);
    return brandMatches && (priceExact
      || (candidate.source_kind === 'open_food_facts' && estimate.price_inr !== undefined
        && offPriceWaiverSizeProof(estimate, candidate)))
      && (weightExact || Number(estimate.printed_per_serve_calories) > 0)
      && claimMatches && printedPerServeMatches(estimate, candidate);
  }
  const flavourMatches = flavourIdentityExact(
    `${estimateBrand} ${estimateName} ${estimate.product_variant || ''}`,
    candidateName,
  );
  return brandMatches && productMatches && variantMatches && priceMatches && claimMatches
    && flavourMatches && printedPerServeMatches(estimate, candidate)
    && (identityEvidence || joinedNameOverlap || tokenOverlap(estimateName, candidateName) >= 0.85);
}

const BADGE_ORDER: ScanSourceBadge[] = ['front', 'back_label', 'google_search', 'web_search', 'open_food_facts', 'unknown'];
const orderedBadges = (badges: Set<ScanSourceBadge>) => BADGE_ORDER.filter(badge => badges.has(badge));

function searchedPacketNutrition(candidate: PacketSearchCandidate, precise = false): Record<string, number> {
  const scale = (candidate.multi_size ? (candidate.serving_size_g || 100) : (candidate.pack_weight_g || 100)) / 100;
  const searched: Record<string, number> = {};
  for (const [key, field, , round] of NUTRIENTS) {
    const exact = candidate.nutrition_per_pack?.[key];
    const value = candidate.nutrition_per_100g[key];
    if (exact !== undefined) searched[field] = field === 'estimated_calories' || field === 'sodium_mg' ? Math.round(exact) : exact;
    else if (value !== undefined) searched[field] = precise ? value * scale : round(value * scale);
  }
  return searched;
}

/**
 * food_type is authoritative. A mixed meal is packaged food plus unpackaged
 * food, so one searched pack may only replace its own ingredient. A branded
 * multi-ingredient photo or voice meal with no food_type is treated the same
 * way instead of letting a whole-pack merge delete the home food.
 */
export function isMixedPacketEstimate(estimate: ScannerEstimate, kind = 'photo'): boolean {
  if (!estimate || kind === 'packet' || kind === 'label') return false;
  if (estimate.food_type === 'mixed') return true;
  if (estimate.food_type === 'home_meal' || estimate.food_type === 'back_label') return false;
  return (estimate.ingredients?.length ?? 0) > 1 && Boolean(
    estimate.brand || estimate.product_variant || estimate.price_inr !== undefined ||
    estimate.claims?.length || estimate.needs_pack_weight,
  );
}

/**
 * One branded packet predicate for typed and voice meals, the
 * same on the client and the server. Every packet signal gates
 * the estimate into search or the unknown gate: brand, variant,
 * stated price, stated claims, stated pack weight, the needs
 * flag and the packet food type itself. A price or claim alone
 * must never slip past as an ungated exact estimate, and a
 * back_label food type from words alone is a claim, never a
 * printed label photo.
 */
export function isBrandedPacketEstimate(estimate: ScannerEstimate): boolean {
  if (!estimate) return false;
  return Boolean(
    estimate.brand || estimate.product_variant || estimate.needs_pack_weight === true
    || estimate.price_inr !== undefined || estimate.claims?.length
    || estimate.pack_weight_grams || estimate.food_type === 'packet'
    || estimate.food_type === 'back_label' || estimate.food_type === 'mixed',
  );
}

export function preserveHomeMealEstimate(estimate: ScannerEstimate): ScannerEstimate {
  // A home meal never searched and never showed a packet front
  // or back label, so searched and packet badges and any source
  // origin are stale or invented and never survive here.
  const {
    needs_pack_weight: _needs, pack_weight_grams: _packWeight, source_badges: _badges,
    source_name: _sourceName, source_url: _sourceUrl, source_confidence: _sourceConfidence,
    ...clean
  } = estimate;
  const badges = (estimate.source_badges || []).filter(badge =>
    badge === 'unknown' && Boolean(estimate.unknown_nutrients?.length));
  return {
    ...clean,
    food_type: 'home_meal',
    ...(estimate.ingredients?.length ? { ingredients: estimate.ingredients.map(item => ({ ...item })) } : {}),
    ...(badges.length ? { source_badges: badges } : {}),
  };
}

function withMixedIngredientTotals(estimate: ScannerEstimate, ingredients: NonNullable<ScannerEstimate['ingredients']>): ScannerEstimate {
  const sum = (key: 'estimated_calories' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fiber_g' | 'sugar_g') =>
    ingredients.reduce((total, item) => total + (item[key] ?? 0), 0);
  const unknown = [
    ...(ingredients.some(item => item.fiber_g === undefined) ? ['fiber' as const] : []),
    ...(ingredients.some(item => item.sugar_g === undefined) ? ['sugar' as const] : []),
  ];
  const { fiber_g: _fiber, sugar_g: _sugar, unknown_nutrients: _unknown, ...rest } = estimate;
  return {
    ...rest,
    estimated_calories: Math.round(sum('estimated_calories')),
    protein_g: round1(sum('protein_g')),
    carbs_g: round1(sum('carbs_g')),
    fat_g: round1(sum('fat_g')),
    ...(unknown.includes('fiber') ? {} : { fiber_g: round1(sum('fiber_g')) }),
    ...(unknown.includes('sugar') ? {} : { sugar_g: round1(sum('sugar_g')) }),
    ingredients: ingredients.map(item => ({ ...item })),
    ...(unknown.length ? { unknown_nutrients: unknown } : {}),
  };
}

function ingredientMatchesBrand(name: string, brand?: string): boolean {
  if (!brand) return false;
  return Boolean(canonicalBrandText(brand) && (
    brandTextIncludes(name, brand) ||
    tokenOverlap(brand, name, canonicalBrandText) >= 0.99
  ));
}

function packetComponentIndex(estimate: ScannerEstimate, candidate?: PacketSearchCandidate): number {
  const ingredients = estimate.ingredients || [];
  const brand = candidate?.brand || estimate.brand;
  const brandMatches = ingredients
    .map((item, index) => ingredientMatchesBrand(item.name, brand) ? index : -1)
    .filter(index => index >= 0);
  if (!candidate) return brandMatches.length === 1 ? brandMatches[0]! : -1;
  const identityMatches = ingredients
    .map((item, index) => packetIdentityMatches({
      food_name: item.name,
      brand: estimate.brand || candidate.brand,
      product_variant: estimate.product_variant,
      price_inr: estimate.price_inr,
      serving_description: item.quantity,
      estimated_calories: item.estimated_calories,
      protein_g: item.protein_g,
      carbs_g: item.carbs_g,
      fat_g: item.fat_g,
      confidence: estimate.confidence,
    }, candidate) ? index : -1)
    .filter(index => index >= 0);
  if (!packetIdentityMatches(estimate, candidate) && identityMatches.length !== 1) return -1;
  if (brandMatches.length === 1) return brandMatches[0]!;
  if (identityMatches.length === 1 && brandMatches.includes(identityMatches[0]!)) return identityMatches[0]!;
  return -1;
}

function printedPacketComponent(estimate: ScannerEstimate, ingredient: NonNullable<ScannerEstimate['ingredients']>[number]): boolean {
  const source = ingredient.source || '';
  if (/\b(?:not|no|never|without)\b[^.]{0,24}\b(?:printed|back|nutrition)\s+label\b/i.test(source)
    || /\blabel\b[^.]{0,16}\b(?:not|never|unavailable|missing|unreadable|illegible|absent)\b/i.test(source)) return false;
  return Boolean(estimate.source_badges?.includes('back_label')) ||
    (/\b(printed|back label|nutrition label)\b/i.test(source) && !/unknown/i.test(source));
}

/**
 * Keep the whole mixed meal when the packet part cannot be proven. Only the
 * identifiable packet ingredient loses invented fiber and sugar. Serving,
 * home ingredients and core totals stay exactly as estimated.
 */
export function preserveMixedPacketEstimate(estimate: ScannerEstimate, kind = 'photo'): ScannerEstimate {
  const ingredients = (estimate.ingredients || []).map(item => ({ ...item }));
  const componentIndex = packetComponentIndex(estimate);
  // A printed component wins beside a needs flag. The flag
  // asks for missing values and never deletes printed proof
  // or the printed pack weight beside it.
  const printedComponent = kind !== 'voice' && componentIndex >= 0
    && printedPacketComponent(estimate, ingredients[componentIndex]!);
  const searchedBadge = Boolean(estimate.source_badges?.some(badge =>
    badge === 'google_search' || badge === 'web_search' || badge === 'open_food_facts'));
  const proven = printedComponent || (estimate.needs_pack_weight !== true && Boolean(estimate.source_badges?.some(badge =>
    badge === 'google_search' || badge === 'web_search' || badge === 'open_food_facts' || badge === 'back_label')));
  const badges = new Set<ScanSourceBadge>((estimate.source_badges || []).filter(badge => badge !== 'unknown' && (kind !== 'voice' || (badge !== 'front' && badge !== 'back_label'))));
  if (kind === 'photo') badges.add('front');
  if (printedComponent) badges.add('back_label');
  if (proven) {
    const missingOptional = ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g']
      .some(field => (estimate as unknown as Record<string, unknown>)[field] === undefined);
    if (missingOptional || estimate.unknown_nutrients?.length) badges.add('unknown');
    const preserved: ScannerEstimate = { ...estimate, food_type: 'mixed', ingredients, source_badges: orderedBadges(badges) };
    const component = printedComponent ? ingredients[componentIndex] : null;
    if (printedComponent && estimate.pack_weight_grams && component?.fiber_g !== undefined
      && component?.sugar_g !== undefined) delete preserved.needs_pack_weight;
    if (printedComponent && !searchedBadge) {
      delete preserved.source_name;
      delete preserved.source_url;
      delete preserved.source_confidence;
      badges.delete('google_search');
      badges.delete('web_search');
      badges.delete('open_food_facts');
      preserved.source_badges = orderedBadges(badges);
    }
    const unknownTotals = [
      ...(ingredients.some(item => item.fiber_g === undefined) ? ['fiber' as const] : []),
      ...(ingredients.some(item => item.sugar_g === undefined) ? ['sugar' as const] : []),
    ];
    if (unknownTotals.includes('fiber')) delete preserved.fiber_g;
    if (unknownTotals.includes('sugar')) delete preserved.sugar_g;
    if (unknownTotals.length) {
      preserved.unknown_nutrients = unknownTotals;
      badges.add('unknown');
      preserved.source_badges = orderedBadges(badges);
    } else if (preserved.fiber_g !== undefined && preserved.sugar_g !== undefined) {
      delete preserved.unknown_nutrients;
    }
    return preserved;
  }
  badges.add('unknown');
  const index = packetComponentIndex(estimate);
  const base: ScannerEstimate = {
    ...estimate,
    food_type: 'mixed',
    needs_pack_weight: true,
    confidence: estimate.confidence === 'high' ? 'medium' : estimate.confidence,
    source_badges: orderedBadges(badges),
  };
  delete base.sodium_mg;
  delete base.saturated_fat_g;
  delete base.trans_fat_g;
  delete base.added_sugar_g;
  if (index < 0) {
    delete base.fiber_g;
    delete base.sugar_g;
    return { ...base, ingredients, unknown_nutrients: ['fiber', 'sugar'] };
  }
  const nextIngredients = ingredients.map((item, itemIndex) => {
    if (itemIndex !== index || printedPacketComponent(estimate, item)) return item;
    const { fiber_g: _fiber, sugar_g: _sugar, ...rest } = item;
    return rest;
  });
  return withMixedIngredientTotals(base, nextIngredients);
}

// A range or bound or approx amount eaten is ambiguous.
// It stays unknown and never scales exact nutrition by one
// end of the range. English and Hindi forms read the same.
function ambiguousPacketAmount(raw: string) {
  const amountWord = '(?:\\d+(?:\\.\\d+)?|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|nau|nine|das|ten|aadha|aadhi|half)';
  return /(?:~|≈|±|\+\/-|\bapprox\.?\b|\bapproximately\b|\babout\b|\baround\b|\broughly\b|\bnearly\b|\bnear\b|\balmost\b|\blagbhag\b|\btakreeban\b|\bkareeb\b|\baas\s*paas\b|\bandazan\b|लगभग|करीब|आस\s*पास)/.test(raw)
    || new RegExp(`\\b${amountWord}\\s*(?:-|\u2013|\u2014|\\bto\\b|\\bse\\b)\\s*${amountWord}\\b`).test(raw)
    || /\bbetween\b[^.]{0,24}\band\b/.test(raw)
    || /\b(?:at least|at most|more than|less than|up to|minimum|maximum|or more|or less|and above|and below|kam se kam|kam az kam|zyada se zyada|adhik se adhik|se zyada|se kam|se adhik|कम से कम|ज़्यादा से ज़्यादा|से ज़्यादा|से कम)\b/.test(raw)
    || /\b(?:over|under|above|below)\s+(?:\d|ek|one|do|two|aadha|half)\b/.test(raw)
    || new RegExp(`\\b${amountWord}\\s*(?:grammes?|grams?|gms?|gm|g|ml|packs?|packets?|servings?)\\s+(?:tak|तक)\\b`).test(raw)
    || /\b(?:not|never|nahi|nahin)\b[^.]{0,16}(?:\d|ek|one|aadha|half)\b/.test(raw)
    || new RegExp(`\\b${amountWord}\\s*(?:grammes?|grams?|gms?|gm|g|ml|packs?|packets?)\\s+(?:nahi|nahin|नहीं)\\b`).test(raw);
}

function packetComponentAmount(quantity: string, candidate: PacketSearchCandidate): { grams: number; count?: number; servingCount?: number } | null {
  // A price figure names the pack and never counts packs.
  // Rs 20 pack is one pack and two Rs 20 packs are two.
  const raw = String(quantity || '').toLowerCase().replace(/,/g, '')
    .replace(/\b(?:rs\.?|inr|mrp|₹)\s*\d+(?:\.\d+)?\s*(?:wala|wali|ka|ki|ke)?\b/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:rs\.?|rupees?|rupaye|rupya|inr|₹)\s*(?:wala|wali|ka|ki|ke)?\b/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\s+(?:wala|wali)\b/g, ' ')
    .replace(/\b(?:bees|pachaas|pachas|das|pandrah|tees|chaalis|chalis|sau)\s+(?:rupaye|rupya|rupees?)\s*(?:wala|wali|ka|ki|ke)?\b/g, ' ');
  if (ambiguousPacketAmount(raw)) return null;
  // Sharing a pack does not name the share eaten. An own
  // share amount is exact. A share above the whole pack is
  // out of bound and stays unknown.
  const ownShare = /\b(?:mera|meri|mere|apna|apni|my)\s+(?:hissa|hisse|share)\b|\b(?:hissa|share)\s+(?:mera|meri|my)\b/.test(raw);
  if (/\b(?:share|shared|sharing|baanta|baant|bantwara|split|divided|divide)\b/.test(raw) && !ownShare) return null;
  if (/\b(?:share|hissa|hisse)\b/.test(raw)) {
    for (const match of raw.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent|per cent)(?![a-z])/g)) {
      const value = Number(match[1]);
      if (!(value > 0 && value <= 100)) return null;
    }
    for (const match of raw.matchAll(/\b(\d+)\s*\/\s*(\d+)\b/g)) {
      if (Number(match[2]) > 0 && Number(match[1]) / Number(match[2]) > 1) return null;
    }
  }
  const packWeight = candidate.pack_weight_g || 0;
  const gramUnitFactor = (unit: string) => unit === 'kg' || unit.startsWith('kilogram')
    || unit === 'l' || unit.startsWith('lit') ? 1000
    : unit === 'cl' || unit.startsWith('centilit') ? 10
      : unit.startsWith('fluid') || unit.startsWith('fl') ? 29.5735295625
        : unit === 'oz' || unit.startsWith('ounce') ? 28.349523125
          : unit.startsWith('lb') || unit.startsWith('pound') ? 453.59237 : 1;
  const gramValues = [...raw.matchAll(/(\d+(?:\.\d+)?)\s*(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|ml|millilitres?|milliliters?|cl|centilitres?|centiliters?|litres?|liters?|l|fluid ounces?|fl\s*oz|ounces?|oz|lbs?|pounds?)\b/g)]
    .filter(match => {
      const before = raw.slice(Math.max(0, (match.index ?? 0) - 24), match.index ?? 0);
      const after = raw.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 24);
      return !/\b(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt|calories|energy)\s*[:\-]?\s*$/.test(before)
        && !/^\s*(?:of\s+)?(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt)\b/.test(after);
    })
    .map(match => Number(match[1]) * gramUnitFactor(match[2]!.replace(/\s+/g, ' ')))
    .filter(value => Number.isFinite(value) && value > 0 && value <= 5000);
  const distinctGrams = [...new Set(gramValues.map(value => Math.round(value * 10) / 10))];
  const countWords: Record<string, number> = {
    half: 0.5, aadha: 0.5, aadhi: 0.5, quarter: 0.25, chauthai: 0.25,
    'three quarters': 0.75, 'one quarter': 0.25, 'one third': 1 / 3,
    'one-half': 0.5, 'one half': 0.5,
    'two thirds': 2 / 3, dedh: 1.5, dhai: 2.5, paune: 0.75, paun: 0.75, sawa: 1.25, tihai: 1 / 3,
    ek: 1, one: 1, do: 2, two: 2,
    teen: 3, three: 3, char: 4, chaar: 4, four: 4, paanch: 5, panch: 5, five: 5,
    chhe: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8,
    nau: 9, nine: 9, das: 10, ten: 10,
  };
  // A fraction pack is a fraction and never its
  // denominator. Half a pack and a half pack and one
  // and a half packs read the same way. Two and a
  // half packs is never the half alone.
  const containerWord = '(?:packs?|packets?|bars?|pouch(?:es)?|bottles?|cans?|sachets?|box(?:es)?|tubs?|jars?|cartons?)';
  const descriptor = '(?:of\\s+(?:a\\s+|the\\s+)?)?(?:a\\s+|the\\s+)?(?:\\d+(?:\\.\\d+)?\\s*(?:kg|grammes?|grams?|gms?|gm|g|ml)\\s+)?(?:whole\\s+)?';
  const wholeWord = '(\\d+|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|nau|nine|das|ten)';
  const percentWords: Record<string, number> = { pachchis: 25, pachas: 50, pachaas: 50, pachattar: 75, sau: 100 };
  const percentValue = (token: string) => percentWords[token] ?? Number(token);
  const unicodeValue = (token: string) => ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 } as Record<string, number>)[token]!;
  type Occurrence = { index: number; end: number; count: number };
  const collect = (patterns: Array<[RegExp, (match: RegExpMatchArray) => number]>): Occurrence[] => {
    const found: Occurrence[] = [];
    for (const [pattern, countOf] of patterns) {
      for (const match of raw.matchAll(pattern)) {
        const count = countOf(match);
        if (!Number.isFinite(count) || count <= 0 || count > 20) continue;
        found.push({ index: match.index ?? 0, end: (match.index ?? 0) + match[0].length, count });
      }
    }
    found.sort((a, b) => a.index - b.index || b.end - a.end);
    const kept: Occurrence[] = [];
    for (const occurrence of found) {
      if (kept.some(item => occurrence.index < item.end && item.index < occurrence.end)) continue;
      kept.push(occurrence);
    }
    if (kept.length > 1 && kept.every(item => item.count === kept[0]!.count)) {
      const total = kept.reduce((sum, item) => sum + item.count, 0);
      if (total > 0 && total <= 20) return [{ ...kept[0]!, count: total }];
    }
    return kept;
  };
  const wordCount = '(three quarters|one quarter|one third|two thirds|one-half|one half|\\d+(?:\\.\\d+)?|half|aadha|aadhi|quarter|chauthai|tihai|paune|paun|sawa|dedh|dhai|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|nau|nine|das|ten)';
  const counts = collect([
    [new RegExp(`\\b(?:paune|paun)\\s+${wholeWord}[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => (countWords[match[1]!] ?? Number(match[1])) - 0.25],
    [new RegExp(`\\bsawa\\s+${wholeWord}[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => (countWords[match[1]!] ?? Number(match[1])) + 0.25],
    [new RegExp(`\\b${wholeWord}\\s+chauthai[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => (countWords[match[1]!] ?? Number(match[1])) / 4],
    [new RegExp(`\\b${wholeWord}\\s+tihai[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => (countWords[match[1]!] ?? Number(match[1])) / 3],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+${wholeWord}\\s+(chauthai|tihai)\\b`, 'g'),
      match => (countWords[match[1]!] ?? Number(match[1])) / (match[2] === 'chauthai' ? 4 : 3)],
    [new RegExp(`\\b${wholeWord}[\\s-]+and[\\s-]+(?:a[\\s-]+)?half[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => (countWords[match[1]!] ?? Number(match[1])) + 0.5],
    [new RegExp(`\\b(\\d+)\\s+(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => Number(match[1]) + Number(match[2]) / Number(match[3])],
    [new RegExp(`\\b(\\d+)\\s*([½¼¾⅓⅔])[\\s-]*${descriptor}${containerWord}\\b`, 'g'),
      match => Number(match[1]) + unicodeValue(match[2]!)],
    [new RegExp(`\\b(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => Number(match[1]) / Number(match[2])],
    [new RegExp(`([½¼¾⅓⅔])[\\s-]*${descriptor}${containerWord}\\b`, 'g'),
      match => unicodeValue(match[1]!)],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+(aadha|aadhi|half|quarter|chauthai|tihai|paune|paun)\\b`, 'g'),
      match => countWords[match[1]!]!],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+(\\d+)\\s*\\/\\s*(\\d+)\\b`, 'g'),
      match => Number(match[1]) / Number(match[2])],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+([½¼¾⅓⅔])`, 'g'),
      match => unicodeValue(match[1]!)],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)(?![a-z])`, 'g'),
      match => percentValue(match[1]!) / 100],
    [new RegExp(`\\b(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => percentValue(match[1]!) / 100],
    [new RegExp(`\\b(?:a\\s+)?${wordCount}[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => countWords[match[1]!] ?? Number(match[1])],
    // A pack with no count word is one pack.
    [new RegExp(`\\b(?:a|an)\\s+${containerWord}\\b`, 'g'), () => 1],
  ]);
  // A Hindi fraction word with no exact amount covering
  // it stays unknown and never falls back to one pack.
  for (const match of raw.matchAll(/\b(?:paune|paun|sawa|chauthai|tihai)\b/g)) {
    const at = match.index ?? 0;
    if (!counts.some(item => at >= item.index && at < item.end)
      && !/^\s*(?:paune|paun|sawa|chauthai|tihai)(?:\s+(?:khaya|khaye|khayi|ate|eaten|had|finished|consumed))?\s*$/.test(raw)
      && !/\b(?:servings?|serves?|portions?|scoops?|cups?)\s+(?:ka|ki|of)\s*$/.test(raw.slice(0, at))
      && !/\b(?:paune|paun|sawa|chauthai|tihai)\b[^.]{0,24}\b(?:servings?|serves?|portions?|scoops?|cups?)\b/.test(raw.slice(at))) return null;
  }
  if (/\b(?:share|hissa|hisse)\b/.test(raw)
    && /\b(?:packs?|packets?|bars?|bottles?|cans?|sachets?|box(?:es)?|tubs?|jars?|cartons?)\s+(?:ka|ki|of)\b/.test(raw)
    && counts.some(item => item.count > 1)) return null;
  const servingWord = '(?:servings?|serves?|portions?|scoops?|cups?|tablespoons?|tbsp|teaspoons?|tsp)';
  const servingCounts = collect([
    [new RegExp(`\\b(?:paune|paun)\\s+${wholeWord}[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => (countWords[match[1]!] ?? Number(match[1])) - 0.25],
    [new RegExp(`\\bsawa\\s+${wholeWord}[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => (countWords[match[1]!] ?? Number(match[1])) + 0.25],
    [new RegExp(`\\b${wholeWord}\\s+chauthai[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => (countWords[match[1]!] ?? Number(match[1])) / 4],
    [new RegExp(`\\b${wholeWord}\\s+tihai[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => (countWords[match[1]!] ?? Number(match[1])) / 3],
    [new RegExp(`\\b(\\d+)\\s+(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => Number(match[1]) + Number(match[2]) / Number(match[3])],
    [new RegExp(`\\b(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => Number(match[1]) / Number(match[2])],
    [new RegExp(`([½¼¾⅓⅔])[\\s-]*(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => unicodeValue(match[1]!)],
    [new RegExp(`\\b(\\d+)\\s*([½¼¾⅓⅔])[\\s-]*(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => Number(match[1]) + unicodeValue(match[2]!)],
    [new RegExp(`\\b(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => percentValue(match[1]!) / 100],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+(three quarters|two thirds|one quarter|one third|one-half|one half|aadha|aadhi|half|quarter|chauthai|tihai|paune|paun)\\b`, 'g'),
      match => countWords[match[1]!]!],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+(\\d+)\\s*\\/\\s*(\\d+)\\b`, 'g'),
      match => Number(match[1]) / Number(match[2])],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+([½¼¾⅓⅔])`, 'g'),
      match => unicodeValue(match[1]!)],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)(?![a-z])`, 'g'),
      match => percentValue(match[1]!) / 100],
    [new RegExp(`\\b(?:a\\s+)?${wordCount}[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => countWords[match[1]!] ?? Number(match[1])],
    // A serving with no count word is one serving.
    [new RegExp(`\\b(?:a|an|one|ek)\\s+${servingWord}\\b`, 'g'), () => 1],
  ]);
  if (servingCounts.length > 1) return null;
  if (servingCounts.length === 1) {
    const servingCount = servingCounts[0]!.count;
    const eachMatch = /(\d+(?:\.\d+)?)\s*(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|ml|cl|centilitres?|centiliters?|fluid ounces?|fl\s*oz|ounces?|oz)\s+each\b/.exec(raw)
      || new RegExp(`${servingWord}\\s+of\\s+(\\d+(?:\\.\\d+)?)\\s*(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|ml|cl|centilitres?|centiliters?|fluid ounces?|fl\\s*oz|ounces?|oz)\\b`).exec(raw);
    const eachGrams = eachMatch
      ? Number(eachMatch[1]) * gramUnitFactor(eachMatch[2]!.replace(/\s+/g, ' '))
      : null;
    const servingGrams = eachGrams || candidate.serving_size_g || null;
    if (counts.length) {
      if (counts.length !== 1 || !servingGrams || !(packWeight > 0)) return null;
      const packGrams = counts[0]!.count * packWeight;
      const serveGrams = servingCount * servingGrams;
      if (Math.abs(packGrams - serveGrams) > Math.max(0.6, packGrams * 0.02)) return null;
      return { grams: packGrams, count: counts[0]!.count, servingCount };
    }
    if (servingGrams) {
      const totalGrams = servingCount * servingGrams;
      const otherGrams = distinctGrams.filter(grams =>
        Math.abs(grams - totalGrams) > Math.max(0.6, totalGrams * 0.02)
        && !(eachGrams && Math.abs(grams - eachGrams) <= Math.max(0.6, eachGrams * 0.02)));
      if (otherGrams.length) return null;
      return { grams: totalGrams, servingCount };
    }
    if (distinctGrams.length === 1) return { grams: distinctGrams[0]!, servingCount };
    return null;
  }
  // A bare fraction as the whole ingredient quantity names
  // the share of the pack eaten. The quantity field holds
  // the amount alone so no pack word is needed here.
  if (!counts.length) {
    const eatenTail = '(?:\\s+(?:khaya|khaye|khayi|ate|eaten|had|finished|consumed|hissa|hisse|share))?(?:\\s*\\(?\\s*\\d+(?:\\.\\d+)?\\s*(?:g|grams?|ml)\\s*\\)?)?';
    const bareWord = new RegExp(`^\\s*(?:(?:mera|meri|mere|apna|apni|my)\\s+(?:hissa|hisse|share)\\s+)?(three quarters|two thirds|one quarter|one third|one-half|one half|aadha|aadhi|half|quarter|chauthai|tihai|dedh|dhai|paune|paun|sawa)${eatenTail}\\s*$`).exec(raw);
    const barePercent = new RegExp(`^\\s*(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)${eatenTail}\\s*$`).exec(raw);
    const bareFraction = new RegExp(`^\\s*(\\d+)\\s*\\/\\s*(\\d+)${eatenTail}\\s*$`).exec(raw);
    const bareUnicode = new RegExp(`^\\s*([½¼¾⅓⅔])${eatenTail}\\s*$`).exec(raw);
    const bareCount = bareWord ? countWords[bareWord[1]!]!
      : barePercent ? percentValue(barePercent[1]!) / 100
        : bareFraction ? Number(bareFraction[1]) / Number(bareFraction[2])
          : bareUnicode ? unicodeValue(bareUnicode[1]!) : null;
    if (bareCount !== null) {
      if (!(bareCount > 0 && bareCount <= 20) || !(packWeight > 0)) return null;
      const wholeGrams = bareCount * packWeight;
      if (distinctGrams.length > 1) return null;
      if (distinctGrams.length === 1) {
        const grams = distinctGrams[0]!;
        if (Math.abs(grams - wholeGrams) <= Math.max(0.6, wholeGrams * 0.02)) {
          return { grams: wholeGrams, count: bareCount };
        }
        if (Math.abs(grams - packWeight) <= Math.max(0.6, packWeight * 0.02)) {
          return { grams: wholeGrams, count: bareCount };
        }
        if (bareCount < 1 && grams < packWeight) return { grams, count: bareCount };
        return null;
      }
      return { grams: wholeGrams, count: bareCount };
    }
  }
  const trailingFraction = /\b(half|quarter)\s+(?:eaten|consumed|finished|had)\b/.exec(raw)
    || /\b(?:ate|had|eaten|consumed)\s+(?:a\s+)?(half|quarter)\b/.exec(raw);
  if (trailingFraction && counts.length) {
    if (counts.length === 1 && counts[0]!.count === 1 && packWeight > 0) {
      const count = trailingFraction[1] === 'half' ? 0.5 : 0.25;
      return { grams: count * packWeight, count };
    }
    return null;
  }
  if (counts.length > 1) return null;
  if (counts.length === 1) {
    if (!(packWeight > 0)) return null;
    const count = counts[0]!.count;
    const wholeGrams = count * packWeight;
    if (distinctGrams.length > 1) return null;
    if (distinctGrams.length === 1) {
      const grams = distinctGrams[0]!;
      if (Math.abs(grams - wholeGrams) <= Math.max(0.6, wholeGrams * 0.02)) return { grams: wholeGrams, count };
      // A gram figure equal to the pack weight names the
      // pack itself and never caps the amount eaten.
      if (Math.abs(grams - packWeight) <= Math.max(0.6, packWeight * 0.02)) {
        return { grams: wholeGrams, count };
      }
      if (count < 1 && grams < packWeight) return { grams, count };
      if (grams < packWeight && /\b(eaten|consumed|had|ate)\b/.test(raw)) return { grams, count };
      return null;
    }
    return { grams: wholeGrams, count };
  }
  if (/^\s*(?:1\s+|one\s+|ek\s+)?(?:pack|packet|bar|pouch|bottle|can|sachet|box|tub|jar|carton)\s*$/.test(raw)) {
    return packWeight > 0 ? { grams: packWeight, count: 1 } : null;
  }
  if (distinctGrams.length === 1) {
    const trailing = /\b(half|quarter)\s+(?:eaten|consumed|finished|had)\b/.exec(raw)
      || /\b(?:ate|had|eaten|consumed)\s+(?:a\s+)?(half|quarter)\b/.exec(raw);
    if (trailing && packWeight > 0 && Math.abs(distinctGrams[0]! - packWeight) <= Math.max(0.6, packWeight * 0.02)) {
      const count = trailing[1] === 'half' ? 0.5 : 0.25;
      return { grams: count * packWeight, count };
    }
    return { grams: distinctGrams[0]! };
  }
  if (distinctGrams.length > 1) return null;
  return null;
}
/**
 * Merge exact search into the packet ingredient only. Returns null when the
 * component or the amount eaten cannot be identified safely, so the caller
 * preserves the mixed meal with needs_pack_weight instead of guessing.
 */
export function mergeMixedPacketComponentEstimate(
  estimate: ScannerEstimate,
  candidate: PacketSearchCandidate,
  kind = 'photo',
): ScannerEstimate | null {
  if (!isMixedPacketEstimate(estimate, kind) || (estimate.ingredients?.length ?? 0) < 2) return null;
  if (estimate.pack_weight_grams &&
      !candidate.multi_size && Math.abs(estimate.pack_weight_grams - (candidate.pack_weight_g || 0)) > Math.max(0.11, (candidate.pack_weight_g || 0) * 0.01)) return null;
  const index = packetComponentIndex(estimate, candidate);
  if (index < 0) return null;
  const ingredient = estimate.ingredients![index]!;
  const amount = packetComponentAmount(ingredient.quantity, candidate);
  if (!amount || !(amount.grams > 0)) return null;
  const searchedPack = searchedPacketNutrition(candidate, true);
  const scale = amount.grams / (candidate.multi_size ? (candidate.serving_size_g || 100) : (candidate.pack_weight_g || 100));
  const round2 = (value: number) => Math.round(value * 100) / 100;
  const searched: Record<string, number> = {};
  for (const [, field] of NUTRIENTS) {
    if (searchedPack[field] !== undefined) {
      searched[field] = field === 'estimated_calories' || field === 'sodium_mg'
        ? Math.round(searchedPack[field]! * scale)
        : round2(searchedPack[field]! * scale);
    }
  }
  // Printed values win beside a needs flag and search only
  // fills a missing printed optional value once.
  const printedWins = kind !== 'voice' && printedPacketComponent(estimate, ingredient);
  const exactName = [candidate.brand, candidate.product_name, candidate.variant].filter(Boolean).join(' ');
  const quantity = amount.servingCount !== undefined && amount.count === undefined
    ? `${amount.servingCount} ${amount.servingCount === 1 ? 'serving' : 'servings'} (${round1(amount.grams)} g)`
    : amount.count === 1 && candidate.pack_weight_g !== undefined && Math.abs(amount.grams - candidate.pack_weight_g) <= 0.11
      ? `1 pack (${candidate.pack_weight_g} g)`
      : amount.count !== undefined && amount.count > 1
        ? `${amount.count} packs (${round1(amount.grams)} g)`
        : amount.count === 0.5
          ? `half pack (${round1(amount.grams)} g)`
          : ingredient.quantity;
  const nextIngredient = printedWins
    ? {
        ...ingredient,
        quantity,
        ...(ingredient.fiber_g === undefined && searched.fiber_g !== undefined ? { fiber_g: searched.fiber_g } : {}),
        ...(ingredient.sugar_g === undefined && searched.sugar_g !== undefined ? { sugar_g: searched.sugar_g } : {}),
      }
    : {
        name: tokenOverlap(ingredient.name, exactName) >= 0.6 ? ingredient.name : exactName,
        quantity,
        source: candidate.source_name,
        estimated_calories: searched.estimated_calories!,
        protein_g: searched.protein_g!,
        carbs_g: searched.carbs_g!,
        fat_g: searched.fat_g!,
        ...(searched.fiber_g !== undefined ? { fiber_g: searched.fiber_g } : {}),
        ...(searched.sugar_g !== undefined ? { sugar_g: searched.sugar_g } : {}),
      };
  const ingredients = estimate.ingredients!.map((item, itemIndex) =>
    itemIndex === index ? nextIngredient : { ...item });
  const identityFilled = (!estimate.brand && Boolean(candidate.brand))
    || (!estimate.product_variant && Boolean(candidate.variant))
    || (estimate.price_inr === undefined && candidate.price_inr !== undefined)
    || (!(estimate.claims?.length) && Boolean(candidate.claims?.length))
    || (!estimate.pack_weight_grams && (candidate.pack_weight_g || 0) > 0);
  const searchFilled = !printedWins || identityFilled
    || (ingredient.fiber_g === undefined && searched.fiber_g !== undefined)
    || (ingredient.sugar_g === undefined && searched.sugar_g !== undefined);
  const badges = new Set<ScanSourceBadge>((estimate.source_badges || []).filter(badge => badge !== 'unknown'
    && (kind !== 'voice' || (badge !== 'front' && badge !== 'back_label'))
    && (searchFilled || !['google_search', 'web_search', 'open_food_facts'].includes(badge))));
  if (searchFilled) badges.add(candidate.source_kind);
  if (printedWins) badges.add('back_label');
  if (kind === 'photo') badges.add('front');
  const base: ScannerEstimate = {
    ...estimate,
    food_type: 'mixed',
    brand: estimate.brand || candidate.brand,
    product_variant: estimate.product_variant || candidate.variant,
    price_inr: estimate.price_inr ?? candidate.price_inr,
    claims: estimate.claims?.length ? estimate.claims : candidate.claims,
    ...(estimate.pack_weight_grams ?? candidate.pack_weight_g ? { pack_weight_grams: estimate.pack_weight_grams ?? candidate.pack_weight_g } : {}),
    ...(candidate.multi_size ? { pack_sizes_g: candidate.candidate_weights_g } : {}),
    ...(candidate.ingredients ? { ingredients_text: candidate.ingredients } : {}),
    ...(candidate.serving_size_g ? { label_serving_grams: candidate.serving_size_g } : {}),
    ...(searchFilled ? {
      source_name: candidate.source_name,
      source_url: candidate.source_url,
      source_confidence: candidate.confidence,
    } : {}),
    confidence: 'medium',
  };
  if (!searchFilled) {
    delete base.source_name;
    delete base.source_url;
    delete base.source_confidence;
  }
  delete base.needs_pack_weight;
  // Ingredient cards carry no sodium or saturated fat, so a searched packet
  // value alone can never prove the whole mixed meal total.
  delete base.sodium_mg;
  delete base.saturated_fat_g;
  delete base.trans_fat_g;
  delete base.added_sugar_g;
  const merged = withMixedIngredientTotals(base, ingredients);
  if (merged.fiber_g === undefined || merged.sugar_g === undefined ||
      merged.sodium_mg === undefined || merged.saturated_fat_g === undefined ||
      merged.trans_fat_g === undefined || merged.added_sugar_g === undefined) badges.add('unknown');
  merged.source_badges = orderedBadges(badges);
  return merged;
}

// The identity rescue placeholder carries one calorie and
// zero macros only so the estimate shape stays valid. Those
// values were never printed on a label. They are never
// printed proof and searched core always replaces them.
export function isIdentityRescuePlaceholder(estimate: ScannerEstimate) {
  if (!estimate || typeof estimate !== 'object') return false;
  if ((estimate as unknown as Record<string, unknown>).identity_rescue_placeholder === true) return true;
  return estimate.needs_pack_weight === true
    && estimate.estimated_calories === 1
    && estimate.protein_g === 0
    && estimate.carbs_g === 0
    && estimate.fat_g === 0
    && estimate.serving_description === '1 pack'
    && estimate.fiber_g === undefined
    && estimate.sugar_g === undefined
    && estimate.sodium_mg === undefined
    && !estimate.source_badges?.includes('back_label')
    && estimate.food_type !== 'back_label';
}

export function mergePacketSearchEstimate(estimate: ScannerEstimate, rawCandidate: PacketSearchCandidate, kind = 'photo'): ScannerEstimate | null {
  if (estimate.food_type === 'home_meal') return null;
  if (isMixedPacketEstimate(estimate, kind)) return mergeMixedPacketComponentEstimate(estimate, rawCandidate, kind);
  if (!packetIdentityMatches(estimate, rawCandidate)) return null;
  const multiSize = rawCandidate.multi_size === true;
  const multiBasisGrams = rawCandidate.serving_size_g || 100;
  const candidate: PacketSearchCandidate & { pack_weight_g: number } = {
    ...rawCandidate,
    pack_weight_g: multiSize ? multiBasisGrams : (rawCandidate.pack_weight_g || multiBasisGrams),
  };
  const searched = searchedPacketNutrition(candidate);
  const rescuePlaceholder = isIdentityRescuePlaceholder(estimate);
  // A needs flag beside printed values asks search to fill
  // missing values only. Printed values and printed pack
  // weight still win and voice words never print a label.
  const printedCore = !rescuePlaceholder && kind !== 'voice' && (
    kind === 'packet' || kind === 'label' || estimate.food_type === 'back_label'
    || Boolean(estimate.source_badges?.includes('back_label'))
  );
  // A known pack weight is identity in every flow, front
  // photo included, not only a printed back label. A searched
  // pack of another weight is another SKU: its whole pack
  // nutrition must never land on the known front weight, and
  // the known weight must never be silently replaced. A
  // rounded front weight beside the precise searched weight
  // of the same SKU stays inside the one percent room.
  if (!multiSize && estimate.pack_weight_grams &&
      Math.abs(estimate.pack_weight_grams - candidate.pack_weight_g) > Math.max(0.11, candidate.pack_weight_g * 0.01)) return null;
  const merged: ScannerEstimate = { ...estimate };
  if (kind === 'voice' && merged.food_type === 'back_label') merged.food_type = 'packet';
  const fields = merged as unknown as Record<string, unknown>;
  const wholeCalories = searched.estimated_calories;
  const close = (value: number, target?: number) => target !== undefined && Math.abs(value - target) <= Math.max(8, target * 0.15);
  // The printed basis is the gram amount whose searched
  // calories match the printed calories. Options are the
  // whole pack and the label serving and the estimate
  // serving and the candidate serving and one hundred
  // grams. A label read per one hundred grams with a one
  // hundred gram serving is a one hundred gram basis even
  // when the searched serving is smaller. Missing values
  // fill at that scale and never at the serving scale
  // beside per one hundred gram macros.
  let printedBasisGrams: number | null = null;
  if (printedCore && wholeCalories !== undefined) {
    const basisOptions = [
      candidate.pack_weight_g,
      estimate.label_serving_grams,
      estimate.serving_grams,
      candidate.serving_size_g,
      100,
    ].filter((grams): grams is number => Number.isFinite(grams) && (grams as number) > 0)
      .filter((grams, index, list) => list.findIndex(other =>
        Math.abs(other - grams) <= Math.max(0.11, grams * 0.01)) === index);
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const grams of basisOptions) {
      const expected = wholeCalories * grams / candidate.pack_weight_g;
      if (!close(estimate.estimated_calories, expected)) continue;
      const diff = Math.abs(estimate.estimated_calories - expected) / Math.max(expected, 1);
      if (diff < bestDiff - 0.001) {
        bestDiff = diff;
        printedBasisGrams = grams;
      }
    }
    if (printedBasisGrams === null && wholeCalories === 0
      && estimate.estimated_calories === 0) {
      // A true zero drink prints zero on every basis. Its
      // basis is the serving it was read on so missing
      // optional values fill at that scale.
      printedBasisGrams = estimate.serving_grams || estimate.label_serving_grams
        || candidate.serving_size_g || candidate.pack_weight_g;
    }
    if (printedBasisGrams === null && wholeCalories > 0
      && estimate.estimated_calories > 0) {
      // Printed per serve core with no serving grams
      // anywhere still names its basis through the core
      // ratios. Calories give the grams and every printed
      // macro must agree at that scale. A core whose
      // macros disagree at that scale stays unproven.
      const derivedGrams = estimate.estimated_calories / wholeCalories
        * candidate.pack_weight_g;
      const macroFields = ['protein_g', 'carbs_g', 'fat_g'] as const;
      const macrosAgree = derivedGrams >= 1
        && derivedGrams <= candidate.pack_weight_g * 1.02
        && macroFields.every(field => {
          const whole = searched[field];
          const printed = estimate[field];
          if (!(whole !== undefined && whole > 0) || !(printed >= 0)) return false;
          const expected = whole * derivedGrams / candidate.pack_weight_g;
          return Math.abs(printed - expected) <= Math.max(0.6, expected * 0.2);
        });
      if (macrosAgree) printedBasisGrams = Math.round(derivedGrams * 10) / 10;
    }
    if (printedBasisGrams === null && kind === 'packet') {
      // The packet flow reads the whole pack so printed
      // values matching no searched basis still stand as
      // whole pack values.
      printedBasisGrams = candidate.pack_weight_g;
    }
    if (printedBasisGrams === null && kind === 'label') {
      // The label flow reads one serving. The estimate
      // serving grams are that basis before any searched
      // serving size.
      printedBasisGrams = estimate.serving_grams || estimate.label_serving_grams
        || candidate.serving_size_g || null;
    }
  }
  const printedWhole = printedCore && printedBasisGrams !== null
    && Math.abs(printedBasisGrams - candidate.pack_weight_g)
      <= Math.max(0.11, candidate.pack_weight_g * 0.01);
  const keepPrinted = printedCore;
  const unprovenPrinted = printedCore && printedBasisGrams === null;
  // Scale for filling a missing printed value from
  // searched whole pack nutrition. Null means the printed
  // basis is unproven so missing values stay unknown
  // instead of mixing bases.
  const fillScale = !keepPrinted ? 1
    : kind === 'packet' && printedBasisGrams !== null ? 1
      : printedBasisGrams !== null ? printedBasisGrams / candidate.pack_weight_g
        : null;
  // A printed optional value copied from another label
  // column is known on its own basis. When it matches the
  // searched value on that other basis and not on the
  // core basis it converts to the core basis by exact
  // scaling. A value matching the core basis is untouched.
  if (keepPrinted && printedBasisGrams !== null) {
    const basisGrams = printedBasisGrams;
    for (const field of ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g']) {
      const printed = fields[field];
      const whole = searched[field] ?? 0;
      if (typeof printed !== 'number' || !(printed > 0) || !(whole > 0)) continue;
      const tolerance = (expected: number) => field === 'sodium_mg'
        ? Math.max(20, expected * 0.1) : Math.max(0.3, expected * 0.15);
      const atBasis = whole * basisGrams / candidate.pack_weight_g;
      if (Math.abs(printed - atBasis) <= tolerance(atBasis)) continue;
      for (const otherGrams of [100, candidate.pack_weight_g, estimate.label_serving_grams, candidate.serving_size_g, estimate.serving_grams]) {
        if (!otherGrams || Math.abs(otherGrams - basisGrams) <= Math.max(0.11, basisGrams * 0.01)) continue;
        const atOther = whole * otherGrams / candidate.pack_weight_g;
        if (Math.abs(printed - atOther) <= tolerance(atOther)) {
          const converted = printed * basisGrams / otherGrams;
          fields[field] = field === 'sodium_mg' ? Math.round(converted) : Math.round(converted * 10) / 10;
          break;
        }
      }
    }
  }
  if (kind === 'packet' && printedCore && printedBasisGrams !== null && !printedWhole) {
    const ratio = candidate.pack_weight_g / printedBasisGrams;
    for (const [, field, , round] of NUTRIENTS) {
      if (typeof fields[field] === 'number') fields[field] = round((fields[field] as number) * ratio);
    }
  }
  let nutritionFilled = false;
  for (const [, field, , round] of NUTRIENTS) {
    if (!keepPrinted) {
      if (searched[field] === undefined) delete fields[field];
      else fields[field] = searched[field];
      nutritionFilled = true;
    } else if (fields[field] === undefined && searched[field] !== undefined && fillScale !== null) {
      fields[field] = fillScale === 1 ? searched[field] : round(searched[field]! * fillScale);
      nutritionFilled = true;
    }
  }
  if (!unprovenPrinted) merged.pack_weight_grams = estimate.pack_weight_grams ?? candidate.pack_weight_g;
  if (keepPrinted && printedBasisGrams !== null && kind === 'label') {
    merged.serving_grams = printedBasisGrams;
    merged.serving_description = `${printedBasisGrams} g`;
    merged.quantity = `${merged.pack_weight_grams} g`;
  } else if (keepPrinted && printedBasisGrams !== null && kind !== 'packet' && !printedWhole) {
    merged.serving_grams = printedBasisGrams;
    // Per serve printed values never sit under a whole
    // pack serving description.
    if (!merged.serving_description || /\bpack\b/i.test(merged.serving_description)) {
      merged.serving_description = `1 serving (${printedBasisGrams} g)`;
    }
  } else if (!keepPrinted || printedWhole || (keepPrinted && kind === 'packet' && printedBasisGrams !== null)) {
    merged.serving_grams = merged.pack_weight_grams;
    merged.quantity = `${merged.pack_weight_grams} g`;
    merged.serving_description = `1 pack (${merged.pack_weight_grams} g)`;
  }
  if (multiSize && !unprovenPrinted) {
    if (estimate.pack_weight_grams) merged.pack_weight_grams = estimate.pack_weight_grams;
    else delete merged.pack_weight_grams;
    merged.pack_sizes_g = rawCandidate.candidate_weights_g;
    if (rawCandidate.ingredients) merged.ingredients_text = rawCandidate.ingredients;
    if (!keepPrinted) {
      merged.serving_grams = multiBasisGrams;
      merged.quantity = `${multiBasisGrams} g`;
      merged.serving_description = `1 serving (${multiBasisGrams} g)`;
    }
  } else if (rawCandidate.ingredients && !unprovenPrinted) {
    merged.ingredients_text = rawCandidate.ingredients;
  }
  // Printed values with an unproven basis keep their own
  // serving text. Only the missing pack weight above may
  // be filled from search.
  if (unprovenPrinted) merged.needs_pack_weight = true;
  else delete merged.needs_pack_weight;
  delete (merged as unknown as Record<string, unknown>).identity_rescue_placeholder;
  delete merged.ingredients;
  delete merged.unknown_nutrients;
  const missingUnknown: Array<'fiber' | 'sugar'> = [
    ...(merged.fiber_g === undefined ? ['fiber' as const] : []),
    ...(merged.sugar_g === undefined ? ['sugar' as const] : []),
  ];
  if (missingUnknown.length) merged.unknown_nutrients = missingUnknown;
  merged.brand = estimate.brand || candidate.brand;
  merged.product_variant = estimate.product_variant || candidate.variant;
  merged.price_inr = estimate.price_inr ?? candidate.price_inr;
  merged.claims = estimate.claims?.length ? estimate.claims : candidate.claims;
  if (estimate.label_serving_grams === undefined && candidate.serving_size_g) {
    merged.label_serving_grams = candidate.serving_size_g;
  }
  const identityFilled = (!estimate.brand && Boolean(candidate.brand))
    || (!estimate.product_variant && Boolean(candidate.variant))
    || (estimate.price_inr === undefined && candidate.price_inr !== undefined)
    || (!(estimate.claims?.length) && Boolean(candidate.claims?.length))
    || (!unprovenPrinted && !estimate.pack_weight_grams && candidate.pack_weight_g > 0);
  const searchFilled = !unprovenPrinted && (nutritionFilled || identityFilled);
  if (searchFilled) {
    merged.source_name = candidate.source_name;
    merged.source_url = candidate.source_url;
    merged.source_confidence = candidate.confidence;
  } else {
    delete merged.source_name;
    delete merged.source_url;
    delete merged.source_confidence;
  }
  const badges = new Set<ScanSourceBadge>((estimate.source_badges || []).filter(badge => badge !== 'unknown'
    && (kind !== 'voice' || (badge !== 'front' && badge !== 'back_label'))
    && (kind !== 'label' || badge !== 'front')
    && (searchFilled || !['google_search', 'web_search', 'open_food_facts'].includes(badge))));
  if (searchFilled) badges.add(candidate.source_kind);
  if (kind === 'photo' && estimate.food_type === 'back_label') badges.add('back_label');
  else if (kind === 'photo') badges.add('front');
  if (kind === 'packet') {
    badges.add('front');
    if (!rescuePlaceholder) badges.add('back_label');
  }
  if (kind === 'label' && !rescuePlaceholder) badges.add('back_label');
  const missingOptional = ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g'].some(field => (merged as unknown as Record<string, unknown>)[field] === undefined);
  if (missingOptional) badges.add('unknown');
  else badges.delete('unknown');
  merged.source_badges = (['front', 'back_label', 'google_search', 'web_search', 'open_food_facts', 'unknown'] as ScanSourceBadge[]).filter(badge => badges.has(badge));
  merged.confidence = searchFilled
    ? (candidate.confidence === 'high' && estimate.confidence !== 'low' ? 'high' : 'medium')
    : unprovenPrinted && estimate.confidence === 'high' ? 'medium' : estimate.confidence;
  return merged;
}

export function packetSearchPrompt(estimate: ScannerEstimate, kind = 'photo') {
  const identity = {
    brand: estimate.brand || null,
    food_name: estimate.food_name,
    variant: estimate.product_variant || null,
    price_inr: estimate.price_inr ?? null,
    claims: estimate.claims || [],
    printed_pack_weight_g: estimate.pack_weight_grams ?? null,
    printed_per_serve_calories: estimate.printed_per_serve_calories ?? null,
  };
  return `Use Google Search to identify one exact packaged food SKU sold in India.
Identity read from the packet photo as JSON data: ${JSON.stringify(identity)}
Search manufacturer pages first, then major Indian retailers such as Blinkit, Zepto, Swiggy Instamart, BigBasket, Amazon India, Flipkart and JioMart. If retailer pages confirm exact identity weight and price but do not print nutrition, use a reliable nutrition database page for the same exact brand product and variant. Open Food Facts is last choice only when no manufacturer retailer or nutrition database source gives exact nutrition. Prefer a retailer or manufacturer page that prints exact nutrition per pack or per serve over rounded per 100 g database values.
For a mixed meal, food_name may also name unpackaged home food. Search only the packaged component identified by brand, product, variant, claims and printed price. Never search or return nutrition for the whole mixed meal.
Match brand, product, variant, claims and printed price exactly. Price is a strong SKU signal. candidate_weights_g must contain exactly one number when exact_match is true. That number is the one weight sold for this exact identity at this exact printed price. Do not list weights for other prices, multipacks, combos, export packs or older listings. Rounded listings such as 56 g and 56.2 g are the same SKU weight and only the precise weight goes in candidate_weights_g. If the same identity and exact price can mean more than one real pack weight, exact_match must be false and candidate_weights_g lists those same price weights. If sources conflict on weight or nutrition, exact_match must be false. Never use a combo pack, multipack, export pack, another flavour, another price or a similar product. Distinct source pack sizes use the multi size rule unless printed weight or printed price selects one size. Hindi MRP words with rupee words name printed price.
Return JSON only with keys exact_match, brand, product_name, variant, price_inr, claims, pack_weight_g, serving_size_g, candidate_weights_g, multi_size, ingredients, nutrition_per_100g, nutrition_per_pack, source_name, source_url, confidence, ambiguity. Copy ingredients exactly from the chosen source when printed. Multi size rule: same brand product variant and claims sold in several pack sizes with the same nutrition per 100 g, serving size and ingredients, and no printed price or weight selecting one size, return exact_match true with multi_size true, candidate_weights_g listing every real size, no pack_weight_g, no price_inr, serving_size_g when printed, full nutrition_per_100g and ingredients. Pack weight unknown must not block exact per 100 g nutrition. Use only sources matching printed claims when an older recipe differs.
nutrition_per_100g and nutrition_per_pack keys are calories_kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, saturated_fat_g, trans_fat_g, added_sugar_g. When the chosen source prints nutrition per pack, copy those exact numbers into nutrition_per_pack. When it prints nutrition per serve and serving size equals pack weight, copy those exact numbers into nutrition_per_pack. Do not convert exact per pack values through rounded per 100 g values. Also fill nutrition_per_100g from the same source when printed, or calculate it from exact per pack values and pack weight.
Copy nutrition only from a reliable source for the exact SKU. Every core nutrition number must be printed in the chosen nutrition source. One source may prove exact identity weight and price while another source proves exact product nutrition. If no source prints core nutrition for the exact product and variant, exact_match must be false. Never use model memory or estimate nutrition from a similar product. Omit unknown nutrients. Never estimate fiber or sodium. Convert salt grams to sodium milligrams only when the source clearly gives salt and no sodium, using sodium mg equals salt g multiplied by 400, and keep confidence medium.
source_url must be copied from a grounded result. Never invent a product path or product id. If only the grounded domain is visible, return that retailer homepage URL and the app will keep the grounded source link. confidence is high only when exact identity, price and weight agree across the source. Use medium when one reliable exact source is clear. Use low or exact_match false when ambiguous.
${kind === 'packet' || kind === 'label' ? 'Printed back label values already read by the app win over search. Search only fills missing values.' : 'The user gave only the front photo. Find the exact SKU weight and full nutrition from search.'}`;
}

// Open Food Facts labels are a controlled vocabulary, not free
// claim text. Only a known label tag becomes a claim, in the
// printed words a front photo would carry. An unknown label,
// an origin label or a certification label stays unknown: it
// never invents a claim, so a printed claim it cannot prove
// keeps the candidate from matching that exact SKU.
const OPEN_FOOD_FACTS_LABEL_CLAIMS = new Map([
  ['no-palm-oil', 'No palm oil'],
  ['palm-oil-free', 'Palm oil free'],
  ['no-added-sugar', 'No added sugar'],
  ['no-added-sugars', 'No added sugar'],
  ['sugar-free', 'Sugar free'],
  ['no-sugar', 'No sugar'],
  ['no-sugars', 'No sugar'],
  ['gluten-free', 'Gluten free'],
  ['no-gluten', 'No gluten'],
  ['no-preservatives', 'No preservatives'],
  ['no-artificial-flavours', 'No artificial flavours'],
  ['no-artificial-flavors', 'No artificial flavors'],
  ['no-artificial-colours', 'No artificial colours'],
  ['no-artificial-colors', 'No artificial colors'],
  ['no-msg', 'No MSG'],
  ['no-trans-fat', 'No trans fat'],
  ['trans-fat-free', 'Trans fat free'],
  ['vegan', 'Vegan'],
  ['vegetarian', 'Vegetarian'],
  ['organic', 'Organic'],
  ['natural', 'Natural'],
  ['all-natural', 'All natural'],
  ['whole-wheat', 'Whole wheat'],
  ['fat-free', 'Fat free'],
  ['no-fat', 'No fat'],
  ['whole-grain', 'Whole grain'],
  ['wholegrain', 'Whole grain'],
  ['high-protein', 'High protein'],
  ['high-proteins', 'High protein'],
  ['source-of-fibre', 'Source of fibre'],
  ['source-of-fiber', 'Source of fiber'],
  ['low-fat', 'Low fat'],
  ['low-sugar', 'Low sugar'],
  ['low-salt', 'Low salt'],
  ['baked-not-fried', 'Baked not fried'],
  ['eggless', 'Eggless'],
  ['egg-free', 'Egg free'],
  ['no-egg', 'No egg'],
  ['no-refined-oil', 'No refined oil'],
  ['refined-oil-free', 'Refined oil free'],
  ['low-carb', 'Low carb'],
  ['multigrain', 'Multigrain'],
  ['multi-grain', 'Multi grain'],
  ['stone-ground', 'Stone ground'],
  ['stoneground', 'Stoneground'],
  ['preservative-free', 'Preservative free'],
  ['pure-veg', 'Pure veg'],
  ['no-onion-no-garlic', 'No onion no garlic'],
  ['no-onion-garlic', 'No onion garlic'],
  ['onion-garlic-free', 'Onion garlic free'],
  ['no-maida', 'No maida'],
  ['maida-free', 'Maida free'],
  ['no-refined-sugar', 'No refined sugar'],
  ['refined-sugar-free', 'Refined sugar free'],
]);

function openFoodFactsClaims(product: Record<string, any>): string[] {
  const claims: string[] = [];
  const add = (claim: string | undefined) => {
    if (claim && !claims.some(entry => canonicalClaim(entry) === canonicalClaim(claim))) {
      claims.push(claim);
    }
  };
  const tags = Array.isArray(product.labels_tags) ? product.labels_tags : [];
  for (const tag of tags) {
    // Tags carry a language prefix, en:no-palm-oil. Only the
    // controlled tag itself maps. Anything else is unknown.
    const key = String(tag || '').toLowerCase().replace(/^[a-z]{2,3}:/, '').trim();
    add(OPEN_FOOD_FACTS_LABEL_CLAIMS.get(key));
  }
  // The human labels string counts only when a whole comma
  // separated label is exactly a controlled claim phrase.
  // Equivalent labels share one canonical claim. The first
  // printed form wins, so no palm oil never becomes palm oil
  // free just because both tags exist in the vocabulary.
  const knownPhrases = new Map();
  for (const claim of OPEN_FOOD_FACTS_LABEL_CLAIMS.values()) {
    const key = canonicalClaim(claim);
    if (!knownPhrases.has(key)) knownPhrases.set(key, claim);
  }
  for (const label of String(product.labels || '').split(',')) {
    add(knownPhrases.get(canonicalClaim(label)));
  }
  return claims;
}

export function openFoodFactsCandidate(product: unknown): PacketSearchCandidate | null {
  if (!product || typeof product !== 'object') return null;
  const input = product as Record<string, any>;
  const nutriments = input.nutriments || {};
  const quantityText = String(input.quantity || (input.product_quantity ? `${input.product_quantity} ${input.product_quantity_unit || 'g'}` : ''));
  // One pack is a single pack. A multipack count over one
  // is ambiguous, and a serving, drained, gross or nutrient
  // weight printed first never becomes the pack weight.
  const countForms = [
    ...quantityText.matchAll(/\b(?:pack|box|set) of (\d+(?:\.\d+)?)\b/gi),
    ...quantityText.matchAll(/\b(\d+(?:\.\d+)?)\s*[- ]?(?:packs?|packets?|pcs|pieces|bars|bottles|cans|pouches|sachets|boxes|tubs|jars|cartons)\b/gi),
  ];
  const timesForms = [...quantityText.matchAll(/(\d+(?:\.\d+)?)\s*(?:kg|grams?|gms?|gm|g|ml|l)?\s*[x×*]\s*(\d+(?:\.\d+)?)/gi)];
  if (countForms.some(match => Number(match[1]) !== 1)
    || timesForms.some(match => Number(match[1]) !== 1 && Number(match[2]) !== 1)) return null;
  // Claim words in the quantity are identity and never a
  // promo. Extra free weight still refuses the listing.
  const promoQuantityText = quantityText.toLowerCase()
    .replace(/\b100\s*(?:%|percent|per cent)\s+(?:whole\s*wheat|whole\s*grain|natural|organic)\b/g, ' ')
    .replace(/\b(?:sugar|gluten|fat|palm oil|preservatives?|maida|egg|trans fat|refined sugar|refined oil|onion garlic)\s*free\b/g, ' ');
  if (/\+|%|\bextra\b|\bfree\b|\bbonus\b|\bbogo\b|\bbuy\b[^.]*\bget\b/.test(promoQuantityText)) return null;
  const weightMatches = [...quantityText.matchAll(/(\d+(?:\.\d+)?)\s*(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|ml|millilitres?|milliliters?|cl|centilitres?|centiliters?|litres?|liters?|l|fluid ounces?|fl\s*oz|ounces?|oz|lbs?|pounds?)\b/gi)];
  const quantityMatch = weightMatches.find(match => {
    // Claim words beside the weight are identity and never
    // a nutrient amount or a promo amount.
    const stripClaims = (text: string) => text
      .replace(/\b100\s*(?:%|percent|per cent)\s+(?:whole\s*wheat|whole\s*grain|natural|organic)\b/g, ' ')
      .replace(/\b(?:sugar|gluten|fat|palm oil|preservatives?|maida|egg|trans fat|refined sugar|refined oil|onion garlic)\s*free\b/g, ' ');
    const before = stripClaims(quantityText.slice(Math.max(0, match.index - 32), match.index).toLowerCase().split(/[,;]/).at(-1) || '');
    const after = stripClaims(quantityText.slice(match.index + match[0].length, match.index + match[0].length + 28).toLowerCase());
    if (/\bnet\s*(?:weight|quantity|wt)?\s*[:\-]?\s*$/.test(before)) return true;
    return !/\b(?:serving|serve|portion|scoop|cup|drained|gross|shipping|package|protein|carbs?|fat|fiber|fibre|sugar|sodium|salt|calories|energy)\b[^.]{0,18}$/.test(before)
      && !/^\s*(?:drained|gross|shipping|serving|serve|portion|scoop|cup|each)\b/.test(after)
      && !/^\s*(?:of\s+)?(?:protein|carbs?|fat|fiber|fibre|sugar|sodium|salt)\b/.test(after);
  }) || weightMatches.find(match =>
    /\bnet\s*(?:weight|quantity|wt)?\s*[:\-]?\s*$/i
      .test(quantityText.slice(Math.max(0, match.index - 32), match.index)));
  const unitFactor = (unit: string) => {
    const key = unit.replace(/\s+/g, ' ');
    return key === 'kg' || key.startsWith('kilogram') || key === 'l' || /^lit/.test(key) ? 1000
      : key === 'cl' || key.startsWith('centilit') ? 10
        : key.startsWith('fluid') || key.startsWith('fl') ? 29.5735295625
          : key === 'oz' || key.startsWith('ounce') ? 28.349523125
            : key.startsWith('lb') || key.startsWith('pound') ? 453.59237 : 1;
  };
  const packWeight = quantityMatch
    ? Number(quantityMatch[1] ?? 0) * unitFactor((quantityMatch[2] ?? '').toLowerCase())
    : undefined;
  // serving_quantity precedence, same as barcode normalize:
  // a structured weight wins over the serving text, a count
  // unit multiplies the per piece weight, and 2 cookies at
  // 15 g each is a 30 g serving. No count means the per
  // piece weight alone stays unknown.
  const servingText = String(input.serving_size || '');
  const servingQuantity = Number(input.serving_quantity);
  const servingUnitKey = String(input.serving_quantity_unit || '').toLowerCase().replace(/[^a-z]/g, '');
  const perPiece = perPieceGrams(servingText);
  const textGrams = servingTextGrams(servingText) ?? undefined;
  const structuredGrams = !(servingQuantity > 0) ? undefined
    : ['g', 'gm', 'gms', 'gram', 'grams', 'gramme', 'grammes', 'ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters'].includes(servingUnitKey) ? servingQuantity
      : ['kg', 'kilogram', 'kilograms', 'kilogramme', 'kilogrammes', 'l', 'litre', 'litres', 'liter', 'liters'].includes(servingUnitKey) ? servingQuantity * 1000
        : ['cl', 'centilitre', 'centilitres', 'centiliter', 'centiliters'].includes(servingUnitKey) ? servingQuantity * 10
          : ['floz', 'fluidounce', 'fluidounces'].includes(servingUnitKey) ? servingQuantity * 29.5735295625
            : ['oz', 'ounce', 'ounces'].includes(servingUnitKey) ? servingQuantity * 28.349523125
              : !servingUnitKey && !(perPiece !== null && textGrams !== undefined
            && (servingQuantity === perPiece
              || Math.abs(servingQuantity * perPiece - textGrams) < 0.01))
            ? servingQuantity : undefined;
  const countGrams = servingQuantity > 0 && perPiece !== null
    && isServingCountUnit(servingUnitKey)
    ? Math.round(servingQuantity * perPiece * 100) / 100 : undefined;
  const servingGrams = structuredGrams ?? countGrams ?? textGrams;
  const sodiumFromSodium = typeof nutriments.sodium_100g === 'number'
    ? nutriments.sodium_100g * 1000 : undefined;
  const sodiumFromSalt = typeof nutriments.salt_100g === 'number'
    ? nutriments.salt_100g * 400 : undefined;
  const sodium = sodiumFromSodium !== undefined && sodiumFromSalt !== undefined
    && Math.abs(sodiumFromSodium - sodiumFromSalt)
      > Math.max(50, Math.max(sodiumFromSodium, sodiumFromSalt) * 0.15)
    ? undefined : sodiumFromSodium ?? sodiumFromSalt;
  const rawBrand = Array.isArray(input.brands) ? String(input.brands[0] || '').replace(/^..:/, '') : String(input.brands || '').split(',')[0];
  const englishBrand = Array.isArray(input.brands_en) ? String(input.brands_en[0] || '') : String(input.brands_en || '').split(',')[0];
  const rawName = String(input.product_name || '');
  const englishName = [input.product_name_en, input.generic_name_en]
    .find(name => typeof name === 'string' && /[a-z]/i.test(name)) || '';
  return cleanPacketSearchCandidate({
    exact_match: true,
    brand: /[a-z]/i.test(rawBrand || '') ? rawBrand : englishBrand || rawBrand,
    product_name: /[a-z]/i.test(rawName) ? rawName : englishName || rawName,
    // No variant field exists on Open Food Facts, so variant
    // stays unknown here and identity must find the printed
    // variant phrase in the product name. Claims come only
    // from the controlled label vocabulary above.
    claims: openFoodFactsClaims(input),
    pack_weight_g: packWeight,
    candidate_weights_g: packWeight ? [packWeight] : [],
    serving_size_g: servingGrams,
    nutrition_per_100g: {
      calories_kcal: nutriments['energy-kcal_100g'],
      protein_g: nutriments.proteins_100g,
      carbs_g: nutriments.carbohydrates_100g,
      fat_g: nutriments.fat_100g,
      fiber_g: nutriments.fiber_100g,
      sugar_g: nutriments.sugars_100g,
      sodium_mg: sodium,
      saturated_fat_g: nutriments['saturated-fat_100g'],
      trans_fat_g: nutriments['trans-fat_100g'],
      added_sugar_g: nutriments['added-sugars_100g'],
    },
    source_name: 'Open Food Facts',
    source_url: input.url || `https://world.openfoodfacts.org/product/${input.code}`,
    confidence: 'medium',
  });
}
