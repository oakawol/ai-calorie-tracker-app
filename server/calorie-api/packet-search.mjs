const NUTRIENTS = [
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

function round1(value) {
  return Math.round(value * 10) / 10;
}

function cleanText(value, max = 200) {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  return cleaned && cleaned.length <= max ? cleaned : undefined;
}

function cleanNumber(value, max) {
  // Extraction models sometimes return numbers as strings. Accept a
  // plain numeric string, never a value with units or extra text.
  const number = typeof value === 'number' ? value
    : typeof value === 'string' && /^-?\d+(?:[.,]\d+)?$/.test(value.trim())
      ? Number(value.trim().replace(',', '.'))
      : NaN;
  return Number.isFinite(number) && number >= 0 && number <= max ? number : undefined;
}

export function normalizePacketText(value) {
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
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  // The same possessive read without its apostrophe, Haldirams
  // or Lays, lands on the same canonical token as Haldiram or
  // Lay. A trailing s on a longer token folds the same way on
  // both sides of every comparison.
  return joined.split(' ')
    .filter(token => token && token !== 's')
    .map(token => token.length >= 4 && token.endsWith('s') && !token.endsWith('ss')
      ? token.slice(0, -1)
      : token)
    .join(' ');
}

function canonicalBrandText(value) {
  return normalizePacketText(value).split(' ')
    .map(token => token.length >= 4 && token.endsWith('s') && !token.endsWith('ss')
      ? token.slice(0, -1)
      : token)
    .join(' ');
}

function brandTextIncludes(text, brand) {
  const haystack = canonicalBrandText(text);
  const needle = canonicalBrandText(brand);
  if (!haystack || !needle) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

// Whole phrase match on normalized text. A plain substring let a
// claim match inside a longer word, sugar free inside sugar
// freely, and let a variant match inside another word, classic
// inside classical. The phrase must sit on word boundaries.
export function packetTextIncludes(text, phrase) {
  const haystack = normalizePacketText(text);
  const needle = normalizePacketText(phrase);
  if (!haystack || !needle) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

function tokens(value, canonicalize = normalizePacketText) {
  return new Set(canonicalize(value).split(' ').filter(token => token.length > 1));
}

function tokenOverlap(left, right, canonicalize = normalizePacketText) {
  const a = tokens(left, canonicalize);
  const b = tokens(right, canonicalize);
  if (!a.size || !b.size) return 0;
  let matches = 0;
  for (const token of a) if (b.has(token)) matches += 1;
  return matches / Math.min(a.size, b.size);
}

function sourceHost(value) {
  try {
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

function registrableLabel(host) {
  const labels = host.split('.').filter(Boolean);
  if (labels.length < 2) return labels[0] || '';
  const suffix = labels.slice(-2).join('.');
  if (['co.in', 'com.in', 'org.in', 'net.in', 'ac.in', 'gov.in', 'co.uk', 'com.au'].includes(suffix)) {
    return labels.at(-3) || '';
  }
  return labels.at(-2) || '';
}

function reliableSource(candidate, groundingSources = []) {
  const host = sourceHost(candidate.source_url);
  if (!host) return false;
  const grounded = groundingSources.some(source => {
    const groundedHost = sourceHost(source?.uri || source?.url);
    const title = normalizePacketText(source?.title);
    return groundedHost === host || title === normalizePacketText(host);
  });
  if (groundingSources.length && !grounded) return false;
  if (RETAIL_HOSTS.some(retail => host === retail || host.endsWith(`.${retail}`))) return true;
  // Manufacturer route: the registrable domain label must be exactly
  // the brand, at least 3 characters. A host that merely contains the
  // brand text, like fakeamul.com or amul.example.com, is not the
  // manufacturer. Subdomains of the real brand domain still count.
  const brandToken = canonicalBrandText(candidate.brand).replace(/ /g, '');
  if (brandToken.length < 3) return false;
  // The domain carries the possessive form, haldirams.com for the
  // logo Haldiram's. Fold the label through the same canonical
  // form as the brand so both spellings name one manufacturer.
  const hostToken = canonicalBrandText(registrableLabel(host).replace(/-/g, '')).replace(/ /g, '');
  return hostToken === brandToken;
}

export function cleanPacketSearchCandidate(value, groundingSources = [], sourceKind = 'google_search') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (value.exact_match !== true) return null;
  if (!['high', 'medium'].includes(value.confidence)) return null;
  // Exact match means exactly one candidate weight. A list
  // naming two weights, even a rounded 56 beside a precise
  // 56.2, or an empty list is ambiguous and never exact. The
  // field may only be absent on an internal candidate whose
  // one weight is pack_weight_g itself, Open Food Facts.
  if (value.candidate_weights_g !== undefined
    && (!Array.isArray(value.candidate_weights_g) || value.candidate_weights_g.length !== 1)) return null;
  const candidateWeights = Array.isArray(value.candidate_weights_g)
    ? value.candidate_weights_g.map(weight => cleanNumber(weight, 5000)).filter(weight => weight > 0)
    : [];
  if (value.candidate_weights_g !== undefined && candidateWeights.length !== 1) return null;
  const brand = cleanText(value.brand, 120);
  const productName = cleanText(value.product_name, 200) || cleanText(value.food_name, 200);
  const variant = cleanText(value.variant, 160);
  const packWeight = cleanNumber(value.pack_weight_g, 5000);
  const servingSize = cleanNumber(value.serving_size_g, 5000);
  // A zero price is a missing price, never a printed price.
  const rawPrice = cleanNumber(value.price_inr, 100000);
  const price = rawPrice > 0 ? rawPrice : undefined;
  const sourceName = cleanText(value.source_name, 160);
  const sourceUrl = cleanText(value.source_url, 1000);
  if (!brand || !productName || !packWeight || packWeight <= 0 || !sourceName || !sourceUrl) return null;
  const distinctCandidateWeights = candidateWeights.filter(weight => Math.abs(weight - packWeight) > 0.11);
  if (distinctCandidateWeights.length) return null;
  const nutrition = {};
  const per100 = value.nutrition_per_100g && typeof value.nutrition_per_100g === 'object' ? value.nutrition_per_100g : {};
  for (const [key, , max] of NUTRIENTS) {
    const number = cleanNumber(per100[key], max);
    if (number !== undefined) nutrition[key] = number;
  }
  const exactPack = {};
  const perPack = value.nutrition_per_pack && typeof value.nutrition_per_pack === 'object' ? value.nutrition_per_pack : {};
  // Per pack caps are separate from per 100 g caps. A one kilogram pack
  // can honestly hold more than one hundred grams of protein or two
  // thousand kilocalories. Each per pack value is capped by the pack
  // weight itself, then the converted per 100 g values are validated
  // below with the usual per 100 g physical limits. A value over its
  // cap is dropped: an optional nutrient stays unknown, and a core
  // value over its cap means the exact per pack block cannot be
  // trusted, so sound printed per 100 g values are used instead.
  // Calories scale with pack weight with no flat ceiling: an
  // honest 5 kg pack can hold far past 20000 kcal. Sodium scales
  // at 400 mg per gram, the same 40000 mg per 100 g cap the
  // per 100 g block uses, so a converted sodium value can never
  // pass a cap the printed per 100 g value would have failed.
  const perPackCap = key => key === 'calories_kcal'
    ? packWeight * 9.5 + 10
    : key === 'sodium_mg'
      ? packWeight * 400
      : packWeight + Math.max(0.5, packWeight * 0.02);
  // The same core numbers cannot be both per 100 g and per pack when
  // one of them cannot fit in this pack. That copy proves the source
  // mixed bases, so the whole candidate is rejected instead of
  // trusting either basis.
  const coreKeys = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'];
  const perPackCopiesPer100 = coreKeys.every(key => {
    const rawPack = cleanNumber(perPack[key], Number.POSITIVE_INFINITY);
    const rawPer100 = cleanNumber(per100[key], Number.POSITIVE_INFINITY);
    return rawPack !== undefined && rawPer100 !== undefined && Math.abs(rawPack - rawPer100) <= 0.001;
  }) && coreKeys.some(key => cleanNumber(perPack[key], Number.POSITIVE_INFINITY) > perPackCap(key));
  if (perPackCopiesPer100) return null;
  const optionalKeys = NUTRIENTS.map(([key]) => key).filter(key => !coreKeys.includes(key));
  const optionalPerPack = optionalKeys
    .map(key => cleanNumber(perPack[key], perPackCap(key)))
    .filter(number => number !== undefined);
  // An all zero optional per pack block is a placeholder and
  // never erases known per 100 g values. A printed zero beside
  // other exact optional values, 0 g trans fat on the pack, is
  // exact nutrition and stays known, over a rounded per 100 g
  // database value too.
  const optionalPlaceholderBlock = optionalPerPack.length > 1
    && optionalPerPack.every(number => number === 0);
  for (const [key] of NUTRIENTS) {
    const number = cleanNumber(perPack[key], perPackCap(key));
    if (number === undefined) continue;
    if (number === 0
      && cleanNumber(per100[key], Number.POSITIVE_INFINITY) !== 0
      && (coreKeys.includes(key) || optionalPlaceholderBlock)) continue;
    exactPack[key] = number;
  }
  let hasExactPackCore = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].every(key => exactPack[key] !== undefined);
  // Per-serve numbers copied into nutrition_per_pack must never become a
  // whole pack. Trust per-pack values only when the serving is the pack, or
  // when printed per-100g values prove the same basis (checked below).
  const hasPer100Core = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].every(key => nutrition[key] !== undefined);
  const servingIsPack = servingSize !== undefined && Math.abs(servingSize - packWeight) <= Math.max(0.5, packWeight * 0.02);
  if (hasExactPackCore && !servingIsPack && !hasPer100Core) {
    hasExactPackCore = false;
    for (const key of Object.keys(exactPack)) delete exactPack[key];
  }
  // Exact per pack optional values keep their printed basis even
  // when the core came from per 100 g. Core exact values without
  // a proven whole pack basis never ride along.
  if (!hasExactPackCore && hasPer100Core) {
    for (const key of coreKeys) delete exactPack[key];
  }
  if (packWeight > 0) {
    for (const [key] of NUTRIENTS) {
      if (exactPack[key] !== undefined && (hasExactPackCore || !coreKeys.includes(key))) {
        nutrition[key] = exactPack[key] * 100 / packWeight;
      }
    }
  }
  if (!['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].every(key => nutrition[key] !== undefined)) return null;
  // An all zero core is a placeholder block, not exact nutrition.
  if (nutrition.calories_kcal === 0 && nutrition.protein_g === 0
    && nutrition.carbs_g === 0 && nutrition.fat_g === 0) return null;
  if (nutrition.calories_kcal > 950) return null;
  if (nutrition.protein_g + nutrition.carbs_g + nutrition.fat_g > 102) return null;
  // Converted per 100 g values must fit one hundred grams on their own
  // basis, with the same small rounding room as the physical check.
  // An impossible core value rejects the candidate. An impossible
  // optional value is dropped as unknown and never rejects an
  // otherwise exact core candidate.
  for (const key of ['protein_g', 'carbs_g', 'fat_g']) {
    if (nutrition[key] > 102) return null;
  }
  for (const key of ['fiber_g', 'sugar_g', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g']) {
    if (nutrition[key] !== undefined && nutrition[key] > 102) {
      delete nutrition[key];
      delete exactPack[key];
    }
  }
  if (nutrition.sodium_mg !== undefined && nutrition.sodium_mg > 40000) {
    delete nutrition.sodium_mg;
    delete exactPack.sodium_mg;
  }
  const atwater = nutrition.protein_g * 4 + nutrition.carbs_g * 4 + nutrition.fat_g * 9;
  if (atwater > 50 && Math.abs(atwater - nutrition.calories_kcal) / Math.max(atwater, nutrition.calories_kcal) > 0.35) return null;
  if (servingSize && servingSize > packWeight + 0.5) return null;
  if (hasExactPackCore) {
    for (const key of ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g']) {
      const printedPer100 = cleanNumber(per100[key], key === 'calories_kcal' ? 2000 : 100);
      if (printedPer100 === undefined) continue;
      const convertedPer100 = exactPack[key] * 100 / packWeight;
      const tolerance = key === 'calories_kcal' ? Math.max(25, convertedPer100 * 0.15) : Math.max(2, convertedPer100 * 0.2);
      if (Math.abs(printedPer100 - convertedPer100) > tolerance) return null;
    }
  }
  // An impossible optional nutrient is dropped as unknown. It never
  // rejects an otherwise exact core candidate and never survives.
  // Individual impossibility drops first, so a sound fiber value
  // survives an impossible sugar value. Only then does the
  // fiber plus sugar past total carbs check drop both, and the
  // exact core candidate still stands.
  for (const [key, limit] of [['fiber_g', nutrition.carbs_g], ['sugar_g', nutrition.carbs_g], ['saturated_fat_g', nutrition.fat_g], ['trans_fat_g', nutrition.fat_g], ['added_sugar_g', nutrition.sugar_g ?? nutrition.carbs_g]]) {
    if (nutrition[key] !== undefined && nutrition[key] > limit + 0.2) {
      delete nutrition[key];
      delete exactPack[key];
    }
  }
  if (nutrition.fiber_g !== undefined && nutrition.sugar_g !== undefined
    && nutrition.fiber_g + nutrition.sugar_g > nutrition.carbs_g + 0.2) {
    delete nutrition.fiber_g;
    delete exactPack.fiber_g;
    delete nutrition.sugar_g;
    delete exactPack.sugar_g;
  }
  // Saturated and trans are both parts of total fat. Together
  // past total fat, at least one is wrong and neither can be
  // trusted, so both stay unknown.
  if (nutrition.saturated_fat_g !== undefined && nutrition.trans_fat_g !== undefined
    && nutrition.saturated_fat_g + nutrition.trans_fat_g > nutrition.fat_g + 0.2) {
    delete nutrition.saturated_fat_g;
    delete exactPack.saturated_fat_g;
    delete nutrition.trans_fat_g;
    delete exactPack.trans_fat_g;
  }
  const candidate = {
    exact_match: true,
    brand,
    product_name: productName,
    ...(variant ? { variant } : {}),
    ...(price !== undefined ? { price_inr: price } : {}),
    claims: Array.isArray(value.claims) ? value.claims.map(claim => cleanText(claim, 120)).filter(Boolean).slice(0, 8) : [],
    pack_weight_g: round1(packWeight),
    ...(servingSize ? { serving_size_g: round1(servingSize) } : {}),
    nutrition_per_100g: nutrition,
    ...(Object.keys(exactPack).length ? { nutrition_per_pack: exactPack } : {}),
    source_name: sourceName,
    source_url: sourceUrl,
    source_kind: sourceHost(sourceUrl)?.includes('openfoodfacts.org') ? 'open_food_facts' : sourceKind,
    confidence: value.confidence,
  };
  if (!reliableSource(candidate, groundingSources)) return null;
  const groundedSource = groundingSources.find(source => {
    const host = sourceHost(candidate.source_url);
    const groundedHost = sourceHost(source?.uri || source?.url);
    const title = normalizePacketText(source?.title);
    return groundedHost === host || title === normalizePacketText(host);
  });
  if (groundedSource?.uri || groundedSource?.url) candidate.source_url = groundedSource.uri || groundedSource.url;
  return candidate;
}

function evidenceNumbers(item) {
  const text = `${item?.title || ''} ${item?.snippet || ''}`.replace(/,/g, '');
  return [...text.matchAll(/(?<![\d.])\d+(?:\.\d+)?(?!\d)(?!\.\d)/g)].map(match => Number(match[0]));
}

function hasEvidenceNumber(numbers, value, tolerance) {
  return typeof value === 'number' && Number.isFinite(value) &&
    numbers.some(number => Math.abs(number - value) <= tolerance);
}

const OPTIONAL_EVIDENCE_LABELS = {
  fiber_g: ['dietary fiber', 'dietary fibre', 'fiber', 'fibre'],
  sugar_g: ['total sugars', 'total sugar', 'sugars', 'sugar'],
  sodium_mg: ['sodium'],
  saturated_fat_g: ['saturated fat', 'saturated fatty acids', 'saturates'],
  trans_fat_g: ['trans fat', 'trans fatty acids', 'transfat'],
  added_sugar_g: ['added sugars', 'added sugar'],
};
// An optional value is proven only beside its own printed label.
// The same number elsewhere, a price, a weight or another
// nutrient, is a coincidence and proves nothing.
function labeledOptionalEvidence(item, key, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  const text = ` ${String(item?.title || '')} ${String(item?.snippet || '')} `
    .toLowerCase().replace(/,/g, '');
  const tolerance = nutrientEvidenceTolerance(key, value);
  for (const label of OPTIONAL_EVIDENCE_LABELS[key] || []) {
    let index = text.indexOf(label);
    while (index >= 0) {
      // Total sugar never proves added sugar and added sugar
      // never proves total sugar.
      const beforeLabel = text.slice(Math.max(0, index - 12), index);
      const wrongSugar = key === 'sugar_g' && /added\s*$/.test(beforeLabel);
      if (!wrongSugar) {
        const after = text.slice(index + label.length, index + label.length + 28);
        const before = text.slice(Math.max(0, index - 24), index);
        const numbers = [
          ...[...after.matchAll(/(?<![\d.])\d+(?:\.\d+)?(?![\d.])/g)].slice(0, 1).map(match => Number(match[0])),
          ...[...before.matchAll(/(?<![\d.])\d+(?:\.\d+)?\s*(?:g|mg)?\s*$/g)].map(match => Number.parseFloat(match[0])),
        ];
        if (numbers.some(number => Math.abs(number - value) <= tolerance)) return true;
      }
      index = text.indexOf(label, index + label.length);
    }
  }
  return false;
}

function nutrientEvidenceTolerance(key, value) {
  if (key === 'calories_kcal') return Math.max(1, value * 0.01);
  if (key === 'sodium_mg') return Math.max(2, value * 0.02);
  return Math.max(0.11, value * 0.02);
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
  'added sugar', 'added salt', 'added flavoring', 'added coloring',
  'palm oil', 'tran fat',
  'artificial flavoring', 'artificial coloring',
  'artificial flavor', 'artificial color', 'artificial preservative',
  'flavoring', 'coloring',
  'sugar', 'gluten', 'preservative', 'cholesterol', 'lactose',
  'dairy', 'caffeine', 'salt', 'sodium', 'msg', 'nut', 'soy', 'egg',
];
export function canonicalPacketClaim(claim) {
  let text = normalizePacketText(claim)
    .replace(/^made with /, '')
    .replace(/\bflavouring\b/g, 'flavoring')
    .replace(/\bcolouring\b/g, 'coloring')
    .replace(/\bflavours?\b/g, 'flavor')
    .replace(/\bcolours?\b/g, 'color')
    .replace(/\bfibres?\b/g, 'fiber')
    .replace(/\bwholegrain\b/g, 'whole grain')
    .replace(/\bbaked instead of fried\b/g, 'baked not fried')
    .replace(/\b(?:high|rich) in (protein|fiber)\b/g, 'high $1')
    .replace(/\blow in (fat|sugar|salt|sodium)\b/g, 'low $1')
    .replace(/\bgood source of (protein|fiber)\b/g, 'source of $1')
    // Claim plurals fold, no preservatives beside no
    // preservative. This is claim text only, never variant.
    .split(' ')
    .map(token => token.length >= 4 && token.endsWith('s') && !token.endsWith('ss')
      ? token.slice(0, -1)
      : token)
    .join(' ');
  for (const subject of CLAIM_FREE_SUBJECTS) {
    const escaped = subject.replace(/ /g, '\\s+');
    text = text
      .replace(new RegExp(`\\b${escaped} free\\b`, 'g'), `no ${subject}`)
      // 0 g trans fat, without any added sugar and made without
      // artificial flavouring are the same no claim.
      .replace(new RegExp(`\\b(?:made )?(?:free from|without|zero|0|contains no|with no)(?: any)?(?: g| gram| mg)? ${escaped}\\b`, 'g'), `no ${subject}`)
      .replace(new RegExp(`\\b0(?:g|mg) ${escaped}\\b`, 'g'), `no ${subject}`);
  }
  // No sugar added is the no added sugar claim. The same word
  // order for any subject is no added that subject, never the
  // stronger no subject claim.
  text = text.replace(/\bno (added sugar|sugar|added salt|salt|preservative|msg) added\b/g,
    (match, subject) => subject.startsWith('added ') ? `no ${subject}` : `no added ${subject}`);
  return text.replace(/\s+/g, ' ').trim();
}
function canonicalClaim(claim) {
  return canonicalPacketClaim(claim);
}

const CLAIM_NEGATIONS = new Set(['not', 'never', 'no', 'without', 'non']);

// A claim phrase inside running text counts only on word
// boundaries and only when the text does not negate it. Sugar
// free inside sugar freely is another word, and not sugar free
// or no added sugar in front of a wanted added sugar claim is
// the opposite claim, never proof of it.
function claimPhraseInText(text, claim) {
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

function claimsMatch(estimateClaims, candidateClaims, candidateText = '') {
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

function itemIdentityMatches(value, item, estimate = null) {
  const text = normalizePacketText(`${item?.title || ''} ${item?.snippet || ''}`);
  const brand = normalizePacketText(value.brand || estimate?.brand);
  const product = normalizePacketText(value.product_name || value.food_name || estimate?.food_name);
  const variant = normalizePacketText(value.variant || estimate?.product_variant);
  const brandMatches = !brand || brandTextIncludes(text, brand) || tokenOverlap(brand, text, canonicalBrandText) >= 0.99;
  const productMatches = !product || tokenOverlap(product, text) >= 0.6;
  const variantMatches = !variant || packetTextIncludes(text, variant) || tokenOverlap(variant, text) >= 0.99;
  const claimMatches = claimsMatch(estimate?.claims, value.claims, text);
  return brandMatches && productMatches && variantMatches && claimMatches;
}

export function packetCandidateWithSourceEvidence(value, items = [], estimate = null) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !items.length) return null;
  const per100 = value.nutrition_per_100g && typeof value.nutrition_per_100g === 'object' ? value.nutrition_per_100g : {};
  const perPack = value.nutrition_per_pack && typeof value.nutrition_per_pack === 'object' ? value.nutrition_per_pack : {};
  const identityItems = items.filter(item => {
    if (!itemIdentityMatches(value, item, estimate)) return false;
    const numbers = evidenceNumbers(item);
    return hasEvidenceNumber(numbers, value.pack_weight_g, 0.11) &&
      (value.price_inr === undefined || hasEvidenceNumber(numbers, value.price_inr, 0.01));
  });
  if (!identityItems.length) return null;
  const sourceHostValue = sourceHost(value.source_url);
  const nutritionItems = [...items].sort((a, b) => {
    const aPreferred = a.link === value.source_url || (sourceHostValue && sourceHost(a.link) === sourceHostValue) ? 0 : 1;
    const bPreferred = b.link === value.source_url || (sourceHostValue && sourceHost(b.link) === sourceHostValue) ? 0 : 1;
    return aPreferred - bPreferred;
  });
  for (const item of nutritionItems) {
    if (!itemIdentityMatches(value, item, estimate)) continue;
    const numbers = evidenceNumbers(item);
    // One basis must prove every core number in this source. Mixing a
    // per-serve calorie with per-100g macros is not evidence for either.
    const basis = ['per100', 'perPack'].find(name => {
      const source = name === 'per100' ? per100 : perPack;
      return ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].every(key =>
        hasEvidenceNumber(numbers, source[key], nutrientEvidenceTolerance(key, source[key] || 0)));
    });
    if (!basis) continue;
    const supported = structuredClone(value);
    for (const key of ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g']) {
      const source = basis === 'per100' ? per100 : perPack;
      const optionalSupported = labeledOptionalEvidence(item, key, source[key]);
      if (!optionalSupported) {
        if (supported.nutrition_per_100g) delete supported.nutrition_per_100g[key];
        if (supported.nutrition_per_pack) delete supported.nutrition_per_pack[key];
      }
    }
    supported.source_url = item.link;
    if (!identityItems.includes(item)) supported.source_name = sourceHost(item.link) || supported.source_name;
    return supported;
  }
  return null;
}

export function packetIdentityMatches(estimate, candidate) {
  if (!estimate || !candidate) return false;
  const estimateBrand = estimate.brand || '';
  const estimateName = estimate.food_name || '';
  const candidateName = `${candidate.brand} ${candidate.product_name} ${candidate.variant || ''}`;
  const brandMatches = tokenOverlap(estimateBrand, candidate.brand, canonicalBrandText) >= 0.99 ||
    brandTextIncludes(estimateName, candidate.brand);
  const productMatches = tokenOverlap(estimateName, candidateName) >= 0.6;
  const variantTokens = (value) => new Set([...tokens(value)].filter(token => !['flavour', 'flavor', 'taste'].includes(token)));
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
    (candidate.price_inr === undefined && candidate.source_kind === 'open_food_facts' && productMatches && tokenOverlap(estimateName, candidateName) >= 0.85);
  const identityEvidence = Boolean(estimate.product_variant || estimate.price_inr !== undefined || candidate.variant || candidate.price_inr !== undefined);
  const claimMatches = claimsMatch(estimate.claims, candidate.claims, candidateName);
  return brandMatches && productMatches && variantMatches && priceMatches && claimMatches
    && (identityEvidence || tokenOverlap(estimateName, candidateName) >= 0.85);
}

const BADGE_ORDER = ['front', 'back_label', 'google_search', 'web_search', 'open_food_facts', 'unknown'];
const orderedBadges = (badges) => BADGE_ORDER.filter(badge => badges.has(badge));

function searchedPacketNutrition(candidate, precise = false) {
  const scale = candidate.pack_weight_g / 100;
  const searched = {};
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
export function isMixedPacketEstimate(estimate, kind = 'photo') {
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
export function isBrandedPacketEstimate(estimate) {
  if (!estimate) return false;
  return Boolean(
    estimate.brand || estimate.product_variant || estimate.needs_pack_weight === true
    || estimate.price_inr !== undefined || estimate.claims?.length
    || estimate.pack_weight_grams || estimate.food_type === 'packet'
    || estimate.food_type === 'back_label' || estimate.food_type === 'mixed',
  );
}

export function preserveHomeMealEstimate(estimate) {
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

function withMixedIngredientTotals(estimate, ingredients) {
  const sum = key =>
    ingredients.reduce((total, item) => total + (item[key] ?? 0), 0);
  const unknown = [
    ...(ingredients.some(item => item.fiber_g === undefined) ? ['fiber'] : []),
    ...(ingredients.some(item => item.sugar_g === undefined) ? ['sugar'] : []),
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

function ingredientMatchesBrand(name, brand) {
  if (!brand) return false;
  return Boolean(canonicalBrandText(brand) && (
    brandTextIncludes(name, brand) ||
    tokenOverlap(brand, name, canonicalBrandText) >= 0.99
  ));
}

function packetComponentIndex(estimate, candidate) {
  const ingredients = estimate.ingredients || [];
  const brand = candidate?.brand || estimate.brand;
  const brandMatches = ingredients
    .map((item, index) => ingredientMatchesBrand(item.name, brand) ? index : -1)
    .filter(index => index >= 0);
  if (!candidate) return brandMatches.length === 1 ? brandMatches[0] : -1;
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
  if (brandMatches.length === 1) return brandMatches[0];
  if (identityMatches.length === 1 && brandMatches.includes(identityMatches[0])) return identityMatches[0];
  return -1;
}

function printedPacketComponent(estimate, ingredient) {
  void ingredient;
  return Boolean(estimate.source_badges?.includes('back_label'));
}

/**
 * Keep the whole mixed meal when the packet part cannot be proven. Only the
 * identifiable packet ingredient loses invented fiber and sugar. Serving,
 * home ingredients and core totals stay exactly as estimated.
 */
export function preserveMixedPacketEstimate(estimate, kind = 'photo') {
  const ingredients = (estimate.ingredients || []).map(item => ({ ...item }));
  const proven = estimate.needs_pack_weight !== true && Boolean(estimate.source_badges?.some(badge =>
    badge === 'google_search' || badge === 'web_search' || badge === 'open_food_facts' || badge === 'back_label'));
  const badges = new Set((estimate.source_badges || []).filter(badge => badge !== 'unknown' && (kind !== 'voice' || (badge !== 'front' && badge !== 'back_label'))));
  if (kind === 'photo') badges.add('front');
  if (proven) {
    const missingOptional = ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g']
      .some(field => estimate[field] === undefined);
    if (missingOptional || estimate.unknown_nutrients?.length) badges.add('unknown');
    return { ...estimate, food_type: 'mixed', ingredients, source_badges: orderedBadges(badges) };
  }
  badges.add('unknown');
  const index = packetComponentIndex(estimate);
  const base = {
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

function packetComponentAmount(quantity, candidate) {
  const raw = String(quantity || '').toLowerCase().replace(/,/g, '');
  const packWeight = candidate.pack_weight_g;
  const gramValues = [...raw.matchAll(/(\d+(?:\.\d+)?)\s*(kg|grams?|g)\b/g)]
    .map(match => Number(match[1]) * (match[2] === 'kg' ? 1000 : 1))
    .filter(value => Number.isFinite(value) && value > 0 && value <= 5000);
  const distinctGrams = [...new Set(gramValues.map(value => Math.round(value * 10) / 10))];
  const countWords = {
    half: 0.5, aadha: 0.5, aadhi: 0.5, ek: 1, one: 1, do: 2, two: 2,
    teen: 3, three: 3, char: 4, chaar: 4, four: 4, paanch: 5, five: 5,
  };
  const container = raw.match(/\b(\d+(?:\.\d+)?|half|aadha|aadhi|ek|one|do|two|teen|three|char|chaar|four|paanch|five)\s+(?:whole\s+)?(?:packs?|packets?|bars?|pouch(?:es)?|bottles?|cans?)\b/);
  if (container) {
    const count = countWords[container[1]] ?? Number(container[1]);
    if (!Number.isFinite(count) || count <= 0 || count > 20) return null;
    const wholeGrams = count * packWeight;
    if (distinctGrams.length > 1) return null;
    if (distinctGrams.length === 1) {
      const grams = distinctGrams[0];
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
  if (distinctGrams.length === 1) return { grams: distinctGrams[0] };
  if (distinctGrams.length > 1) return null;
  if (/\b1\s+serving\b/.test(raw) && candidate.serving_size_g) return { grams: candidate.serving_size_g };
  return null;
}

/**
 * Merge exact search into the packet ingredient only. Returns null when the
 * component or the amount eaten cannot be identified safely, so the caller
 * preserves the mixed meal with needs_pack_weight instead of guessing.
 */
export function mergeMixedPacketComponentEstimate(estimate, candidate, kind = 'photo') {
  if (!isMixedPacketEstimate(estimate, kind) || (estimate.ingredients?.length ?? 0) < 2) return null;
  if (estimate.pack_weight_grams &&
      Math.abs(estimate.pack_weight_grams - candidate.pack_weight_g) > Math.max(0.11, candidate.pack_weight_g * 0.01)) return null;
  const index = packetComponentIndex(estimate, candidate);
  if (index < 0) return null;
  const ingredient = estimate.ingredients[index];
  const amount = packetComponentAmount(ingredient.quantity, candidate);
  if (!amount) return null;
  const searchedPack = searchedPacketNutrition(candidate, true);
  const scale = amount.grams / candidate.pack_weight_g;
  const round2 = value => Math.round(value * 100) / 100;
  const searched = {};
  for (const [, field] of NUTRIENTS) {
    if (searchedPack[field] !== undefined) {
      searched[field] = field === 'estimated_calories' || field === 'sodium_mg'
        ? Math.round(searchedPack[field] * scale)
        : round2(searchedPack[field] * scale);
    }
  }
  // Printed back label values win even when the model did not return
  // a pack weight. Search may only fill missing fiber and sugar.
  const printedWins = printedPacketComponent(estimate, ingredient) &&
    estimate.needs_pack_weight !== true;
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
        ...(ingredient.fiber_g === undefined && searched.fiber_g !== undefined ? { fiber_g: searched.fiber_g } : {}),
        ...(ingredient.sugar_g === undefined && searched.sugar_g !== undefined ? { sugar_g: searched.sugar_g } : {}),
      }
    : {
        name: tokenOverlap(ingredient.name, exactName) >= 0.6 ? ingredient.name : exactName,
        quantity,
        source: candidate.source_name,
        estimated_calories: searched.estimated_calories,
        protein_g: searched.protein_g,
        carbs_g: searched.carbs_g,
        fat_g: searched.fat_g,
        ...(searched.fiber_g !== undefined ? { fiber_g: searched.fiber_g } : {}),
        ...(searched.sugar_g !== undefined ? { sugar_g: searched.sugar_g } : {}),
      };
  const ingredients = estimate.ingredients.map((item, itemIndex) =>
    itemIndex === index ? nextIngredient : { ...item });
  const badges = new Set((estimate.source_badges || []).filter(badge => badge !== 'unknown' && (kind !== 'voice' || (badge !== 'front' && badge !== 'back_label'))));
  badges.add(candidate.source_kind);
  if (kind === 'photo') badges.add('front');
  const base = {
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
  delete base.trans_fat_g;
  delete base.added_sugar_g;
  const merged = withMixedIngredientTotals(base, ingredients);
  if (merged.fiber_g === undefined || merged.sugar_g === undefined ||
      merged.sodium_mg === undefined || merged.saturated_fat_g === undefined ||
      merged.trans_fat_g === undefined || merged.added_sugar_g === undefined) badges.add('unknown');
  merged.source_badges = orderedBadges(badges);
  return merged;
}

export function mergePacketSearchEstimate(estimate, candidate, kind = 'photo') {
  if (estimate.food_type === 'home_meal') return null;
  if (isMixedPacketEstimate(estimate, kind)) return mergeMixedPacketComponentEstimate(estimate, candidate, kind);
  if (!packetIdentityMatches(estimate, candidate)) return null;
  const searched = searchedPacketNutrition(candidate);
  // Printed back label values always win. That covers the packet and
  // label flows and any estimate carrying a back_label badge, as long
  // as the pack weight was readable. Search only fills missing
  // values, and only when the printed basis is known, so a searched
  // whole pack number never lands beside printed per serve macros.
  const printedCore = estimate.needs_pack_weight !== true && (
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
  if (estimate.pack_weight_grams &&
      Math.abs(estimate.pack_weight_grams - candidate.pack_weight_g) > Math.max(0.11, candidate.pack_weight_g * 0.01)) return null;
  const merged = { ...estimate };
  const fields = merged;
  const serveGrams = estimate.label_serving_grams || candidate.serving_size_g ||
    (estimate.serving_grams && estimate.serving_grams < candidate.pack_weight_g * 0.99 ? estimate.serving_grams : undefined);
  const wholeCalories = searched.estimated_calories;
  const perServeCalories = serveGrams && wholeCalories ? wholeCalories * serveGrams / candidate.pack_weight_g : undefined;
  const close = (value, target) => target !== undefined && Math.abs(value - target) <= Math.max(8, target * 0.15);
  const printedPerServe = printedCore && Boolean(serveGrams) && close(estimate.estimated_calories, perServeCalories) &&
    !close(estimate.estimated_calories, wholeCalories);
  const printedWhole = printedCore && (kind === 'packet'
    ? !printedPerServe
    : close(estimate.estimated_calories, wholeCalories));
  const keepPrinted = printedCore;
  // Scale for filling a missing printed value from searched whole
  // pack nutrition. Null means the printed basis is unproven, so
  // missing values stay unknown instead of mixing bases.
  const fillScale = !keepPrinted ? 1
    : printedWhole || (printedPerServe && kind === 'packet') ? 1
    : printedPerServe || kind === 'label'
      ? (serveGrams ? serveGrams / candidate.pack_weight_g : null)
      : null;
  if (printedPerServe && kind === 'packet' && serveGrams) {
    const ratio = candidate.pack_weight_g / serveGrams;
    for (const [, field, , round] of NUTRIENTS) {
      if (typeof fields[field] === 'number') fields[field] = round(fields[field] * ratio);
    }
  }
  let searchFilled = false;
  for (const [, field, , round] of NUTRIENTS) {
    if (!keepPrinted) {
      if (searched[field] === undefined) delete fields[field];
      else fields[field] = searched[field];
      searchFilled = true;
    } else if (fields[field] === undefined && searched[field] !== undefined && fillScale !== null) {
      fields[field] = fillScale === 1 ? searched[field] : round(searched[field] * fillScale);
      searchFilled = true;
    }
  }
  merged.pack_weight_grams = estimate.pack_weight_grams ?? candidate.pack_weight_g;
  if ((printedPerServe || kind === 'label') && keepPrinted && serveGrams && kind !== 'packet') {
    merged.serving_grams = serveGrams;
    if (kind === 'label') {
      merged.serving_description = `${serveGrams} g`;
      merged.quantity = `${merged.pack_weight_grams} g`;
    }
  } else if (!keepPrinted || printedWhole || (printedPerServe && kind === 'packet')) {
    merged.serving_grams = merged.pack_weight_grams;
    merged.quantity = `${merged.pack_weight_grams} g`;
    merged.serving_description = `1 pack (${merged.pack_weight_grams} g)`;
  }
  // Printed with an unproven basis keeps its own serving text. Only
  // the missing pack weight above may be filled from search.
  delete merged.needs_pack_weight;
  delete merged.ingredients;
  delete merged.unknown_nutrients;
  merged.brand = estimate.brand || candidate.brand;
  merged.product_variant = estimate.product_variant || candidate.variant;
  merged.price_inr = estimate.price_inr ?? candidate.price_inr;
  merged.claims = estimate.claims?.length ? estimate.claims : candidate.claims;
  if (estimate.label_serving_grams === undefined && candidate.serving_size_g) merged.label_serving_grams = candidate.serving_size_g;
  if (searchFilled) {
    merged.source_name = candidate.source_name;
    merged.source_url = candidate.source_url;
    merged.source_confidence = candidate.confidence;
  } else {
    // Search filled nothing, so no searched origin may ride
    // along from the estimate. Printed values stand alone.
    delete merged.source_name;
    delete merged.source_url;
    delete merged.source_confidence;
  }
  const badges = new Set((estimate.source_badges || []).filter(badge => badge !== 'unknown'
    && (kind !== 'voice' || (badge !== 'front' && badge !== 'back_label'))
    && (kind !== 'label' || badge !== 'front')
    && (searchFilled || !['google_search', 'web_search', 'open_food_facts'].includes(badge))));
  if (searchFilled) badges.add(candidate.source_kind);
  if (kind === 'photo') badges.add('front');
  if (kind === 'packet') {
    badges.add('front');
    badges.add('back_label');
  }
  if (kind === 'label') badges.add('back_label');
  const missingOptional = ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g'].some(field => merged[field] === undefined);
  if (missingOptional) badges.add('unknown');
  else badges.delete('unknown');
  merged.source_badges = ['front', 'back_label', 'google_search', 'web_search', 'open_food_facts', 'unknown'].filter(badge => badges.has(badge));
  merged.confidence = searchFilled
    ? (candidate.confidence === 'high' && estimate.confidence !== 'low' ? 'high' : 'medium')
    : estimate.confidence;
  return merged;
}

export function packetSearchPrompt(estimate, kind = 'photo') {
  const identity = {
    brand: estimate.brand || null,
    food_name: estimate.food_name,
    variant: estimate.product_variant || null,
    price_inr: estimate.price_inr ?? null,
    claims: estimate.claims || [],
    printed_pack_weight_g: estimate.pack_weight_grams ?? null,
    printed_per_serve_calories: estimate.printed_per_serve_calories ?? null,
  };
  return `Use only the provided search results to identify one exact packaged food SKU sold in India. Do not use any other search, browsing or model memory.
Identity read from the packet photo as JSON data: ${JSON.stringify(identity)}
Prefer manufacturer pages in the provided search results first, then major Indian retailers such as Blinkit, Zepto, Swiggy Instamart, BigBasket, Amazon India, Flipkart and JioMart. If retailer pages confirm exact identity weight and price but do not print nutrition, use a reliable nutrition database page for the same exact brand product and variant. Open Food Facts is last choice only when no manufacturer retailer or nutrition database source gives exact nutrition. Prefer a retailer or manufacturer page that prints exact nutrition per pack or per serve over rounded per 100 g database values.
For a mixed meal, food_name may also name unpackaged home food. Search only the packaged component identified by brand, product, variant, claims and printed price. Never search or return nutrition for the whole mixed meal.
Match brand, product, variant, claims and printed price exactly. Price is a strong SKU signal. candidate_weights_g must contain exactly one number when exact_match is true. That number is the one weight sold for this exact identity at this exact printed price. Do not list weights for other prices, multipacks, combos, export packs or older listings. Rounded listings such as 56 g and 56.2 g are the same SKU weight and only the precise weight goes in candidate_weights_g. If the same identity and exact price can mean more than one real pack weight, exact_match must be false and candidate_weights_g lists those same price weights. If sources conflict on weight or nutrition, exact_match must be false. Never use a combo pack, multipack, export pack, another flavour, another price or a similar product.
Return JSON only with keys exact_match, brand, product_name, variant, price_inr, claims, pack_weight_g, serving_size_g, candidate_weights_g, nutrition_per_100g, nutrition_per_pack, source_name, source_url, confidence, ambiguity.
nutrition_per_100g and nutrition_per_pack keys are calories_kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, saturated_fat_g, trans_fat_g, added_sugar_g. When the chosen source prints nutrition per pack, copy those exact numbers into nutrition_per_pack. When it prints nutrition per serve and serving size equals pack weight, copy those exact numbers into nutrition_per_pack. Do not convert exact per pack values through rounded per 100 g values. Also fill nutrition_per_100g from the same source when printed, or calculate it from exact per pack values and pack weight.
Copy nutrition only from a reliable source for the exact SKU. Every core nutrition number must be printed in the chosen nutrition source. One source may prove exact identity weight and price while another source proves exact product nutrition. If no source prints core nutrition for the exact product and variant, exact_match must be false. Never use model memory or estimate nutrition from a similar product. Omit unknown nutrients. Never estimate fiber or sodium. Convert salt grams to sodium milligrams only when the source clearly gives salt and no sodium, using sodium mg equals salt g multiplied by 400, and keep confidence medium.
source_url must be copied exactly from a provided search result link. Never invent a product path or product id. If only the provided search result domain is visible, return that retailer homepage URL and the app will keep the provided source link. confidence is high only when exact identity, price and weight agree across the source. Use medium when one reliable exact source is clear. Use low or exact_match false when ambiguous.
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
]);

function openFoodFactsClaims(product) {
  const claims = [];
  const add = claim => {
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

export function openFoodFactsCandidate(product) {
  if (!product || typeof product !== 'object') return null;
  const nutriments = product.nutriments || {};
  const quantityText = String(product.quantity || (product.product_quantity ? `${product.product_quantity} ${product.product_quantity_unit || 'g'}` : ''));
  // Every multipack form is ambiguous, single against total:
  // 6 x 50 g, 50 g x 6, 6*50g, pack of 6, 6 pack, 6 pcs.
  if (/\d\s*(?:kg|g|ml|l)?\s*[x×*]\s*\d/i.test(quantityText)
    || /\b(?:pack|box|set) of \d+\b/i.test(quantityText)
    || /\b\d+\s*[- ]?pack\b/i.test(quantityText)
    || /\bmulti\s*-?\s*pack\b/i.test(quantityText)
    || /\b\d+\s*(?:pcs|pieces|bars|bottles|cans|pouches|sachets)\b/i.test(quantityText)) return null;
  const unitGrams = unit => ({ kg: 1000, g: 1, l: 1000, litre: 1000, litres: 1000, liter: 1000, liters: 1000, ml: 1, cl: 10 })[unit.toLowerCase()];
  const quantityMatch = quantityText.match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|cl|litres?|liters?|l)\b/i);
  const packWeight = quantityMatch
    ? Number(quantityMatch[1]) * unitGrams(quantityMatch[2])
    : undefined;
  const servingMatch = String(product.serving_size || '').match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|cl|litres?|liters?|l)\b/i);
  const sodium = typeof nutriments.sodium_100g === 'number'
    ? nutriments.sodium_100g * 1000
    : typeof nutriments.salt_100g === 'number' ? nutriments.salt_100g * 400 : undefined;
  return cleanPacketSearchCandidate({
    exact_match: true,
    brand: Array.isArray(product.brands) ? String(product.brands[0] || '').replace(/^..:/, '') : String(product.brands || '').split(',')[0],
    product_name: product.product_name,
    // No variant field exists on Open Food Facts, so variant
    // stays unknown here and identity must find the printed
    // variant phrase in the product name. Claims come only
    // from the controlled label vocabulary above.
    claims: openFoodFactsClaims(product),
    pack_weight_g: packWeight,
    candidate_weights_g: packWeight ? [packWeight] : [],
    serving_size_g: servingMatch ? Number(servingMatch[1]) * unitGrams(servingMatch[2]) : undefined,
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
    source_url: product.url || `https://world.openfoodfacts.org/product/${product.code}`,
    confidence: 'medium',
  });
}

export function pickOpenFoodFactsCandidate(candidates) {
  const list = (candidates || []).filter(Boolean);
  if (!list.length) return { candidate: null, conflict: false };
  const weights = [...new Set(list.map(item => item.pack_weight_g))].sort((a, b) => a - b);
  // Rounded listings of one SKU, 56 g beside 56.2 g, are one
  // weight and the precise listing wins. Weights further apart
  // are different packs at possibly different printed prices,
  // and Open Food Facts carries no price to separate them, so
  // that is a conflict: the second endpoint must not override
  // it with a single weight of its own.
  const nearWeights = weights.length === 1
    || weights.at(-1) - weights[0] <= Math.max(0.6, weights.at(-1) * 0.01);
  if (!nearWeights) return { candidate: null, conflict: true };
  // Known identity must agree. Two listings carrying different
  // controlled claims, or different known variants, are two
  // SKUs and Open Food Facts has no price to separate them, so
  // that is a conflict. A listing with unknown claims or an
  // unknown variant beside a known one is only incomplete, and
  // the known listing wins below instead of conflicting.
  const claimSets = list.map(item => new Set((item.claims || []).map(canonicalClaim).filter(Boolean)));
  const knownClaimSets = claimSets.filter(set => set.size);
  for (let i = 0; i < knownClaimSets.length; i += 1) {
    for (let j = i + 1; j < knownClaimSets.length; j += 1) {
      const a = knownClaimSets[i];
      const b = knownClaimSets[j];
      const aSubset = [...a].every(claim => b.has(claim));
      const bSubset = [...b].every(claim => a.has(claim));
      if (!aSubset && !bSubset) return { candidate: null, conflict: true };
    }
  }
  const knownVariants = [...new Set(list.map(item => normalizePacketText(item.variant)).filter(Boolean))];
  if (knownVariants.length > 1) return { candidate: null, conflict: true };
  const limits = [
    ['calories_kcal', 10, 0.1], ['protein_g', 0.5, 0.2],
    ['carbs_g', 0.5, 0.2], ['fat_g', 0.5, 0.2],
    ['fiber_g', 0.5, 0.3], ['sugar_g', 0.5, 0.3],
    ['sodium_mg', 20, 0.2], ['saturated_fat_g', 0.5, 0.3],
    ['trans_fat_g', 0.5, 0.3], ['added_sugar_g', 0.5, 0.3],
  ];
  for (const [key, floor, ratio] of limits) {
    const values = list.map(item => item.nutrition_per_100g?.[key])
      .filter(value => typeof value === 'number' && Number.isFinite(value));
    if (values.length < 2) continue;
    const low = Math.min(...values);
    const high = Math.max(...values);
    if (high - low > Math.max(floor, high * ratio)) {
      return { candidate: null, conflict: true };
    }
  }
  const preciseWeight = weights.find(weight => !Number.isInteger(weight)) ?? weights[0];
  const precise = list.filter(item => item.pack_weight_g === preciseWeight);
  // The most complete known identity wins: more controlled
  // claims first, then a known variant, then known sodium.
  const completeness = item => (item.claims?.length || 0) * 4
    + (item.variant ? 2 : 0)
    + (item.nutrition_per_100g.sodium_mg !== undefined ? 1 : 0);
  const candidate = [...precise].sort((a, b) => completeness(b) - completeness(a))[0];
  return { candidate, conflict: false };
}
