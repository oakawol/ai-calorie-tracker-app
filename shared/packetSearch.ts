import type { ScanSourceBadge, ScannerEstimate } from './types';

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
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : undefined;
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
  const brandToken = normalizePacketText(candidate.brand).replace(/ /g, '');
  return Boolean(brandToken && host.replace(/[^a-z0-9]/g, '').includes(brandToken));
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
  if (!['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].every(key => nutrition[key] !== undefined)) return null;
  if (nutrition.fiber_g !== undefined && nutrition.fiber_g > (nutrition.carbs_g ?? 0) + 0.2) return null;
  if (nutrition.sugar_g !== undefined && nutrition.sugar_g > (nutrition.carbs_g ?? 0) + 0.2) return null;
  if (nutrition.saturated_fat_g !== undefined && nutrition.saturated_fat_g > (nutrition.fat_g ?? 0) + 0.2) return null;
  if ((nutrition.calories_kcal ?? 0) > 950) return null;
  if ((nutrition.protein_g ?? 0) + (nutrition.carbs_g ?? 0) + (nutrition.fat_g ?? 0) > 102) return null;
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

export function mergePacketSearchEstimate(estimate: ScannerEstimate, candidate: PacketSearchCandidate, kind = 'photo'): ScannerEstimate | null {
  if (!packetIdentityMatches(estimate, candidate)) return null;
  const scale = candidate.pack_weight_g / 100;
  const searched: Record<string, number> = {};
  for (const [key, field, , round] of NUTRIENTS) {
    const value = candidate.nutrition_per_100g[key];
    if (value !== undefined) searched[field] = round(value * scale);
  }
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
Search manufacturer pages first, then major Indian retailers such as Blinkit, Zepto, Swiggy Instamart, BigBasket, Amazon India, Flipkart and JioMart, then Open Food Facts.
Match brand, product, variant, claims and printed price exactly. Price is a strong SKU signal. candidate_weights_g must contain exactly one number when exact_match is true. That number is the one weight sold for this exact identity at this exact printed price. Do not list weights for other prices, multipacks, combos, export packs or older listings. Rounded listings such as 56 g and 56.2 g are the same SKU weight and only the precise weight goes in candidate_weights_g. If the same identity and exact price can mean more than one real pack weight, exact_match must be false and candidate_weights_g lists those same price weights. If sources conflict on weight or nutrition, exact_match must be false. Never use a combo pack, multipack, export pack, another flavour, another price or a similar product.
Return JSON only with keys exact_match, brand, product_name, variant, price_inr, claims, pack_weight_g, serving_size_g, candidate_weights_g, nutrition_per_100g, source_name, source_url, confidence, ambiguity.
nutrition_per_100g keys are calories_kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, saturated_fat_g, trans_fat_g, added_sugar_g.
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
