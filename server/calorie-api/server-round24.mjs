// Round 24 server helpers. Pure functions so the rules can be
// tested without booting the server. server.mjs wires them in.

// ------------------------------------------------------------------
// Chat daily budget day in IST. The user day starts at midnight in
// India, not at 5:30 in the morning when the UTC date flips.
export function istChatDay(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

// ------------------------------------------------------------------
// Weekly unsubscribe is idempotent. The first POST turns the mail
// off and bumps the version, which used to make the same link a
// 400 on a double tap or a mail scanner retry. The token from
// just before that bump still reads as already off, and only
// while the mail is still off: after the user turns it back on
// in Profile the version moves again and the old link is stale.
export function unsubscribeTokenState({ tokenVersion, currentVersion, weeklyEnabled } = {}) {
  const token = Number(tokenVersion);
  const current = Number(currentVersion) || 0;
  if (!Number.isInteger(token) || token < 0) return null;
  if (token === current) return weeklyEnabled === false ? 'already_off' : 'current';
  if (token === current - 1 && weeklyEnabled === false) return 'already_off';
  return null;
}

// ------------------------------------------------------------------
// Voice pack count comes from the transcript only. The model
// serving text is not proof of how many packs the user ate, so
// it never scales the searched pack nutrition.
const PACK_COUNT_WORDS = {
  ek: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4,
  chaar: 4, four: 4, paanch: 5, panch: 5, five: 5, chhe: 6,
  chhah: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8,
  nau: 9, nine: 9, das: 10, ten: 10, aadha: 0.5, aadhi: 0.5, half: 0.5,
  quarter: 0.25, chauthai: 0.25, 'three quarters': 0.75,
  'one quarter': 0.25, 'one third': 1 / 3, 'two thirds': 2 / 3,
  dedh: 1.5, dhai: 2.5,
};
const PACK_CONTAINER = '(?:packs?|packets?|bars?|pouch(?:es)?|bottles?|cans?)';
// A fraction pack is a fraction, never its denominator: 1/2
// pack is half a pack, not two packs. Half a pack, a half
// pack, quarter pack and one and a half packs read the same.
// Two and a half packs is two and a half, never the half
// alone, and 2 1/2 packs and 2½ packs read the same way.
function packCountFromText(text) {
  // A pack weight may sit between the count and the container:
  // aadha 56 gram pack, half of a 56 g pack, do 56 gram pack.
  // That weight names the pack, the count names the amount.
  const descriptor = '(?:\\s+(?:of\\s+)?(?:a\\s+|the\\s+)?(?:\\d+(?:\\.\\d+)?\\s*(?:kg|grams?|gms?|gm|g|ml)\\s+)?(?:whole\\s+)?)?';
  const wholeWord = '(\\d+|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|chhah|six|saat|seven|aath|eight|nau|nine|das|ten)';
  const mixedHalf = text.match(new RegExp(
    `\\b${wholeWord}[\\s-]+and[\\s-]+(?:a[\\s-]+)?half${descriptor}${PACK_CONTAINER}\\b`,
  ));
  if (mixedHalf) {
    const count = (PACK_COUNT_WORDS[mixedHalf[1]] ?? Number(mixedHalf[1])) + 0.5;
    return Number.isFinite(count) && count > 0 && count <= 20 ? count : null;
  }
  const mixedFraction = text.match(new RegExp(
    `\\b(\\d+)\\s+(\\d+)\\s*\\/\\s*(\\d+)${descriptor}${PACK_CONTAINER}\\b`,
  ));
  if (mixedFraction) {
    const count = Number(mixedFraction[1])
      + Number(mixedFraction[2]) / Number(mixedFraction[3]);
    return Number.isFinite(count) && count > 0 && count <= 20 ? count : null;
  }
  const mixedUnicode = text.match(new RegExp(
    `\\b(\\d+)\\s*([½¼¾])${descriptor}${PACK_CONTAINER}\\b`,
  ));
  if (mixedUnicode) {
    return Number(mixedUnicode[1])
      + { '½': 0.5, '¼': 0.25, '¾': 0.75 }[mixedUnicode[2]];
  }
  const fraction = text.match(new RegExp(
    `\\b(\\d+)\\s*\\/\\s*(\\d+)${descriptor}${PACK_CONTAINER}\\b`,
  ));
  if (fraction) {
    const count = Number(fraction[1]) / Number(fraction[2]);
    return Number.isFinite(count) && count > 0 && count <= 20 ? count : null;
  }
  const unicode = text.match(new RegExp(
    `([½¼¾])${descriptor}${PACK_CONTAINER}\\b`,
  ));
  if (unicode) return { '½': 0.5, '¼': 0.25, '¾': 0.75 }[unicode[1]];
  // Pack ka aadha is half of the pack, fraction after the pack.
  const packFraction = text.match(new RegExp(
    `\\b${PACK_CONTAINER}\\s+(?:ka|ki|of)\\s+(aadha|aadhi|half|quarter|chauthai)\\b`,
  ));
  if (packFraction) return PACK_COUNT_WORDS[packFraction[1]];
  const packNumericFraction = text.match(new RegExp(
    `\\b${PACK_CONTAINER}\\s+(?:ka|ki|of)\\s+(\\d+)\\s*\\/\\s*(\\d+)\\b`,
  ));
  if (packNumericFraction) {
    const count = Number(packNumericFraction[1]) / Number(packNumericFraction[2]);
    return Number.isFinite(count) && count > 0 && count <= 20 ? count : null;
  }
  const match = text.match(new RegExp(
    `\\b(?:a\\s+)?(three quarters|one quarter|one third|two thirds|\\d+(?:\\.\\d+)?|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|chhah|six|saat|seven|aath|eight|nau|nine|das|ten|aadha|aadhi|half|quarter|chauthai|dedh|dhai)${descriptor}${PACK_CONTAINER}\\b`,
  ));
  if (!match) return null;
  const count = PACK_COUNT_WORDS[match[1]] ?? Number(match[1]);
  return Number.isFinite(count) && count > 0 && count <= 20 ? count : null;
}
export function voicePackCountFromTranscript(transcript) {
  const text = String(transcript || '').toLowerCase();
  return packCountFromText(text) ?? 1;
}

// How much of the searched pack the user actually ate, from
// the transcript or typed text only. Stated eaten grams scale
// the pack, a fraction pack scales the pack, and a pack count
// scales the pack. Grams naming the pack itself, 56 gram
// pack, are identity, never an eaten amount beside a fraction.
export function voicePackAmountFromTranscript(transcript, packWeightGrams) {
  const text = String(transcript || '').toLowerCase().replace(/,/g, '');
  const packWeight = Number(packWeightGrams);
  const count = packCountFromText(text);
  const eatenGrams = [];
  if (Number.isFinite(packWeight) && packWeight > 0) {
    const gramPattern = /(\d+(?:\.\d+)?)\s*(kg|kilograms?|kilo|grams?|gms?|g|ml|litres?|liters?|l)\b/g;
    for (const match of text.matchAll(gramPattern)) {
      const unit = match[2];
      const grams = Number(match[1]) * (unit.startsWith('k') || unit.startsWith('l') ? 1000 : 1);
      if (!Number.isFinite(grams) || grams <= 0 || grams > 5000) continue;
      const before = text.slice(Math.max(0, match.index - 28), match.index);
      const after = text.slice(match.index + match[0].length, match.index + match[0].length + 28);
      // Nutrient grams name nutrition, never the amount
      // eaten: aadha pack khaya protein 2 gram tha, 20 gram
      // protein wala aadha pack and protein 20 gram wala pack
      // are half a pack, not 2 or 20 grams eaten.
      if (/\b(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt|calories|energy)\s*[:\-]?\s*$/.test(before)) continue;
      if (/^\s*(?:of\s+)?(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt)\b/.test(after)) continue;
      // Pack identity grams: 56 gram pack, 56 gram wala pack,
      // 56 gram ke pack ka aadha, pack 56 gram ka tha, net
      // weight 56 gram.
      if (/^\s*(?:wala|wali|ka|ki|ke|of)?\s*(?:packs?|packets?|bars?|pouch(?:es)?|bottles?|cans?)\b/.test(after)) continue;
      if (/\b(?:pack|packet|net weight|pack weight|weight)\s*(?:of\s*)?$/.test(before)) continue;
      eatenGrams.push(Math.round(grams * 10) / 10);
    }
  }
  const distinctGrams = [...new Set(eatenGrams)];
  if (distinctGrams.length === 1) {
    const grams = distinctGrams[0];
    const scale = grams / packWeight;
    const countGrams = count === null ? null : count * packWeight;
    const agreesWithCount = countGrams !== null
      && Math.abs(grams - countGrams) <= Math.max(0.6, countGrams * 0.02);
    if (!agreesWithCount && scale > 0 && scale <= 20) {
      return { scale, grams, count: null, description: `${grams} g` };
    }
  }
  if (count !== null) {
    const grams = Number.isFinite(packWeight) && packWeight > 0
      ? Math.round(count * packWeight * 10) / 10 : null;
    const description = count === 0.5 ? 'half pack'
      : count === 0.25 ? 'quarter pack'
        : count === 0.75 ? 'three quarters pack'
          : `${count} ${count === 1 ? 'pack' : 'packs'}`;
    return { scale: count, grams, count, description };
  }
  return { scale: 1, grams: null, count: 1, description: '1 pack' };
}

// ------------------------------------------------------------------
// Multiword food aliases. A phrase alias like chana dal, cottage
// cheese or double roti never matched a single word list, and
// the words inside it matched other foods instead. Longest alias
// wins and consumes its words, so chana inside chana dal is not
// also chole and roti inside double roti is not also roti.
// Returns one span per alias match: food, start index, word count.
export function foodAliasSpans(words, aliasesByFood) {
  const list = Array.isArray(words) ? words : [];
  const phrases = [];
  for (const [food, aliases] of Object.entries(aliasesByFood || {})) {
    for (const alias of aliases || []) {
      const parts = String(alias).toLowerCase().split(/\s+/).filter(Boolean);
      if (parts.length) phrases.push({ food, parts });
    }
  }
  phrases.sort((a, b) => b.parts.length - a.parts.length);
  const consumed = new Array(list.length).fill(false);
  const spans = [];
  for (const phrase of phrases) {
    for (let start = 0; start + phrase.parts.length <= list.length; start += 1) {
      let matches = true;
      for (let offset = 0; offset < phrase.parts.length; offset += 1) {
        if (consumed[start + offset] || list[start + offset] !== phrase.parts[offset]) {
          matches = false;
          break;
        }
      }
      if (!matches) continue;
      for (let offset = 0; offset < phrase.parts.length; offset += 1) {
        consumed[start + offset] = true;
      }
      spans.push({ food: phrase.food, start, length: phrase.parts.length });
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}

// ------------------------------------------------------------------
// Estimate caps scale only with proven weight. A model claimed
// pack or serving weight alone never raises the caps: proof is a
// printed back label read, a complete front pack read, searched
// pack nutrition, or a gram quantity the user stated. Ingredient
// quantity grams are model text too, so they scale caps only
// when the same gram quantity, or a whole pack multiple of it,
// is in the user stated quantities.
export function userStatedGrams(text) {
  const raw = String(text || '').toLowerCase().replace(/,/g, '');
  return [...raw.matchAll(/(\d+(?:\.\d+)?)\s*(kg|kilograms?|kilo|grams?|gms?|g)\b/g)]
    .map(match => Number(match[1]) * (match[2].startsWith('k') ? 1000 : 1))
    .filter(value => Number.isFinite(value) && value > 0 && value <= 5000);
}

export function gramsProvenByUser(grams, statedGrams = []) {
  const value = Number(grams);
  if (!Number.isFinite(value) || value <= 0) return 0;
  for (const stated of statedGrams) {
    if (Math.abs(value - stated) <= Math.max(0.11, stated * 0.01)) return value;
    const multiple = value / stated;
    if (Number.isInteger(Math.round(multiple)) && Math.abs(multiple - Math.round(multiple)) <= 0.01
      && Math.round(multiple) >= 2 && Math.round(multiple) <= 20) return value;
  }
  return 0;
}

export function provenEstimateGrams(estimate = {}, { kind = '', userText = '', searchedProof = false } = {}) {
  const packGrams = Number(estimate.pack_weight_grams) || 0;
  const servingGrams = Number(estimate.serving_grams) || 0;
  // A back_label food type proves printed grams only from a
  // photo. Typed and voice words claiming a back label never
  // raise the caps, and neither does a missing kind.
  const printed = kind === 'packet' || kind === 'label'
    || (kind === 'photo' && estimate.food_type === 'back_label');
  // Pack weight wins over serving grams: a serving larger than
  // its own pack is a model error, never extra proof.
  if (printed) return packGrams || servingGrams;
  // Searched proof is a server side flag from the merge, never a
  // field the model can claim in its own JSON.
  if (searchedProof === true) return packGrams || servingGrams;
  const optionalComplete = ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g']
    .every(field => Number.isFinite(Number(estimate[field])) && estimate[field] !== undefined
      && estimate[field] !== null && Number(estimate[field]) >= 0);
  const frontPrinted = kind === 'photo' && estimate.food_type === 'packet'
    && estimate.needs_pack_weight !== true && packGrams > 0
    && optionalComplete && estimate.confidence !== 'low';
  if (frontPrinted) return packGrams;
  const stated = userStatedGrams(userText);
  return Math.max(
    gramsProvenByUser(packGrams, stated),
    gramsProvenByUser(servingGrams, stated),
  );
}

// ------------------------------------------------------------------
// PDF name fit with a printable fallback. A long name shrinks,
// then trims with an ellipsis, so it never runs over the stats
// beside it. A name with no printable letters in the PDF font
// falls back instead of printing blank.
export function pdfNameFit(name, maxWidth = 174, baseSize = 17) {
  const printable = String(name ?? '')
    .replace(/[×]/g, 'x').replace(/[·•]/g, ' ').replace(/[–—]/g, ' ')
    .replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim();
  const text = printable || 'Friend';
  const widthAt = size => text.length * size * 0.56;
  let size = baseSize;
  while (size > 11 && widthAt(size) > maxWidth) size -= 1;
  if (widthAt(size) <= maxWidth) return { text, size };
  const maxChars = Math.max(4, Math.floor(maxWidth / (size * 0.56)));
  return { text: `${text.slice(0, maxChars - 3).trimEnd()}...`, size };
}
