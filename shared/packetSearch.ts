import type { ScanSourceBadge, ScannerEstimate } from './types';
import { parseScannerNumber } from './ingredientEstimate';

export interface PacketSearchCandidate {
  exact_match: true;
  brand: string;
  product_name: string;
  variant?: string;
  price_inr?: number;
  claims: string[];
  pack_weight_g: number;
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
];

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function cleanText(value: unknown, max = 200) {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  return cleaned && cleaned.length <= max ? cleaned : undefined;
}

function cleanNumber(value: unknown, max: number) {
  // Extraction models sometimes return label numbers as grouped
  // strings ("1,200" mg sodium). Parse those instead of dropping the
  // nutrient as unknown; non numeric strings still stay unknown.
  const number = parseScannerNumber(value);
  return Number.isFinite(number) && number >= 0 && number <= max ? number : undefined;
}

export function normalizePacketText(value: unknown) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[!|]/g, 'i')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokens(value: unknown) {
  return new Set(normalizePacketText(value).split(' ').filter(token => token.length > 1));
}

function tokenOverlap(left: unknown, right: unknown) {
  const a = tokens(left);
  const b = tokens(right);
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
    return groundedHost === host || title === normalizePacketText(host) || title.endsWith(` ${normalizePacketText(host)}`);
  });
  if (groundingSources.length && !grounded) return false;
  if (RETAIL_HOSTS.some(retail => host === retail || host.endsWith(`.${retail}`))) return true;
  // Manufacturer route, same as the server: the registrable domain
  // label must be exactly the brand, at least 3 characters. A host
  // that merely contains the brand text, like fakeamul.com or
  // amul.example.com, is not the manufacturer.
  const brandToken = normalizePacketText(candidate.brand).replace(/ /g, '');
  if (brandToken.length < 3) return false;
  return registrableLabel(host).replace(/-/g, '') === brandToken;
}

export function cleanPacketSearchCandidate(value: unknown, groundingSources: Array<{ uri?: string; url?: string; title?: string }> = [], sourceKind: PacketSearchCandidate['source_kind'] = 'google_search'): PacketSearchCandidate | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, any>;
  if (input.exact_match !== true) return null;
  if (!['high', 'medium'].includes(input.confidence)) return null;
  const candidateWeights = Array.isArray(input.candidate_weights_g)
    ? [...new Set(input.candidate_weights_g.map(weight => cleanNumber(weight, 5000)).filter((weight): weight is number => weight !== undefined && weight > 0))]
    : [];
  const brand = cleanText(input.brand, 120);
  const productName = cleanText(input.product_name, 200) || cleanText(input.food_name, 200);
  const variant = cleanText(input.variant, 160);
  const packWeight = cleanNumber(input.pack_weight_g, 5000);
  const servingSize = cleanNumber(input.serving_size_g, 5000);
  const price = cleanNumber(input.price_inr, 100000);
  const sourceName = cleanText(input.source_name, 160);
  const sourceUrl = cleanText(input.source_url, 1000);
  if (!brand || !productName || !packWeight || packWeight <= 0 || !sourceName || !sourceUrl) return null;
  const distinctCandidateWeights = candidateWeights.filter(weight => Math.abs(weight - packWeight) > 0.25);
  if (distinctCandidateWeights.length) return null;
  const nutrition: Record<string, number> = {};
  const per100 = input.nutrition_per_100g && typeof input.nutrition_per_100g === 'object' ? input.nutrition_per_100g : {};
  for (const [key, , max] of NUTRIENTS) {
    const number = cleanNumber(per100[key], max);
    if (number !== undefined) nutrition[key] = number;
  }
  const exactPack: Record<string, number> = {};
  const perPack = input.nutrition_per_pack && typeof input.nutrition_per_pack === 'object' ? input.nutrition_per_pack : {};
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
  const perPackCap = (key: string) => key === 'calories_kcal'
    ? packWeight * 9.5 + 10
    : key === 'sodium_mg'
      ? packWeight * 400
      : packWeight + Math.max(0.5, packWeight * 0.02);
  // Copy guard, same as the server: the same core numbers cannot
  // be both per 100 g and per pack when one of them cannot fit in
  // this pack. That copy proves the source mixed bases, so the
  // whole candidate is rejected instead of trusting either basis.
  const coreKeys = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'];
  const perPackCopiesPer100 = coreKeys.every(key => {
    const rawPack = cleanNumber(perPack[key], Number.POSITIVE_INFINITY);
    const rawPer100 = cleanNumber(per100[key], Number.POSITIVE_INFINITY);
    return rawPack !== undefined && rawPer100 !== undefined && Math.abs(rawPack - rawPer100) <= 0.001;
  }) && coreKeys.some(key => (cleanNumber(perPack[key], Number.POSITIVE_INFINITY) ?? 0) > perPackCap(key));
  if (perPackCopiesPer100) return null;
  for (const [key] of NUTRIENTS) {
    const number = cleanNumber(perPack[key], perPackCap(key));
    if (number !== undefined) exactPack[key] = number;
  }
  // Per-serve numbers copied into nutrition_per_pack must never become a
  // whole pack. Trust per-pack values only when the serving is the pack, or
  // when printed per-100g values prove the same basis.
  let hasExactPackCore = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].every(key => exactPack[key] !== undefined);
  const hasPer100Core = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].every(key => nutrition[key] !== undefined);
  const servingIsPack = servingSize !== undefined && Math.abs(servingSize - packWeight) <= Math.max(0.5, packWeight * 0.02);
  if (hasExactPackCore && !servingIsPack && !hasPer100Core) {
    hasExactPackCore = false;
    for (const key of Object.keys(exactPack)) delete exactPack[key];
  }
  if (hasExactPackCore) {
    for (const [key] of NUTRIENTS) {
      if (exactPack[key] !== undefined) nutrition[key] = exactPack[key]! * 100 / packWeight;
    }
    for (const key of ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g']) {
      const printedPer100 = cleanNumber(per100[key], key === 'calories_kcal' ? 2000 : 100);
      if (printedPer100 === undefined) continue;
      const convertedPer100 = exactPack[key]! * 100 / packWeight;
      const tolerance = key === 'calories_kcal' ? Math.max(25, convertedPer100 * 0.15) : Math.max(2, convertedPer100 * 0.2);
      if (Math.abs(printedPer100 - convertedPer100) > tolerance) return null;
    }
  }
  if (!['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].every(key => nutrition[key] !== undefined)) return null;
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
  for (const key of ['fiber_g', 'sugar_g', 'saturated_fat_g']) {
    if (nutrition[key] !== undefined && nutrition[key]! > 102) {
      delete nutrition[key];
      delete exactPack[key];
    }
  }
  if (nutrition.sodium_mg !== undefined && nutrition.sodium_mg > 40000) {
    delete nutrition.sodium_mg;
    delete exactPack.sodium_mg;
  }
  for (const [key, limit] of [['fiber_g', nutrition.carbs_g], ['sugar_g', nutrition.carbs_g], ['saturated_fat_g', nutrition.fat_g]] as [string, number | undefined][]) {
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
  if (servingSize && servingSize > packWeight + 0.5) return null;
  const candidate: PacketSearchCandidate = {
    exact_match: true,
    brand,
    product_name: productName,
    ...(variant ? { variant } : {}),
    ...(price !== undefined ? { price_inr: price } : {}),
    claims: Array.isArray(input.claims) ? input.claims.map(claim => cleanText(claim, 120)).filter((claim): claim is string => Boolean(claim)).slice(0, 8) : [],
    pack_weight_g: round1(packWeight),
    ...(servingSize ? { serving_size_g: round1(servingSize) } : {}),
    nutrition_per_100g: nutrition,
    ...(hasExactPackCore ? { nutrition_per_pack: exactPack } : {}),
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
    return groundedHost === host || title === normalizePacketText(host) || title.endsWith(` ${normalizePacketText(host)}`);
  });
  const groundedUrl = groundedSource?.uri || groundedSource?.url;
  if (groundedUrl) candidate.source_url = groundedUrl;
  return candidate;
}

export function packetIdentityMatches(estimate: ScannerEstimate, candidate: PacketSearchCandidate) {
  if (!estimate || !candidate) return false;
  const estimateBrand = estimate.brand || '';
  const estimateName = estimate.food_name || '';
  const candidateName = `${candidate.brand} ${candidate.product_name} ${candidate.variant || ''}`;
  const brandMatches = tokenOverlap(estimateBrand, candidate.brand) >= 0.99 ||
    normalizePacketText(estimateName).includes(normalizePacketText(candidate.brand));
  const productMatches = tokenOverlap(estimateName, candidateName) >= 0.6;
  const variantTokens = (value: unknown) => new Set([...tokens(value)].filter(token => !['flavour', 'flavor', 'taste'].includes(token)));
  const estimateVariant = variantTokens(estimate.product_variant);
  const candidateVariant = variantTokens(candidate.variant);
  const variantMatches = !estimate.product_variant ||
    (candidateVariant.size > 0 && estimateVariant.size === candidateVariant.size &&
      [...estimateVariant].every(token => candidateVariant.has(token))) ||
    (!candidate.variant && normalizePacketText(candidateName).includes(normalizePacketText(estimate.product_variant)));
  const priceMatches = estimate.price_inr === undefined ||
    (candidate.price_inr !== undefined && Math.abs(Number(estimate.price_inr) - candidate.price_inr) <= 0.01) ||
    (candidate.price_inr === undefined && candidate.source_kind === 'open_food_facts' && productMatches && tokenOverlap(estimateName, candidateName) >= 0.85);
  const identityEvidence = Boolean(estimate.product_variant || estimate.price_inr !== undefined || candidate.variant || candidate.price_inr !== undefined);
  return brandMatches && productMatches && variantMatches && priceMatches && (identityEvidence || tokenOverlap(estimateName, candidateName) >= 0.85);
}

const BADGE_ORDER: ScanSourceBadge[] = ['front', 'back_label', 'google_search', 'web_search', 'open_food_facts', 'unknown'];
const orderedBadges = (badges: Set<ScanSourceBadge>) => BADGE_ORDER.filter(badge => badges.has(badge));

function searchedPacketNutrition(candidate: PacketSearchCandidate, precise = false): Record<string, number> {
  const scale = candidate.pack_weight_g / 100;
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

export function preserveHomeMealEstimate(estimate: ScannerEstimate): ScannerEstimate {
  const { needs_pack_weight: _needs, pack_weight_grams: _packWeight, source_badges: _badges, ...clean } = estimate;
  const badges = (estimate.source_badges || []).filter(badge =>
    badge !== 'front' && (badge !== 'unknown' || Boolean(estimate.unknown_nutrients?.length)));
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
  const normalizedName = normalizePacketText(name);
  const normalizedBrand = normalizePacketText(brand);
  return Boolean(normalizedBrand && (
    normalizedName === normalizedBrand ||
    normalizedName.startsWith(`${normalizedBrand} `) ||
    normalizedName.includes(` ${normalizedBrand} `) ||
    normalizedName.endsWith(` ${normalizedBrand}`) ||
    tokenOverlap(brand, name) >= 0.99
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
  const proven = estimate.needs_pack_weight !== true && Boolean(estimate.source_badges?.some(badge =>
    badge === 'google_search' || badge === 'web_search' || badge === 'open_food_facts' || badge === 'back_label'));
  const badges = new Set<ScanSourceBadge>((estimate.source_badges || []).filter(badge => badge !== 'unknown'));
  if (kind === 'photo') badges.add('front');
  if (proven) {
    const missingOptional = ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g']
      .some(field => (estimate as unknown as Record<string, unknown>)[field] === undefined);
    if (missingOptional || estimate.unknown_nutrients?.length) badges.add('unknown');
    return { ...estimate, food_type: 'mixed', ingredients, source_badges: orderedBadges(badges) };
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

function packetComponentAmount(quantity: string, candidate: PacketSearchCandidate): { grams: number; count?: number } | null {
  const raw = String(quantity || '').toLowerCase().replace(/,/g, '');
  const packWeight = candidate.pack_weight_g;
  const gramValues = [...raw.matchAll(/(\d+(?:\.\d+)?)\s*(kg|grams?|g)\b/g)]
    .map(match => Number(match[1]) * (match[2] === 'kg' ? 1000 : 1))
    .filter(value => Number.isFinite(value) && value > 0 && value <= 5000);
  const distinctGrams = [...new Set(gramValues.map(value => Math.round(value * 10) / 10))];
  const countWords: Record<string, number> = {
    half: 0.5, aadha: 0.5, aadhi: 0.5, ek: 1, one: 1, do: 2, two: 2,
    teen: 3, three: 3, char: 4, chaar: 4, four: 4, paanch: 5, five: 5,
  };
  const container = raw.match(/\b(\d+(?:\.\d+)?|half|aadha|aadhi|ek|one|do|two|teen|three|char|chaar|four|paanch|five)\s+(?:whole\s+)?(?:packs?|packets?|bars?|pouch(?:es)?|bottles?|cans?)\b/);
  if (container) {
    const count = countWords[container[1]!] ?? Number(container[1]);
    if (!Number.isFinite(count) || count <= 0 || count > 20) return null;
    const wholeGrams = count * packWeight;
    if (distinctGrams.length > 1) return null;
    if (distinctGrams.length === 1) {
      const grams = distinctGrams[0]!;
      if (Math.abs(grams - wholeGrams) <= Math.max(0.6, wholeGrams * 0.02)) return { grams: wholeGrams, count };
      if (count < 1 && grams <= wholeGrams + Math.max(0.6, wholeGrams * 0.02)) return { grams, count };
      if (grams < packWeight && /\b(eaten|consumed|had|ate)\b/.test(raw)) return { grams, count };
      return null;
    }
    return { grams: wholeGrams, count };
  }
  if (/^\s*(?:1\s+|one\s+|ek\s+)?(?:pack|packet|bar|pouch|bottle|can)\s*$/.test(raw)) {
    return { grams: packWeight, count: 1 };
  }
  if (distinctGrams.length === 1) return { grams: distinctGrams[0]! };
  if (distinctGrams.length > 1) return null;
  if (/\b1\s+serving\b/.test(raw) && candidate.serving_size_g) return { grams: candidate.serving_size_g };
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
      Math.abs(estimate.pack_weight_grams - candidate.pack_weight_g) > Math.max(0.11, candidate.pack_weight_g * 0.01)) return null;
  const index = packetComponentIndex(estimate, candidate);
  if (index < 0) return null;
  const ingredient = estimate.ingredients![index]!;
  const amount = packetComponentAmount(ingredient.quantity, candidate);
  if (!amount) return null;
  const searchedPack = searchedPacketNutrition(candidate, true);
  const scale = amount.grams / candidate.pack_weight_g;
  const round2 = (value: number) => Math.round(value * 100) / 100;
  const searched: Record<string, number> = {};
  for (const [, field] of NUTRIENTS) {
    if (searchedPack[field] !== undefined) {
      searched[field] = field === 'estimated_calories' || field === 'sodium_mg'
        ? Math.round(searchedPack[field]! * scale)
        : round2(searchedPack[field]! * scale);
    }
  }
  const printedWins = printedPacketComponent(estimate, ingredient) &&
    estimate.needs_pack_weight !== true && Boolean(estimate.pack_weight_grams);
  const exactName = [candidate.brand, candidate.product_name, candidate.variant].filter(Boolean).join(' ');
  const quantity = amount.count === 1 && Math.abs(amount.grams - candidate.pack_weight_g) <= 0.11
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
  const badges = new Set<ScanSourceBadge>((estimate.source_badges || []).filter(badge => badge !== 'unknown'));
  badges.add(candidate.source_kind);
  if (kind === 'photo') badges.add('front');
  const base: ScannerEstimate = {
    ...estimate,
    food_type: 'mixed',
    brand: estimate.brand || candidate.brand,
    product_variant: estimate.product_variant || candidate.variant,
    price_inr: estimate.price_inr ?? candidate.price_inr,
    claims: estimate.claims?.length ? estimate.claims : candidate.claims,
    pack_weight_grams: candidate.pack_weight_g,
    ...(candidate.serving_size_g ? { label_serving_grams: candidate.serving_size_g } : {}),
    source_name: candidate.source_name,
    source_url: candidate.source_url,
    source_confidence: candidate.confidence,
    confidence: 'medium',
  };
  delete base.needs_pack_weight;
  // Ingredient cards carry no sodium or saturated fat, so a searched packet
  // value alone can never prove the whole mixed meal total.
  delete base.sodium_mg;
  delete base.saturated_fat_g;
  const merged = withMixedIngredientTotals(base, ingredients);
  if (merged.fiber_g === undefined || merged.sugar_g === undefined ||
      merged.sodium_mg === undefined || merged.saturated_fat_g === undefined) badges.add('unknown');
  merged.source_badges = orderedBadges(badges);
  return merged;
}

export function mergePacketSearchEstimate(estimate: ScannerEstimate, candidate: PacketSearchCandidate, kind = 'photo'): ScannerEstimate | null {
  if (estimate.food_type === 'home_meal') return null;
  if (isMixedPacketEstimate(estimate, kind)) return mergeMixedPacketComponentEstimate(estimate, candidate, kind);
  if (!packetIdentityMatches(estimate, candidate)) return null;
  const searched = searchedPacketNutrition(candidate);
  const printedCore = (kind === 'packet' || kind === 'label') && estimate.needs_pack_weight !== true;
  if (printedCore && estimate.pack_weight_grams &&
      Math.abs(estimate.pack_weight_grams - candidate.pack_weight_g) > Math.max(0.11, candidate.pack_weight_g * 0.01)) return null;
  const merged: ScannerEstimate = { ...estimate };
  const fields = merged as unknown as Record<string, unknown>;
  // Printed macros may be per serve while the pack is larger. Never relabel
  // them as a whole pack: prove the basis against the exact searched pack,
  // scale a proven per-serve label to the pack (packet flow), keep a proven
  // per-serve basis (label flow), or let the exact searched values win.
  const serveGrams = estimate.label_serving_grams || candidate.serving_size_g ||
    (estimate.serving_grams && estimate.serving_grams < candidate.pack_weight_g * 0.99 ? estimate.serving_grams : undefined);
  const wholeCalories = searched.estimated_calories;
  const perServeCalories = serveGrams && wholeCalories ? wholeCalories * serveGrams / candidate.pack_weight_g : undefined;
  const close = (value: number, target?: number) => target !== undefined && Math.abs(value - target) <= Math.max(8, target * 0.15);
  const printedPerServe = printedCore && Boolean(serveGrams) && close(estimate.estimated_calories, perServeCalories) &&
    !close(estimate.estimated_calories, wholeCalories);
  const printedWhole = printedCore && (close(estimate.estimated_calories, wholeCalories) ||
    (!perServeCalories && Boolean(estimate.pack_weight_grams)));
  const keepPrinted = printedPerServe || printedWhole;
  if (printedPerServe && kind === 'packet' && serveGrams) {
    const ratio = candidate.pack_weight_g / serveGrams;
    for (const [, field, , round] of NUTRIENTS) {
      if (typeof fields[field] === 'number') fields[field] = round((fields[field] as number) * ratio);
    }
  }
  for (const [, field, , round] of NUTRIENTS) {
    if (!keepPrinted) {
      if (searched[field] === undefined) delete fields[field];
      else fields[field] = searched[field];
    } else if (fields[field] === undefined && searched[field] !== undefined) {
      fields[field] = printedPerServe && kind === 'label' && serveGrams
        ? round(searched[field]! * serveGrams / candidate.pack_weight_g)
        : searched[field];
    }
  }
  merged.pack_weight_grams = candidate.pack_weight_g;
  if (printedPerServe && kind === 'label' && serveGrams) {
    merged.serving_grams = serveGrams;
    merged.serving_description = `${serveGrams} g`;
    merged.quantity = `${candidate.pack_weight_g} g`;
  } else {
    merged.serving_grams = candidate.pack_weight_g;
    merged.quantity = `${candidate.pack_weight_g} g`;
    merged.serving_description = `1 pack (${candidate.pack_weight_g} g)`;
  }
  delete merged.needs_pack_weight;
  delete merged.ingredients;
  delete merged.unknown_nutrients;
  merged.brand = estimate.brand || candidate.brand;
  merged.product_variant = estimate.product_variant || candidate.variant;
  merged.price_inr = estimate.price_inr ?? candidate.price_inr;
  merged.claims = estimate.claims?.length ? estimate.claims : candidate.claims;
  if (candidate.serving_size_g) merged.label_serving_grams = candidate.serving_size_g;
  merged.source_name = candidate.source_name;
  merged.source_url = candidate.source_url;
  merged.source_confidence = candidate.confidence;
  const badges = new Set<ScanSourceBadge>((estimate.source_badges || []).filter(badge => badge !== 'unknown'));
  badges.add(candidate.source_kind);
  if (kind === 'photo') badges.add('front');
  if (kind === 'packet') {
    badges.add('front');
    badges.add('back_label');
  }
  if (kind === 'label') badges.add('back_label');
  const missingOptional = ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g'].some(field => (merged as unknown as Record<string, unknown>)[field] === undefined);
  if (missingOptional) badges.add('unknown');
  else badges.delete('unknown');
  merged.source_badges = (['front', 'back_label', 'google_search', 'web_search', 'open_food_facts', 'unknown'] as ScanSourceBadge[]).filter(badge => badges.has(badge));
  merged.confidence = candidate.confidence === 'high' && estimate.confidence !== 'low' ? 'high' : 'medium';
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
Match brand, product, variant, claims and printed price exactly. Price is a strong SKU signal. candidate_weights_g must contain exactly one number when exact_match is true. That number is the one weight sold for this exact identity at this exact printed price. Do not list weights for other prices, multipacks, combos, export packs or older listings. Rounded listings such as 56 g and 56.2 g are the same SKU weight and only the precise weight goes in candidate_weights_g. If the same identity and exact price can mean more than one real pack weight, exact_match must be false and candidate_weights_g lists those same price weights. If sources conflict on weight or nutrition, exact_match must be false. Never use a combo pack, multipack, export pack, another flavour, another price or a similar product.
Return JSON only with keys exact_match, brand, product_name, variant, price_inr, claims, pack_weight_g, serving_size_g, candidate_weights_g, nutrition_per_100g, nutrition_per_pack, source_name, source_url, confidence, ambiguity.
nutrition_per_100g and nutrition_per_pack keys are calories_kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, saturated_fat_g, trans_fat_g, added_sugar_g. When the chosen source prints nutrition per pack, copy those exact numbers into nutrition_per_pack. When it prints nutrition per serve and serving size equals pack weight, copy those exact numbers into nutrition_per_pack. Do not convert exact per pack values through rounded per 100 g values. Also fill nutrition_per_100g from the same source when printed, or calculate it from exact per pack values and pack weight.
Copy nutrition only from a reliable source for the exact SKU. Every core nutrition number must be printed in the chosen nutrition source. One source may prove exact identity weight and price while another source proves exact product nutrition. If no source prints core nutrition for the exact product and variant, exact_match must be false. Never use model memory or estimate nutrition from a similar product. Omit unknown nutrients. Never estimate fiber or sodium. Convert salt grams to sodium milligrams only when the source clearly gives salt and no sodium, using sodium mg equals salt g multiplied by 400, and keep confidence medium.
source_url must be copied from a grounded result. Never invent a product path or product id. If only the grounded domain is visible, return that retailer homepage URL and the app will keep the grounded source link. confidence is high only when exact identity, price and weight agree across the source. Use medium when one reliable exact source is clear. Use low or exact_match false when ambiguous.
${kind === 'packet' || kind === 'label' ? 'Printed back label values already read by the app win over search. Search only fills missing values.' : 'The user gave only the front photo. Find the exact SKU weight and full nutrition from search.'}`;
}

export function openFoodFactsCandidate(product: unknown): PacketSearchCandidate | null {
  if (!product || typeof product !== 'object') return null;
  const input = product as Record<string, any>;
  const nutriments = input.nutriments || {};
  const quantityText = String(input.quantity || (input.product_quantity ? `${input.product_quantity} ${input.product_quantity_unit || 'g'}` : ''));
  if (/\d\s*x\s*\d/i.test(quantityText)) return null; // multipack: single vs total weight is ambiguous
  const quantityMatch = quantityText.match(/(\d+(?:\.\d+)?)\s*(kg|g)\b/i);
  const packWeight = quantityMatch
    ? Number(quantityMatch[1] ?? 0) * ((quantityMatch[2] ?? "").toLowerCase() === 'kg' ? 1000 : 1)
    : undefined;
  const servingMatch = String(input.serving_size || '').match(/(\d+(?:\.\d+)?)\s*g\b/i);
  const sodium = typeof nutriments.sodium_100g === 'number'
    ? nutriments.sodium_100g * 1000
    : typeof nutriments.salt_100g === 'number' ? nutriments.salt_100g * 400 : undefined;
  return cleanPacketSearchCandidate({
    exact_match: true,
    brand: Array.isArray(input.brands) ? String(input.brands[0] || '').replace(/^..:/, '') : String(input.brands || '').split(',')[0],
    product_name: input.product_name,
    pack_weight_g: packWeight,
    serving_size_g: servingMatch ? Number(servingMatch[1]) : undefined,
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
