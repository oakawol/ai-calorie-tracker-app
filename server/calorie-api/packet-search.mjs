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

// A long candidate name truncates at a whole word when one
// fits. Code points keep emoji whole and no lone surrogate
// can survive. A single huge word cuts by code point only.
function cleanCandidateName(value, max = 200) {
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

// One grouped number parser for the whole server. Indian and
// western grouping, 1,250 and 1,00,000, are thousands. A comma
// with one or two digits after it is a decimal comma, 56,2.
// A single comma with three digits after it is ambiguous, so
// the caller cap decides: 1,250 mg sodium is grouped, while
// 1,250 g protein can only be the decimal 1.25. Both separators
// together make the last one the decimal separator. Malformed
// grouping is not a number at all.
function validNumberGrouping(intPart, separator) {
  const groups = intPart.split(separator);
  if (groups.length === 1) return /^\d+$/.test(groups[0]);
  if (!groups.every(group => /^\d+$/.test(group))) return false;
  const western = groups[0].length <= 3 && groups.slice(1).every(group => group.length === 3);
  const indian = groups.at(-1).length === 3 && groups[0].length <= 2
    && groups.slice(1, -1).every(group => group.length === 2);
  return western || indian;
}

export function parseGroupedNumber(value, max = Number.POSITIVE_INFINITY) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value !== 'string') return NaN;
  const text = value.trim();
  if (!/^[+-]?\d[\d.,]*\d$/.test(text) && !/^[+-]?\d$/.test(text)) return NaN;
  if (/[.,]{2}/.test(text)) return NaN;
  const sign = text.startsWith('-') ? -1 : 1;
  const body = text.replace(/^[+-]/, '');
  const hasDot = body.includes('.');
  const hasComma = body.includes(',');
  let parsed = NaN;
  if (hasDot && hasComma) {
    const decimalAt = Math.max(body.lastIndexOf('.'), body.lastIndexOf(','));
    const decimalSep = body[decimalAt];
    const groupSep = decimalSep === '.' ? ',' : '.';
    const intPart = body.slice(0, decimalAt);
    const fracPart = body.slice(decimalAt + 1);
    if (!/^\d+$/.test(fracPart) || intPart.includes(decimalSep)
      || !validNumberGrouping(intPart, groupSep)) return NaN;
    parsed = Number(`${intPart.split(groupSep).join('')}.${fracPart}`);
  } else if (hasComma) {
    const parts = body.split(',');
    if (parts.length > 2) {
      if (!validNumberGrouping(body, ',')) return NaN;
      parsed = Number(parts.join(''));
    } else if (parts[1].length === 3 && parts[0] !== '0' && !/^0\d/.test(parts[0])) {
      const grouped = Number(parts.join(''));
      const decimal = Number(`${parts[0]}.${parts[1]}`);
      parsed = grouped <= max ? grouped : decimal;
    } else {
      parsed = Number(`${parts[0]}.${parts[1]}`);
    }
  } else if (hasDot) {
    const parts = body.split('.');
    if (parts.length > 2) {
      if (validNumberGrouping(body, '.')) parsed = Number(parts.join(''));
      else if (parts.at(-1).length <= 2
        && validNumberGrouping(parts.slice(0, -1).join('.'), '.')) {
        parsed = Number(`${parts.slice(0, -1).join('')}.${parts.at(-1)}`);
      } else return NaN;
    } else parsed = Number(body);
  } else parsed = Number(body);
  return Number.isFinite(parsed) ? sign * parsed : NaN;
}

// Grouped numbers inside evidence text read the same way:
// sodium 1,250 mg and protein 6,7 g both become plain numbers
// before any label check. A sentence comma never joins digits.
const REGIONAL_DIGIT_BASES = [0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0be6, 0x0c66, 0x0ce6, 0x0d66];
function asciiRegionalDigits(text) {
  return String(text || '').replace(/[\u0966-\u096f\u09e6-\u09ef\u0a66-\u0a6f\u0ae6-\u0aef\u0be6-\u0bef\u0c66-\u0c6f\u0ce6-\u0cef\u0d66-\u0d6f]/g,
    digit => {
      const code = digit.charCodeAt(0);
      const base = REGIONAL_DIGIT_BASES.find(start => code >= start && code <= start + 9);
      return base ? String(code - base) : digit;
    });
}
const PACKET_SCRIPT_CHARS = 'a-z0-9\\u0900-\\u0963\\u0970-\\u097f\\u0980-\\u09ff\\u0a00-\\u0a7f\\u0a80-\\u0aff\\u0b80-\\u0bff\\u0c00-\\u0c7f\\u0c80-\\u0cff\\u0d00-\\u0d7f';
const REGIONAL_SCRIPT_PATTERN = /[\u0900-\u097f\u0980-\u09ff\u0a00-\u0a7f\u0a80-\u0aff\u0b80-\u0bff\u0c00-\u0c7f\u0c80-\u0cff\u0d00-\u0d7f]/;
function foldLogoAccents(text) {
  return String(text || '').toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/ø/g, 'o')
    .replace(/ß/g, 'ss').replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/þ/g, 'th');
}

export function normalizeGroupedNumbersInText(text) {
  return asciiRegionalDigits(text).replace(
    /(?<![\d.,])\d+(?:[.,]\d+)+/g,
    token => {
      const parsed = parseGroupedNumber(token);
      return Number.isFinite(parsed) ? String(parsed) : token;
    },
  );
}

// A numeric string with one plain unit is one exact value.
// A range or approx or bound or negated string stays unknown.
// The expected unit decides conversion so a gram field reads
// kilograms as grams and a milligram field reads grams as
// milligrams. Extra words after the unit stay unknown.
const PLAIN_UNIT_FACTORS = {
  gram: {
    g: 1, gm: 1, gms: 1, gram: 1, grams: 1, gramme: 1, grammes: 1,
    ml: 1, millilitre: 1, millilitres: 1, milliliter: 1, milliliters: 1,
    kg: 1000, kilogram: 1000, kilograms: 1000, kilogramme: 1000, kilogrammes: 1000,
    l: 1000, litre: 1000, litres: 1000, liter: 1000, liters: 1000,
    cl: 10, centilitre: 10, centilitres: 10, centiliter: 10, centiliters: 10,
    oz: 28.349523125, ounce: 28.349523125, ounces: 28.349523125,
    'fl oz': 29.5735295625, floz: 29.5735295625,
    'fluid ounce': 29.5735295625, 'fluid ounces': 29.5735295625,
    lb: 453.59237, lbs: 453.59237, pound: 453.59237, pounds: 453.59237,
    mg: 0.001, milligram: 0.001, milligrams: 0.001,
    'ग्राम': 1, 'ग्रा': 1, 'मिलीलीटर': 1, 'मिली': 1,
    'किलोग्राम': 1000, 'किलो': 1000, 'लीटर': 1000, 'मिलीग्राम': 0.001,
  },
  mg: {
    mg: 1, milligram: 1, milligrams: 1, 'मिलीग्राम': 1,
    g: 1000, gm: 1000, gms: 1000, gram: 1000, grams: 1000, gramme: 1000, grammes: 1000,
    'ग्राम': 1000, 'ग्रा': 1000,
    kg: 1000000, kilogram: 1000000, kilograms: 1000000, 'किलोग्राम': 1000000, 'किलो': 1000000,
  },
  kcal: { kcal: 1, cal: 1, calorie: 1, calories: 1, kj: 1 / 4.184, kilojoule: 1 / 4.184, kilojoules: 1 / 4.184, 'किलो कैलोरी': 1, 'कैलोरी': 1 },
  rupee: { rs: 1, inr: 1, rupee: 1, rupees: 1, paise: 0.01, paisa: 0.01, 'रुपये': 1, 'रुपया': 1, 'रु': 1, 'पैसे': 0.01, 'पैसा': 0.01 },
};
export function parsePacketNumericValue(value, max = Number.POSITIVE_INFINITY, unit = 'plain') {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value !== 'string') return NaN;
  let text = asciiRegionalDigits(value).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!text) return NaN;
  if (/(?:~|≈|±|\+|-|\bapprox\.?\b|\bapproximately\b|\babout\b|\baround\b|\broughly\b|\bnearly\b|\balmost\b|\bat least\b|\bat most\b|\bmore than\b|\bless than\b|\bup to\b|\bnot\b|\bnever\b|\bno\b|\blagbhag\b|लगभग|करीब)/.test(text)
    && !/^-?\d/.test(text.replace(/^(?:rs\.?|inr|₹)\s*/, ''))) return NaN;
  if (/^(?:~|≈|±|<|>|≤|≥)/.test(text)) return NaN;
  if (/^\d[\d.,]*\s*(?:-|\u2013|\u2014|\bto\b|\/)\s*\d/.test(text)) return NaN;
  if (/\b(?:approx|approximately|about|around|roughly|nearly|almost|or more|or less|and above|and below|onwards|lagbhag)\b|लगभग|करीब/.test(text)) return NaN;
  text = text.replace(/\s*\(\s*\d+(?:\.\d+)?\s*%\s*\)\s*$/, '');
  // A printed price label names the rupee field only. Hindi
  // MRP words and rupee words before the figure stay exact.
  if (unit === 'rupee') {
    text = text.replace(/^(?:mrp|एमआरपी|अधिकतम खुदरा मूल्य|लेबल कीमत|कीमत|मूल्य|दाम|label price|printed price)\s*[:\-]?\s*/, '');
  }
  let prefixUnit = '';
  const prefix = /^(rs\.?|inr|₹|रुपये|रुपया|रु\.?)(?=\s|\d)\s*/.exec(text);
  if (prefix) {
    prefixUnit = 'rs';
    text = text.slice(prefix[0].length);
  }
  const match = /^([+-]?\d[\d.,]*\d|[+-]?\d)\s*([a-z\u0900-\u097f][a-z\u0900-\u097f ]*|\/-|₹)?$/.exec(text);
  if (!match) return NaN;
  const suffix = (match[2] || '').trim().replace(/\.$/, '');
  const number = parseGroupedNumber(match[1], max);
  if (!Number.isFinite(number) || number < 0) return NaN;
  const factors = PLAIN_UNIT_FACTORS[unit];
  if (!suffix && !prefixUnit) return number;
  if (unit === 'plain') {
    const known = Object.values(PLAIN_UNIT_FACTORS).some(table => suffix in table)
      || suffix === '/-' || suffix === '₹' || prefixUnit === 'rs';
    return known ? number : NaN;
  }
  if (prefixUnit) return unit === 'rupee' && !suffix ? number : NaN;
  if (suffix === '/-' || suffix === '₹') return unit === 'rupee' ? number : NaN;
  const factor = factors?.[suffix];
  if (factor === undefined) return NaN;
  const converted = number * factor;
  return unit === 'rupee' ? Math.round(converted * 100) / 100 : converted;
}

function cleanNumber(value, max, unit = 'plain') {
  const number = parsePacketNumericValue(value, max, unit);
  return Number.isFinite(number) && number >= 0 && number <= max ? number : undefined;
}
function nutrientUnit(key) {
  return key === 'calories_kcal' ? 'kcal' : key === 'sodium_mg' ? 'mg' : 'gram';
}

export function normalizePacketText(value) {
  const joined = asciiRegionalDigits(foldLogoAccents(value))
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
    // M&M's, M&Ms, M & M and MM are one identity in the
    // cache key, the search query and every name match.
    .replace(/(?<![a-z0-9])([a-z])\s*&\s*([a-z])s(?![a-z0-9])/g, '$1$2')
    .replace(/(?<![a-z0-9])([a-z])\s*&\s*([a-z])(?![a-z0-9])/g, '$1$2')
    // A logo ampersand reads as the word and. Ben and Jerry
    // and the ampersand spelling name one brand. A plus sign
    // after a word reads as plus. Protein plus stays distinct
    // from plain Protein in every identity match.
    .replace(/&/g, ' and ')
    .replace(/(?<=[a-z0-9])\+(?![a-z0-9])/g, ' plus')
    .replace(/(?<=[a-z])\+(?=[a-z])/g, ' plus ')
    // Hindi printed identity stays identity. Devanagari
    // tokens never strip to an empty name, an empty cache
    // key or a match against every English candidate.
    .replace(new RegExp(`[^${PACKET_SCRIPT_CHARS}]+`, 'g'), ' ')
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
function foldTrailingS(token) {
  if (token === 'mms') return 'mm';
  if (token === '7ups') return '7up';
  // Plural endings fold to the singular identity.
  // Strawberries and strawberry name one flavour.
  // Tomatoes and tomato name one flavour.
  // Cookies and brownies keep their ie singular form.
  const iePlurals = {
    cookies: 'cookie', brownies: 'brownie', movies: 'movie',
    calories: 'calorie', smoothies: 'smoothie', veggies: 'veggie',
    aunties: 'auntie', foodies: 'foodie', rookies: 'rookie',
    genies: 'genie', pies: 'pie', ties: 'tie', lies: 'lie',
    chillies: 'chilli', chilies: 'chili', fries: 'fry',
  };
  if (iePlurals[token]) return iePlurals[token];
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

function canonicalBrandText(value) {
  // The word and is logo filler in a brand. Single letter
  // runs join so A and W lands on the same form as the
  // ampersand logo. Ben and Jerry lands beside Ben Jerry.
  const words = normalizePacketText(value).split(' ')
    .filter(token => token && token !== 'and')
    .map(token => foldTrailingS(token));
  const joined = [];
  for (const word of words) {
    if (word.length === 1 && joined.at(-1)?.length === 1) joined[joined.length - 1] += word;
    else joined.push(word);
  }
  return joined.join(' ');
}

function brandJoinedText(value) {
  // Joined before any plural fold, so ThumsUp and Thums Up
  // both land on thumsup instead of thumup, and Haldirams
  // and Haldiram's both fold to haldiram.
  const joined = asciiRegionalDigits(foldLogoAccents(value))
    .replace(/(?<=[a-z])[!|](?=[a-z])/g, 'i')
    // The possessive s is not identity even on a short
    // joined brand: M&M's and M&Ms both fold to mm.
    .replace(/['’]s(?![a-z0-9])/g, '')
    .replace(/(?<=[a-z0-9])\+(?![a-z0-9])/g, 'plus')
    .split(new RegExp(`[^${PACKET_SCRIPT_CHARS}]+`))
    .filter(word => word && word !== 'and')
    .join('');
  return foldTrailingS(joined);
}

// Cache identity joins logo words. CocaCola beside Coca Cola
// and ThumsUp beside Thums Up share one cache entry.
export function packetCacheIdentityText(value) {
  return brandJoinedText(value);
}

// Brand identity is joined or spaced, never subset: CocaCola
// and Coca Cola, ThumsUp and Thums Up, TooYumm and Too Yumm
// are one brand. The joined form must match a whole run of
// words in the text, so a brand never matches inside a longer
// word and Tata never becomes Tata Sampann by joining.
function brandTextIncludes(text, brand) {
  const needle = brandJoinedText(brand);
  if (!needle) return false;
  const words = asciiRegionalDigits(foldLogoAccents(text))
    .replace(/(?<=[a-z])[!|](?=[a-z])/g, 'i')
    .split(new RegExp(`[^${PACKET_SCRIPT_CHARS}]+`))
    .filter(word => word && word !== 'and');
  for (let start = 0; start < words.length; start += 1) {
    let joined = '';
    for (let end = start; end < words.length && joined.length <= needle.length + 1; end += 1) {
      joined += words[end];
      const folded = foldTrailingS(joined);
      if (folded === needle) return true;
      if (joined.length > needle.length + 1) break;
    }
  }
  return false;
}

// A subset brand beside a known longer brand line in the same
// name is that longer line, never the subset: Tata in Tata
// Sampann Dal, Thums in Thums Up and Parle in Parle G do not
// prove a Tata, Thums or Parle candidate when the estimate
// itself named no brand. A candidate naming the full line
// still matches in full.
function subsetOfKnownBrandIn(brand, text) {
  const joined = brandJoinedText(brand);
  if (!joined || !text) return false;
  for (const key of MANUFACTURER_DOMAINS.keys()) {
    const keyJoined = brandJoinedText(key);
    if (keyJoined.length > joined.length && keyJoined.startsWith(joined)
      && brandTextIncludes(text, key)) return true;
  }
  return false;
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
  // Single numeric and letter tokens are identity too: Masala 7
  // against Masala 8, or Vitamin D against Vitamin C, must not
  // collapse to the shared word alone. Only the articles a and
  // i stay filler.
  return new Set(canonicalize(value).split(' ')
    .filter(token => token !== 'and'
      && (token.length > 1 || (token && token !== 'a' && token !== 'i'))));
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
    // A credential in the URL, openfoodfacts.org@evil.com,
    // dresses a fake host as a real one. It is never a source.
    if (url.username || url.password) return null;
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

// Manufacturer domains for the one Exa search. The prompt has
// always preferred manufacturer pages, but the Exa domain list
// held only retailers and databases, so a manufacturer page
// could never be found. Two safe routes only: a known maker
// domain for a known brand, and the brand label domain itself,
// the same proof reliableSource below accepts. A generic brand
// word, Fresh or Royal, proves no domain, and a host that only
// contains the brand text is never included or trusted.
const GENERIC_BRAND_TOKENS = new Set([
  'fresh', 'natural', 'organic', 'india', 'indian', 'food', 'foods',
  'snack', 'snacks', 'best', 'royal', 'classic', 'premium', 'pure',
  'happy', 'good', 'great', 'new', 'top', 'star', 'gold', 'golden',
  'healthy', 'health', 'tasty', 'yummy', 'delicious', 'special',
]);
const MANUFACTURER_DOMAINS = new Map(Object.entries({
  kurkure: ['pepsico.in', 'pepsico.com'],
  lay: ['pepsico.in', 'pepsico.com'],
  pepsi: ['pepsico.in', 'pepsico.com'],
  'mountain dew': ['pepsico.in', 'pepsico.com'],
  '7 up': ['pepsico.in', 'pepsico.com'],
  mirinda: ['pepsico.in', 'pepsico.com'],
  tropicana: ['pepsico.in', 'pepsico.com'],
  maggi: ['nestle.in', 'nestle.com'],
  nescafe: ['nestle.in', 'nestle.com'],
  kitkat: ['nestle.in', 'nestle.com'],
  munch: ['nestle.in', 'nestle.com'],
  milkybar: ['nestle.in', 'nestle.com'],
  cerelac: ['nestle.in', 'nestle.com'],
  nestle: ['nestle.in', 'nestle.com'],
  cadbury: ['cadbury.co.in', 'mondelezinternational.com'],
  oreo: ['mondelezinternational.com'],
  bournvita: ['mondelezinternational.com'],
  tang: ['mondelezinternational.com'],
  'coca cola': ['coca-cola.com'],
  coke: ['coca-cola.com'],
  sprite: ['coca-cola.com'],
  fanta: ['coca-cola.com'],
  'thums up': ['coca-cola.com'],
  limca: ['coca-cola.com'],
  'minute maid': ['coca-cola.com'],
  kinley: ['coca-cola.com'],
  haldiram: ['haldirams.com'],
  britannia: ['britannia.co.in', 'britannia.com'],
  parle: ['parleproducts.com', 'parleagro.com'],
  'parle g': ['parleproducts.com'],
  frooti: ['parleagro.com'],
  appy: ['parleagro.com'],
  amul: ['amul.com', 'amul.in'],
  'mother dairy': ['motherdairy.com'],
  dabur: ['dabur.com'],
  bingo: ['itcportal.com'],
  sunfeast: ['itcportal.com'],
  yippee: ['itcportal.com'],
  aashirvaad: ['itcportal.com'],
  itc: ['itcportal.com'],
  tata: ['tataconsumer.com', 'tata.com'],
  'tata sampann': ['tataconsumer.com'],
  'tata tea': ['tataconsumer.com'],
  balaji: ['balajiwafers.com'],
  bikaji: ['bikaji.com'],
  'too yumm': ['tooyumm.com'],
  'yoga bar': ['yogabars.in'],
  epigamia: ['epigamia.com'],
  'country delight': ['countrydelight.in'],
  'milky mist': ['milkymist.com'],
  heritage: ['heritagefoods.in'],
  'kwality wall': ['kwalitywalls.in', 'hul.co.in'],
  magnum: ['kwalitywalls.in', 'hul.co.in'],
  cornetto: ['kwalitywalls.in', 'hul.co.in'],
  kissan: ['hul.co.in'],
  knorr: ['hul.co.in'],
  bru: ['hul.co.in'],
  lipton: ['hul.co.in'],
  horlicks: ['haleon.com'],
  boost: ['haleon.com'],
  complan: ['zyduslife.com'],
  'protein x': ['zyduslife.com'],
  mm: ['mms.com', 'mars.com'],
  aw: ['aw.com'],
  'ben jerry': ['benjerry.com'],
  mars: ['mars.com'],
  'haagen daz': ['haagen-dazs.com', 'haagen-dazs.in'],
}));

function knownManufacturerDomains(brand) {
  const canonical = canonicalBrandText(brand);
  if (!canonical) return [];
  const words = foldLogoAccents(brand)
    .split(/[^a-z0-9]+/).filter(Boolean);
  // Joined and spaced spellings name one known brand, and a
  // longer line starting with the known brand at a word
  // boundary keeps its maker: ThumsUp, Thums Up Zero and
  // Coca Cola India. A subset, Thums or Coca alone, and a
  // longer word that only starts with the brand, Tangy for
  // Tang, prove no maker domain and get no guessed trust.
  const boundaries = new Set();
  let joined = '';
  for (const word of words) { joined += word; boundaries.add(joined.length); }
  const folded = brandJoinedText(brand);
  let best = '';
  for (const key of MANUFACTURER_DOMAINS.keys()) {
    const keyJoined = brandJoinedText(key);
    const exact = folded === keyJoined;
    const linePrefix = joined.startsWith(keyJoined) && boundaries.has(keyJoined.length);
    const suffixLine = ['india', 'zero', 'diet', 'original', 'classic']
      .some(suffix => joined === `${keyJoined}${suffix}`);
    if ((exact || linePrefix || suffixLine)
      && keyJoined.length > brandJoinedText(best).length) best = key;
  }
  return best ? [...MANUFACTURER_DOMAINS.get(best)] : [];
}

export function packetManufacturerDomains(brand) {
  const canonical = canonicalBrandText(brand);
  const token = canonical.replace(/ /g, '');
  // A known brand has a known maker. Guessed brand domains,
  // kurkure.com beside PepsiCo or maggi.com beside Nestle,
  // are never searched as the manufacturer and never trusted
  // as one: a guessed domain can belong to anyone. Only an
  // unknown brand keeps the brand label domain route.
  const known = knownManufacturerDomains(brand);
  if (known.length) return known;
  const domains = [];
  const allGeneric = canonical.split(' ').filter(Boolean)
    .every(word => GENERIC_BRAND_TOKENS.has(word));
  if (token.length >= 3 && !GENERIC_BRAND_TOKENS.has(token) && !allGeneric
    && /^[a-z0-9]+$/.test(token)) {
    domains.push(`${token}.com`, `${token}.in`, `${token}.co.in`);
    // The possessive domain, haldirams.com for Haldiram, and the
    // hyphen form of a two word brand, coca-cola.com.
    if (!token.endsWith('s')) domains.push(`${token}s.com`);
    if (canonical.includes(' ')) domains.push(`${canonical.replace(/ /g, '-')}.com`);
  }
  return [...new Set(domains)].slice(0, 8);
}

function isManufacturerHost(host, brand) {
  return packetManufacturerDomains(brand)
    .some(domain => host === domain || host.endsWith(`.${domain}`));
}

// A grounded source URL is exact. The model URL must be one
// provided result link, allowing only a www prefix or a
// trailing slash difference, and the provided link itself is
// what rides along. A bare retailer homepage may resolve only
// when exactly one provided result sits on that host. An
// invented product path on a real host, or a homepage with
// several same host results, is not grounded. Title only
// grounding with no link keeps the old host proof.
function groundedSourceUrl(sourceUrl, groundingSources = []) {
  if (!groundingSources.length) return sourceUrl;
  const uris = groundingSources
    .map(source => source?.uri || source?.url)
    .filter(uri => typeof uri === 'string' && uri);
  const canonical = value => {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:') return null;
      const host = url.hostname.toLowerCase().replace(/^www\./, '');
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      return `${host}${pathname}${url.search}`;
    } catch { return null; }
  };
  const wanted = canonical(sourceUrl);
  if (!wanted) return null;
  const exact = uris.find(uri => canonical(uri) === wanted);
  if (exact) return exact;
  if (uris.length) {
    try {
      const url = new URL(sourceUrl);
      const bareHomepage = (url.pathname === '/' || url.pathname === '')
        && !url.search && !url.hash;
      if (bareHomepage) {
        const host = url.hostname.toLowerCase().replace(/^www\./, '');
        const sameHost = uris.filter(uri => sourceHost(uri) === host);
        if (sameHost.length === 1) return sameHost[0];
      }
    } catch { /* an unparseable URL is not grounded */ }
    return null;
  }
  const host = sourceHost(sourceUrl);
  const titleGrounded = groundingSources.some(source =>
    normalizePacketText(source?.title) === normalizePacketText(host));
  return titleGrounded ? sourceUrl : null;
}

function reliableSource(candidate, groundingSources = []) {
  const host = sourceHost(candidate.source_url);
  if (!host) return false;
  if (groundingSources.length && !groundedSourceUrl(candidate.source_url, groundingSources)) return false;
  if (RETAIL_HOSTS.some(retail => host === retail || host.endsWith(`.${retail}`))) return true;
  // Manufacturer route: a known maker domain for this brand, or
  // the registrable domain label exactly the brand, at least 3
  // characters and never a generic word. A host that merely
  // contains the brand text, like fakeamul.com or
  // amul.example.com, is not the manufacturer. Subdomains of
  // the real maker or brand domain still count.
  if (isManufacturerHost(host, candidate.brand)) return true;
  // Known brand, guessed domain: no trust. The maker domains
  // above are the only manufacturer route for a known brand.
  if (knownManufacturerDomains(candidate.brand).length) return false;
  const brandToken = canonicalBrandText(candidate.brand).replace(/ /g, '');
  const allGeneric = canonicalBrandText(candidate.brand).split(' ').filter(Boolean)
    .every(word => GENERIC_BRAND_TOKENS.has(word));
  if (brandToken.length < 3 || GENERIC_BRAND_TOKENS.has(brandToken) || allGeneric) return false;
  // The domain carries the possessive form, haldirams.com for the
  // logo Haldiram's. Fold the label through the same canonical
  // form as the brand so both spellings name one manufacturer.
  const hostToken = canonicalBrandText(registrableLabel(host).replace(/-/g, '')).replace(/ /g, '');
  return hostToken === brandToken;
}

// Source name comes from the source host, never from the
// extraction model. A model naming Zepto beside a Blinkit
// link, or inventing a retailer name for a manufacturer
// page, cannot dress the source up as another shop. A
// missing model source name is fine: the host names it.
const SOURCE_NAMES_BY_HOST = [
  ['blinkit.com', 'Blinkit'], ['zepto.com', 'Zepto'], ['zeptonow.com', 'Zepto'],
  ['swiggy.com', 'Swiggy Instamart'], ['instamart.in', 'Swiggy Instamart'],
  ['bigbasket.com', 'BigBasket'], ['amazon.in', 'Amazon India'],
  ['flipkart.com', 'Flipkart'], ['jiomart.com', 'JioMart'], ['dmart.in', 'DMart'],
  ['openfoodfacts.org', 'Open Food Facts'], ['fatsecret.co.in', 'FatSecret'],
  ['goodbite.ai', 'GoodBite'], ['nutrifoodindex.com', 'NutriFoodIndex'],
  ['fitia.app', 'Fitia'], ['shelfpedia.com', 'ShelfPedia'],
];
function sourceNameForHost(host) {
  if (!host) return undefined;
  for (const [suffix, name] of SOURCE_NAMES_BY_HOST) {
    if (host === suffix || host.endsWith(`.${suffix}`)) return name;
  }
  const label = registrableLabel(host).replace(/-/g, ' ').trim();
  return label ? label.replace(/\b\w/g, letter => letter.toUpperCase()) : host;
}

// Zero sugar cola variants keep exact zero nutrition. The
// variant words win in any order. Pepsi Black and Pepsi
// Extra Fizz Zero Sugar are never the sugary regular cola.
export function isZeroSugarDrinkIdentity(value) {
  const text = String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!text) return false;
  if (/\b(?:candy|candies|sweet|sweets|gummy|gummies|lollipop|toffee|chocolate|chewing gum|lozenge|jelly)\b/.test(text)) return false;
  const cola = /\b(?:pepsi|coke|coca cola|cola|sprite|fanta|limca|thums up|soda)\b/.test(text);
  const zeroVariant = /\b(?:black|zero sugar|no sugar|sugar free|zero calorie|diet)\b/.test(text)
    || /\b(?:pepsi|coke|sprite|fanta|cola|soda) zero\b/.test(text);
  if (cola && zeroVariant) return true;
  return /\b(?:diet|zero sugar|sugar free|zero calorie|no sugar) (?:drink|energy drink|lemonade|iced tea)\b/.test(text);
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
  // Multi size products, oats and protein powder sold in
  // 400 g, 1 kg and 2.5 kg, share one per 100 g label.
  // Pack weight stays unknown and nutrition still exact
  // on the serving basis. A printed price selects one
  // size, so multi size never carries a price.
  const multiSize = value.multi_size === true;
  if (value.candidate_weights_g !== undefined
    && (!Array.isArray(value.candidate_weights_g)
      || (multiSize ? value.candidate_weights_g.length < 2 : value.candidate_weights_g.length !== 1))) return null;
  const candidateWeights = [...new Set((Array.isArray(value.candidate_weights_g)
    ? value.candidate_weights_g.map(weight => cleanNumber(weight, 5000, 'gram')).filter(weight => weight > 0)
    : []).map(weight => Math.round(weight * 10) / 10))].sort((a, b) => a - b);
  if (value.candidate_weights_g !== undefined
    && (multiSize ? candidateWeights.length < 2 : candidateWeights.length !== 1)) return null;
  if (multiSize && value.price_inr !== undefined && value.price_inr !== null) return null;
  const brand = cleanText(value.brand, 120);
  const productName = cleanCandidateName(value.product_name, 200) || cleanCandidateName(value.food_name, 200);
  // A truncated long name must not lose a flavour word. The
  // lost flavour could name another SKU so it rejects.
  const rawProductName = typeof value.product_name === 'string' && value.product_name.trim()
    ? value.product_name : value.food_name;
  if (typeof rawProductName === 'string' && productName
    && rawProductName.replace(/\s+/g, ' ').trim().length > 200
    && [...flavourTokensIn(rawProductName)].some(token => !flavourTokensIn(productName).has(token))) {
    return null;
  }
  const variant = cleanText(value.variant, 160);
  const packWeight = cleanNumber(value.pack_weight_g, 5000, 'gram');
  const rawServingSize = cleanNumber(value.serving_size_g, 5000, 'gram');
  // A serving larger than the pack is impossible, so that
  // serving stays unknown. It never rejects an otherwise
  // exact candidate, Open Food Facts rows included.
  const maxCandidateWeight = candidateWeights.length ? Math.max(...candidateWeights) : packWeight;
  const servingSize = rawServingSize !== undefined && maxCandidateWeight !== undefined
    && rawServingSize > maxCandidateWeight + 0.5 ? undefined : rawServingSize;
  // A zero price is a missing price, never a printed price.
  const rawPrice = cleanNumber(value.price_inr, 100000, 'rupee');
  // Paise prices keep two decimals. A price of 19.99 stays
  // 19.99 and never rounds to a whole rupee.
  const price = rawPrice > 0 ? Math.round(rawPrice * 100) / 100 : undefined;
  const sourceUrl = cleanText(value.source_url, 1000);
  const sourceName = sourceNameForHost(sourceHost(sourceUrl));
  if (!brand || !productName || (!multiSize && (!packWeight || packWeight <= 0)) || !sourceName || !sourceUrl) return null;
  const distinctCandidateWeights = multiSize ? [] : candidateWeights.filter(weight => Math.abs(weight - packWeight) > 0.11);
  if (distinctCandidateWeights.length) return null;
  const nutrition = {};
  const per100 = value.nutrition_per_100g && typeof value.nutrition_per_100g === 'object' ? value.nutrition_per_100g : {};
  for (const [key, , max] of NUTRIENTS) {
    const number = cleanNumber(per100[key], max, nutrientUnit(key));
    if (number !== undefined) nutrition[key] = number;
  }
  const exactPack = {};
  const perPack = !multiSize && value.nutrition_per_pack && typeof value.nutrition_per_pack === 'object' ? value.nutrition_per_pack : {};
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
  const capWeight = packWeight || maxCandidateWeight || 100;
  const perPackCap = key => key === 'calories_kcal'
    ? capWeight * 9.5 + 10
    : key === 'sodium_mg'
      ? capWeight * 400
      : capWeight + Math.max(0.5, capWeight * 0.02);
  // The same core numbers cannot be both per 100 g and per pack when
  // one of them cannot fit in this pack. That copy proves the source
  // mixed bases, so the whole candidate is rejected instead of
  // trusting either basis.
  const coreKeys = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'];
  const perPackCopiesPer100 = coreKeys.every(key => {
    const rawPack = cleanNumber(perPack[key], Number.POSITIVE_INFINITY, nutrientUnit(key));
    const rawPer100 = cleanNumber(per100[key], Number.POSITIVE_INFINITY, nutrientUnit(key));
    return rawPack !== undefined && rawPer100 !== undefined && Math.abs(rawPack - rawPer100) <= 0.001;
  }) && coreKeys.some(key => cleanNumber(perPack[key], Number.POSITIVE_INFINITY, nutrientUnit(key)) > perPackCap(key));
  if (perPackCopiesPer100) return null;
  const optionalKeys = NUTRIENTS.map(([key]) => key).filter(key => !coreKeys.includes(key));
  const optionalPerPack = optionalKeys
    .map(key => cleanNumber(perPack[key], perPackCap(key), nutrientUnit(key)))
    .filter(number => number !== undefined);
  // An all zero optional per pack block is a placeholder only
  // when it would erase known nonzero per 100 g values. With
  // no nonzero per 100 g optional to erase, printed exact
  // zeros per pack stay known zeros, never unknown. A printed
  // zero beside other exact optional values, 0 g trans fat on
  // the pack, stays known over a rounded per 100 g value too.
  const optionalPlaceholderBlock = optionalPerPack.length > 1
    && optionalPerPack.every(number => number === 0)
    && optionalKeys.some(key => {
      const per100Value = cleanNumber(per100[key], Number.POSITIVE_INFINITY, nutrientUnit(key));
      return per100Value !== undefined && per100Value !== 0;
    });
  for (const [key] of NUTRIENTS) {
    const number = cleanNumber(perPack[key], perPackCap(key), nutrientUnit(key));
    if (number === undefined) continue;
    if (number === 0
      && cleanNumber(per100[key], Number.POSITIVE_INFINITY, nutrientUnit(key)) !== 0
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
  if (!multiSize && packWeight > 0) {
    for (const [key] of NUTRIENTS) {
      if (exactPack[key] !== undefined && (hasExactPackCore || !coreKeys.includes(key))) {
        nutrition[key] = exactPack[key] * 100 / packWeight;
      }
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
    const convertedPer100 = exactPack[key] * 100 / packWeight;
    const tolerance = key === 'sodium_mg'
      ? Math.max(30, Math.max(convertedPer100, printedPer100) * 0.2)
      : Math.max(0.6, Math.max(convertedPer100, printedPer100) * 0.2);
    if (Math.abs(printedPer100 - convertedPer100) <= tolerance) continue;
    delete exactPack[key];
    if (convertedPer100 === 0) nutrition[key] = printedPer100;
    else delete nutrition[key];
  }
  if (!['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].every(key => nutrition[key] !== undefined)) return null;
  // An all zero core is a placeholder block, not exact
  // nutrition, unless the exact pack itself is a true zero
  // drink: exact per pack zeros for a diet or zero sugar
  // drink stay exact zeros.
  const identityText = `${brand} ${productName} ${variant || ''} ${(Array.isArray(value.claims) ? value.claims : []).join(' ')}`;
  // A cola candy, wine gums or a diet drink flavoured sweet
  // is food, never a true zero drink, however the flavour is
  // named. Only the drink itself keeps exact zeros.
  const candyLike = /\b(?:candy|candies|sweet|sweets|gummy|gummies|lollipop|toffee|chocolate|chewing gum|mint|lozenge|jelly)\b/i.test(identityText);
  const trueZeroDrink = hasExactPackCore && !candyLike
    && coreKeys.every(key => exactPack[key] === 0)
    && isZeroSugarDrinkIdentity(identityText);
  if (nutrition.calories_kcal === 0 && nutrition.protein_g === 0
    && nutrition.carbs_g === 0 && nutrition.fat_g === 0 && !trueZeroDrink) return null;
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
  // Sodium has mass. Sodium grams beside the macro grams must
  // fit in one hundred grams: 30 g sodium with 94 g macros is
  // impossible, so that sodium stays unknown and the exact
  // core stands.
  if (nutrition.sodium_mg !== undefined
    && nutrition.sodium_mg / 1000 + nutrition.protein_g + nutrition.carbs_g + nutrition.fat_g > 102) {
    delete nutrition.sodium_mg;
    delete exactPack.sodium_mg;
  }
  // Atwater energy must roughly match printed calories on
  // both sides. High calories with near zero macros is as
  // impossible as high macros with near zero calories. Fiber
  // inside carbs carries about half the energy of other
  // carbs, so a high fiber pack is not rejected for its
  // honest lower calories. Alcohol calories are the one
  // named exception on the high calorie side.
  const fiberGrams = Math.min(nutrition.fiber_g || 0, nutrition.carbs_g);
  const atwater = nutrition.protein_g * 4
    + (nutrition.carbs_g - fiberGrams) * 4 + fiberGrams * 2
    + nutrition.fat_g * 9;
  // Alcohol calories excuse the Atwater gap only for the
  // drink itself. Non alcoholic beer, alcohol free wine and
  // beer or rum flavoured candy carry no alcohol calories.
  const alcoholCalories = /\b(?:beer|wine|whisky|whiskey|vodka|rum|gin|alcohol|liquor)\b/i.test(identityText)
    && !/\b(?:non[ -]?alcoholic|alcohol[ -]?free|zero alcohol|flavoured|flavored|flavour|flavor|candy|candies|sweet|sweets|gummy|gummies|chocolate|cake|raisin)\b/i.test(identityText)
    && nutrition.calories_kcal > atwater;
  if (!alcoholCalories && Math.max(atwater, nutrition.calories_kcal) > 50
    && Math.abs(atwater - nutrition.calories_kcal) / Math.max(atwater, nutrition.calories_kcal) > 0.35) return null;
  if (hasExactPackCore) {
    for (const key of ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g']) {
      const printedPer100 = cleanNumber(per100[key], key === 'calories_kcal' ? 2000 : 100, nutrientUnit(key));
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
    claims: Array.isArray(value.claims) ? value.claims.slice(0, 32).map(claim => cleanText(claim, 120)).filter(Boolean).slice(0, 8) : [],
    ...(multiSize ? { multi_size: true, candidate_weights_g: candidateWeights } : { pack_weight_g: round1(packWeight) }),
    ...(cleanText(value.ingredients, 600) ? { ingredients: cleanText(value.ingredients, 600) } : {}),
    ...(servingSize ? { serving_size_g: round1(servingSize) } : {}),
    nutrition_per_100g: nutrition,
    ...(Object.keys(exactPack).length ? { nutrition_per_pack: exactPack } : {}),
    source_name: sourceName,
    source_url: sourceUrl,
    source_kind: (() => {
      const host = sourceHost(sourceUrl);
      // Only the real Open Food Facts host earns that badge.
      // A fake host that merely contains the name,
      // openfoodfacts.org.evil.com, never does.
      return host === 'openfoodfacts.org' || host?.endsWith('.openfoodfacts.org')
        ? 'open_food_facts' : sourceKind;
    })(),
    confidence: value.confidence,
  };
  if (!reliableSource(candidate, groundingSources)) return null;
  const groundedUrl = groundedSourceUrl(candidate.source_url, groundingSources);
  if (groundingSources.length && !groundedUrl) return null;
  if (groundedUrl) candidate.source_url = groundedUrl;
  return candidate;
}

const NUTRIENT_EVIDENCE_LABELS = {
  calories_kcal: ['energy', 'calories', 'calorie', 'kcal', 'ऊर्जा', 'एनर्जी', 'कैलोरी'],
  protein_g: ['proteins', 'protein', 'प्रोटीन'],
  carbs_g: ['carbohydrates', 'carbohydrate', 'carbs', 'carb', 'कार्बोहाइड्रेट', 'कार्ब्स'],
  fat_g: ['total fat', 'fat', 'कुल वसा', 'वसा', 'फैट'],
  fiber_g: ['dietary fiber', 'dietary fibre', 'fiber', 'fibre', 'आहार फाइबर', 'फाइबर', 'रेशा'],
  sugar_g: ['total sugars', 'total sugar', 'sugars', 'sugar', 'कुल शर्करा', 'शर्करा', 'चीनी'],
  sodium_mg: ['sodium', 'सोडियम'],
  saturated_fat_g: ['saturated fat', 'saturated fatty acids', 'saturates', 'संतृप्त वसा', 'संतृप्त फैट'],
  trans_fat_g: ['trans fat', 'trans fatty acids', 'transfat', 'ट्रांस वसा', 'ट्रांस फैट'],
  added_sugar_g: ['added sugars', 'added sugar', 'मिलाई गई शर्करा', 'अतिरिक्त शर्करा', 'एडेड शुगर'],
};
// Every nutrient value, core and optional alike, is proven only
// beside its own printed label. The same number elsewhere, a
// price, a weight, a rating or another nutrient, is a
// coincidence and proves nothing. Total sugar never proves
// added sugar, added sugar never proves total sugar, and
// saturated or trans fat never proves total fat.
// A range endpoint or an approximate number is never exact
// proof: energy 500-519 kcal, approx 519 kcal, Rs 20-25 and
// about 56.2 g all stay unproven however close the number is.
// Negated stale similar and prepared basis evidence proves
// nothing for the current exact pack. Old recipe values and
// similar product values are another listing. As prepared
// dry and drained values use another basis from as sold.
function evidenceHeadingBlocked(text) {
  // Values for another product prove nothing for this pack.
  // Competitor and category and generic and homemade and
  // imported and sample sections are another listing.
  // Typical values and average values on this product label
  // stay proof because Indian labels print those words.
  return /\b(?:other|another|different|competitor|rival)\s+(?:product|pack|packet|item|listing|nutrition|values?|brand|flavours?|flavors?|variants?|version|edition)\b/.test(text)
    || /\bcompetitors?\s*(?:nutrition|values?|price|mrp|weight)?\s*[:\-]/.test(text)
    || /\bcategory\s+(?:average|typical|nutrition|values?|product|pack|listing)\b/.test(text)
    || /\b(?:average|typical)\s+(?:category|product category)\b/.test(text)
    || /\bgeneric\s+(?:product|pack|packet|item|listing|nutrition|values?|brand|average|version)\b/.test(text)
    || /\b(?:homemade|home made)\s+(?:product|pack|packet|item|listing|nutrition|values?|version|recipe|alternative)\b/.test(text)
    || /\bimported\s+(?:product|pack|packet|item|listing|nutrition|values?|version|edition|variant)\b/.test(text)
    || /\bsample\s+(?:product|pack|packet|item|listing|nutrition|values?|size|weight|price|mrp)\b/.test(text)
    || /\b(?:other|another|different|competitor|generic|homemade|home made|imported|sample)\s+(?:net\s+)?(?:weight|price|mrp)\b/.test(text)
    || /\b(?:nutrition|values?|price|weight)\s+(?:for|of)\s+(?:an?\s+|the\s+)?(?:other|another|different|competitor|generic|homemade|home made|imported|sample)\b/.test(text)
    || /^\s*(?:other product|competitor|generic|homemade|home made|imported|sample)\s*[:\-]/.test(text)
    || /\b(?:stale|outdated|discontinued)\b/.test(text)
    || /\b(?:old|previous|previously|earlier|former|original)\s+(?:recipe|formula|listing|label|nutrition|values?|version|pack|product)\b/.test(text)
    || /\b(?:recipe|formula|listing|label|nutrition|values?)\s+(?:was\s+|is\s+)?(?:old|previous|stale|outdated|discontinued)\b/.test(text)
    || /\b(?:similar|comparable|lookalike|replica)\s+(?:product|pack|item|listing|nutrition|values?|brand)\b/.test(text)
    || /\b(?:as prepared|as consumed|prepared basis|dry basis|drained basis)\b/.test(text)
    || /\b(?:nutrition|values?)\s+(?:per\s*100\s*(?:g|ml)\s+)?(?:dry|drained|prepared)\b/.test(text)
    || /\bper\s*100\s*(?:g|ml)\s+(?:as prepared|as consumed|dry|drained)\b/.test(text);
}
function evidenceValueBlocked(text, start, end) {
  let clauseStart = 0;
  for (const boundary of text.slice(0, start).matchAll(/[.;|\n](?=\s|$)/g)) {
    clauseStart = boundary.index + 1;
  }
  const prefix = text.slice(clauseStart, start);
  const suffix = text.slice(end, end + 48);
  if (evidenceHeadingBlocked(prefix)) return true;
  if (/\b(?:old|previous|earlier|former|stale|outdated)\s+(?:price|mrp|weight|pack weight|net weight)\b/.test(prefix)) return true;
  if (/\b(?:price|mrp|weight|net weight|pack weight)\s+(?:was\s+|is\s+)?(?:old|previous|stale|outdated)\b/.test(prefix)) return true;
  const label = '(?:energy|calories|calorie|protein|carbohydrate|carbs|fat|fiber|fibre|sugar|sodium|salt|net weight|pack weight|weight|mrp|price|rs|inr)';
  if (new RegExp(`\\b(?:not|never|no longer)\\s+(?:the\\s+|a\\s+)?(?:${label})?(?:\\s+(?:rs|inr|mrp|price|weight))?\\s*[:\\-]?\\s*$`).test(prefix)) return true;
  if (new RegExp(`\\b${label}\\s+(?:is\\s+|was\\s+|are\\s+|were\\s+)?(?:not|never)(?:\\s+(?:rs|inr|mrp|price|weight))?\\s*[:\\-]?\\s*$`).test(prefix)) return true;
  if (/^\s*(?:kcal|kj|kilojoules?|grammes?|grams?|gms?|gm|g|mg|ml|rs\.?|inr)?\s*(?:as prepared|as consumed|dry weight|drained weight|old recipe|stale recipe|stale listing|outdated recipe|outdated listing)\b/.test(suffix)) return true;
  if (/^\s*(?:kcal|kj|kilojoules?|grammes?|grams?|gms?|gm|g|mg|ml|rs\.?|inr)?\s*(?:other product|another product|competitor product|category average|generic values|homemade values|imported pack|sample pack)\b/.test(suffix)) return true;
  if (/^\s*(?:kcal|kj|kilojoules?|grammes?|grams?|gms?|gm|g|mg|ml)?\s*(?:old|previous|stale|outdated)\s+(?:recipe|price|weight|nutrition|listing|label)\b/.test(suffix)) return true;
  return false;
}
const APPROX_OR_BOUND = '(?:~|\u2248|\u00b1|\\+/-|plus or minus|<=|>=|<|>|approx\.?|approximately|about|around|roughly|nearly|near|almost|circa|estimated?|at least|at most|minimum|min\.?|maximum|max\.?|up to|under|below|over|above|more than|less than|no more than|starting at|starting from|starts at|from)';
function exactNumberContext(text, start, end) {
  if (evidenceValueBlocked(text, start, end)) return false;
  const before = text.slice(Math.max(0, start - 36), start);
  const after = text.slice(end, end + 36);
  // Approx and bound words are never exact, with or without
  // a colon: approx: 519 kcal, at least 519 kcal, up to
  // 56.2 g, from Rs 20 and Rs 20 onwards all stay unproven.
  if (new RegExp(`(?:^|\\s)${APPROX_OR_BOUND}\\s*[:\\-]?\\s*$`).test(before)) return false;
  if (/^\s*(?:~|\u2248|\u00b1|approx\.?|approximately|about|around|roughly|nearly|almost|onwards|or more|or less|and above|and below|\+|plus)\b/.test(after)) return false;
  if (/^\s*(?:grammes?|grams?|gms?|gm|g|mg|kcal|cal|ml|rs\.?|inr|₹)?\s*(?:\u00b1|\+\/-|plus or minus)\s*\d/.test(after)) return false;
  if (/^\s*(?:grammes?|grams?|gms?|gm|g|mg|kcal|cal|ml|rs\.?|inr|₹)?\s*(?:onwards|or more|or less|and above|and below|\+)\b/.test(after)) return false;
  if (/\d\s*(?:grammes?|grams?|gms?|gm|g|mg|kcal|cal|ml)?\s*(?:-|\u2013|\u2014|\bto)\s*$/.test(before)) return false;
  if (/^\s*(?:grammes?|grams?|gms?|gm|g|mg|kcal|cal|ml)?\s*(?:-|\u2013|\u2014)\s*\d/.test(after)) return false;
  if (/^\s*(?:grammes?|grams?|gms?|gm|g|mg|kcal|cal|ml)?\s+to\s+\d/.test(after)) return false;
  return true;
}

// An approx or bound heading in the same clause taints its
// values however far the colon sits: approx: nutrition per
// 100 g energy 519, at least protein 6.7 g and approx: Rs 20
// are never exact proof. A separate sentence never taints.
function approxOrBoundClauseBefore(text, index) {
  let start = 0;
  for (const match of text.slice(0, index).matchAll(/[.;|\n](?=\s|$)/g)) start = match.index + 1;
  const clause = text.slice(start, index);
  return /(?:~|\u2248|\u00b1|\+\/-|\bplus or minus\b|\bapprox\.?\b|\bapproximately\b|\babout\b|\baround\b|\broughly\b|\bnearly\b|\bnear\b|\balmost\b|\bcirca\b|\bestimated?\b|\bat least\b|\bat most\b|\bminimum\b|\bmaximum\b|\bup to\b|\bmore than\b|\bless than\b|\bno more than\b)/.test(clause);
}

// Sentence boundaries only: a decimal point in 56.2 is not
// the end of a clause.
function clauseAround(text, start, end) {
  let left = -1;
  for (const match of text.slice(0, start).matchAll(/[.;|\n](?=\s|$)/g)) left = match.index;
  const rightMatch = /[.;|\n](?=\s|$)/.exec(text.slice(end));
  const right = rightMatch ? end + rightMatch.index : text.length;
  return text.slice(left + 1, right);
}

// A multipack piece weight or piece price never proves a
// single pack: pack of 6, 56.2 g each, Rs 20 each, 6 packs of
// 56.2 g and a combo price are another SKU listing. A single
// pack stated in its own sentence still proves itself.
function multipackClause(clause) {
  return /\b(?:pack|box|set|case)\s+of\s+(?:[2-9]|\d{2,}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/.test(clause)
    || /\b(?:[2-9]|\d{2,})\s*[- ]?(?:packs?|packets?|pcs|pieces|bars|bottles|cans|pouches|sachets|boxes|tubs|jars|cartons)\b/.test(clause)
    || /\bmulti\s*-?\s*pack\b|\bcombo\b|\b(?:twin|double)\s+pack\b/.test(clause)
    || /\b(?:promo|promotional|export)\s+(?:pack|edition|offer)?\b|\bbogo\b|\bbuy\b[^.]*\bget\b/.test(clause)
    || /\d+\s*%\s*extra\b|\bextra\s+\d+\s*(?:g|ml)\b[^.]*\bfree\b|\b\d+\s*(?:g|ml)\s+extra\s+free\b/.test(clause)
    || /\beach\b|\bper\s+(?:piece|pc|unit)\b/.test(clause)
    || /\d\s*[x\u00d7*]\s*\d/.test(clause);
}

// The title names the SKU being sold. A multipack, combo,
// promo or export title is another listing however clean the
// snippet sentences look: combo in the title with the weight
// and price in the next sentence still proves no single
// pack. A snippet mention in its own sentence keeps the old
// clause rule, so also available as a combo never blocks a
// single pack stated beside it.
function titleDisqualifiesPacket(item) {
  const title = normalizeGroupedNumbersInText(String(item?.title || '')).toLowerCase();
  if (!title) return false;
  if (/\bnot a (?:combo|multipack|multi pack)\b|\bsingle pack\b/.test(title)
    && !/\b(?:combo|export|promo|bogo)\b/.test(title.replace(/not a (?:combo|multipack|multi pack)/, ''))) return false;
  return multipackClause(title)
    || evidenceHeadingBlocked(title)
    || /^\s*(?:sample|imported|generic|competitor)\b/.test(title)
    || /^\s*(?:homemade|home made)\b(?!\s+style\b)/.test(title)
    || /\b(?:export|promo|promotional)\b/.test(title)
    || /\bbuy\s+(?:one|1|two|2)\b[^.]*\bget\b/.test(title);
}

// Evidence sections belong to a flavour. A nutrition, weight
// or price section headed by another flavour, Vanilla values
// beside a Chocolate candidate, proves nothing for this SKU,
// however exact its numbers are. Sections split on sentence
// marks and flavour headings. An other flavour section stays
// blocked until a section naming the wanted flavour resets
// it. A plain also available mention with no values drops
// alone and never blocks the wanted section after it.
function evidenceItemText(item, allowedFlavourText = null) {
  const raw = `${String(item?.title || '')}\n${String(item?.snippet || '')}`;
  const text = normalizeGroupedNumbersInText(raw).toLowerCase();
  if (allowedFlavourText === null) return ` ${text} `;
  const allowed = flavourTokensIn(allowedFlavourText);
  const flavourWords = [...FLAVOUR_TOKENS].sort((a, b) => b.length - a.length).join('|');
  const headingSplit = new RegExp(`(?=\\b(?:${flavourWords})(?:\\s+(?:flavour|flavor))?\\s*:)`, 'g');
  const segments = text.split(/\n+|(?<=[.;|])\s+/)
    .flatMap(part => part.split(headingSplit))
    // An also available tail naming another flavour drops
    // alone and never opens a section or blocks the wanted
    // values after it, with or without its own values, and
    // a wanted title before the tail still proves itself.
    .flatMap(part => {
      const match = /\b(?:also available|available in|other flavours?|other flavors?|flavours? available|flavors? available)\b/i.exec(part);
      if (!match) return [part];
      const tail = part.slice(match.index);
      const tailOther = [...flavourTokensIn(tail)].some(token => !allowed.has(token));
      if (!tailOther) return [part];
      const head = part.slice(0, match.index).trim();
      return head ? [head] : [];
    });
  const kept = [];
  let otherSection = false;
  let blockedSection = false;
  for (const segment of segments) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    // A stale similar old recipe or prepared basis heading
    // opens a blocked section. Its values prove nothing
    // until a current recipe or current listing heading
    // opens a clean section again.
    const cleanReset = /\b(?:new|current|updated|revised|latest|this|actual|exact)\s+(?:recipe|formula|listing|label|nutrition|values?|pack|product)\b/.test(trimmed);
    const availabilityOnly = /\b(?:also available|available in|other flavours?|other flavors?)\b/.test(trimmed)
      && !/\b(?:energy|calories|protein|carbs?|fat|nutrition|values?|mrp|price|rs|₹)\b/.test(trimmed)
      && !/\d\s*(?:kg|grammes?|grams?|gms?|gm|g|ml|kcal)\b/.test(trimmed);
    if (cleanReset && !evidenceHeadingBlocked(trimmed)) blockedSection = false;
    else if (evidenceHeadingBlocked(trimmed) && !availabilityOnly
      && (/\b(?:other|another|different|competitor|rival)\s+(?:product|pack|packet|item|listing|nutrition|values?|brand|flavours?|flavors?|variants?|version|edition)\b/.test(trimmed)
        || /\bcompetitors?\s*(?:nutrition|values?|price|mrp|weight)?\s*[:\-]/.test(trimmed)
        || /\bcategory\s+(?:average|typical|nutrition|values?|product|pack|listing)\b/.test(trimmed)
        || /\b(?:average|typical)\s+(?:category|product category)\b/.test(trimmed)
        || /\bgeneric\s+(?:product|pack|packet|item|listing|nutrition|values?|brand|average|version)\b/.test(trimmed)
        || /\b(?:homemade|home made)\s+(?:product|pack|packet|item|listing|nutrition|values?|version|recipe|alternative)\b/.test(trimmed)
        || /\bimported\s+(?:product|pack|packet|item|listing|nutrition|values?|version|edition|variant)\b/.test(trimmed)
        || /\bsample\s+(?:product|pack|packet|item|listing|nutrition|values?|size|weight|price|mrp)\b/.test(trimmed)
        || /^\s*(?:other product|competitor|generic|homemade|home made|imported|sample)\s*[:\-]/.test(trimmed)
        || /\b(?:old|previous|previously|earlier|former|original)\s+(?:recipe|formula|listing|label|nutrition|values?|version|pack|product)\b/.test(trimmed)
        || /\b(?:similar|comparable|lookalike|replica)\s+(?:product|pack|item|listing|nutrition|values?|brand)\b/.test(trimmed)
        || /\b(?:as prepared|as consumed|prepared basis|dry basis|drained basis)\b/.test(trimmed)
        || /\bper\s*100\s*(?:g|ml)\s+(?:as prepared|as consumed|dry|drained)\b/.test(trimmed)
        || /^(?:stale|outdated|discontinued)\b/.test(trimmed)
        || /\b(?:stale|outdated|discontinued)\s+(?:nutrition|values?|recipe|formula|listing|label|product|pack)\b/.test(trimmed))) {
      blockedSection = true;
      continue;
    }
    if (blockedSection) continue;
    const flavours = flavourTokensIn(trimmed);
    const other = [...flavours].filter(token => !allowed.has(token));
    const wanted = [...flavours].some(token => allowed.has(token));
    // A flavour word in an ingredient list is not a section
    // heading. Only a heading like segment, flavour at the
    // start, flavour with a colon, or flavour naming the
    // nutrition, weight or price section, opens a section.
    // A plain other flavour mention drops its own segment so
    // its values prove nothing, without blocking what follows.
    const words = normalizePacketText(trimmed).split(' ').filter(Boolean);
    const flavourAt = words.findIndex(word => FLAVOUR_TOKENS.has(word));
    const ingredientList = /^\s*(?:ingredients?|contains|made with)\b/.test(trimmed);
    const servingInstruction = /^\s*(?:serve|best served|serving suggestion|heat|microwave|add hot water)\b/.test(trimmed);
    const headingLike = !ingredientList && !servingInstruction && flavourAt >= 0 && (
      flavourAt <= 3
      || new RegExp(`\\b(?:${[...FLAVOUR_TOKENS].join('|')})(?:\\s+(?:flavour|flavor|variant))?\\s*[:\\-]`).test(trimmed)
      || /\b(?:nutrition|facts|per 100|per pack|per serve|per serving)\b/.test(trimmed)
      || (words.length <= 8 && /\d\s*(?:kg|grammes?|grams?|gms?|gm|g|ml)\b|\b(?:mrp|price|rs|₹)\b/.test(trimmed))
    );
    // A negated flavour heading names what this SKU is not:
    // not vanilla, no vanilla flavour and vanilla not
    // available never open a vanilla section or block the
    // wanted values after them. A negated wanted flavour
    // is the opposite listing and blocks like another one.
    const negatedFlavours = new Set();
    words.forEach((word, index) => {
      if (!FLAVOUR_TOKENS.has(word)) return;
      const canonical = FLAVOUR_SYNONYMS.get(word) || word;
      const before = words.slice(Math.max(0, index - 3), index).join(' ');
      const after = words.slice(index + 1, index + 4).join(' ');
      if (/\b(?:not|no|never|without|non)(?: a| the)?$/.test(before)
        || /^(?:flavour |flavor )?(?:not available|unavailable|not included|not sold|out of stock)\b/.test(after)) {
        negatedFlavours.add(canonical);
      }
    });
    const otherNegated = other.length > 0 && other.every(token => negatedFlavours.has(token));
    const wantedNegated = [...flavours].some(token => allowed.has(token) && negatedFlavours.has(token));
    if (otherNegated && !wantedNegated) {
      if (!wanted) continue;
      // Wanted values in the same segment stand. The negated
      // other flavour word alone never blocks them.
      if (headingLike) otherSection = false;
      if (!otherSection) kept.push(trimmed);
      continue;
    }
    if (wantedNegated && headingLike) {
      otherSection = true;
      continue;
    }
    if (other.length && !wanted) {
      // An ingredient list naming cocoa or vanilla as an
      // ingredient is this product list, never a flavour
      // section. It stands unless another flavour section
      // is already open.
      if (ingredientList && !otherSection) {
        kept.push(trimmed);
        continue;
      }
      // A descriptor flavour sentence drops alone. It never
      // opens another flavour section and the nutrition
      // heading after it resets to this product.
      const descriptorFlavour = !otherSection && words.length >= 5
        && !trimmed.includes(':')
        && /\b(?:flavour|flavor|taste|notes?|hint|touch|aroma|bursting|infused|in every)\b/.test(trimmed)
        && !/\b(?:nutrition|energy|calories|protein|carbohydrates?|carbs|fat|fiber|fibre|sugar|sodium|mrp|price)\b/.test(trimmed);
      if (descriptorFlavour) continue;
      if (servingInstruction && !otherSection
        && /\b(?:energy|calories|protein|nutrition|mrp|price|rs|₹)\b|\d\s*(?:kg|grammes?|grams?|gms?|gm|g|ml|kcal)\b/.test(trimmed)) {
        kept.push(trimmed);
        continue;
      }
      const availabilityOnly = /\b(?:also available|available in|other flavours?|other flavors?)\b/.test(trimmed)
        && !/\b(?:energy|calories|protein|carbs?|fat|fiber|fibre|sugar|sodium|nutrition|mrp|price|rs|₹)\b/.test(trimmed)
        && !/\d\s*(?:kg|grammes?|grams?|gms?|gm|g|ml|kcal)\b/.test(trimmed);
      if (!availabilityOnly && headingLike) otherSection = true;
      continue;
    }
    if (other.length && wanted) {
      if (ingredientList && !otherSection) {
        kept.push(trimmed);
        continue;
      }
      // A comparison heading names both flavours. Its values
      // belong to neither side clearly, so the section and
      // what follows it stay blocked until a wanted section.
      // An ingredient list naming both drops alone.
      if (headingLike) otherSection = true;
      continue;
    }
    // Only a wanted flavour heading reopens the section. A
    // wanted flavour word inside another flavour section, an
    // ingredient mention, never reopens it.
    if (wanted && headingLike) otherSection = false;
    if (otherSection) continue;
    kept.push(trimmed);
  }
  return ` ${kept.join('. ')} `;
}

// Nutrition basis is part of the proof. Values printed per
// serving or per pack never prove a per 100 g candidate, and
// per 100 g values never prove a per pack candidate, unless
// the two bases are the same amount: a 100 g pack, a 100 g
// serving, or a serving that is the whole pack. An unlabelled
// nutrition list keeps the old reading only when the source
// names no basis at all.
function nutritionBasisContexts(item, value, allowedFlavourText = null) {
  const text = evidenceItemText(item, allowedFlavourText);
  // Basis headings print in many forms: per-serving, values
  // per serve, nutrition / serving, a 28.1 g serving heading,
  // serving nutrition:, pack nutrition:, each pack contains
  // and per container. Every form names its basis, so values
  // under a serving or pack heading never prove per 100 g.
  const counted = '(?:serving|serve|portion|scoops?|cups?|tablespoons?|tbsp|teaspoons?|tsp)';
  const markerPattern = new RegExp(
    `\\bper[-\\s]*100\\s*(?:grammes?|grams?|gms?|gm|g|ml)\\b|\\/\\s*100\\s*(?:grammes?|grams?|gms?|gm|g|ml)\\b|\\b100\\s*(?:grammes?|grams?|gms?|gm|g|ml)\\s+basis\\b|\\b(?:for|in)\\s+(?:each\\s+|the\\s+|a\\s+)?100\\s*(?:grammes?|grams?|gms?|gm|g|ml)\\b`
    + `|\\bper[-\\s]+(\\d+(?:\\.\\d+)?)\\s*(?:grammes?|grams?|gms?|gm|g|ml)\\s+${counted}\\b`
    + `|(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*(?:grammes?|grams?|gms?|gm|g|ml)\\s+${counted}\\s*(?::|\\(|nutrition|facts|values|amounts)`
    + `|\\bper[-\\s]+${counted}\\b|\\/\\s*${counted}\\b`
    + `|\\b(?:each|whole|entire|full|one|1|2|two)\\s+${counted}\\b`
    + `|\\b(?:in|for)\\s+(?:each|a|one|the)\\s+${counted}\\b`
    + `|\\b${counted}(?:\\s+(?:nutrition|facts|values|amounts))?\\s*:`
    + `|\\bper[-\\s]+(?:pack|packet|bottle|can|bar|pouch|sachet|tub|box|container)\\b|\\/\\s*(?:pack|packet|container)\\b`
    + `|\\b(?:each|whole|entire|full)\\s+(?:pack|packet|bottle|can|bar|pouch|container)\\b`
    + `|\\b(?:in|for)\\s+(?:each|the\\s+whole|a\\s+whole|the|a|one)\\s+(?:pack|packet|bottle|can|bar|pouch|container)\\b`
    + `|\\bone\\s+(?:pack|packet|bottle|can|bar|pouch|container)\\s+contains\\b`
    + `|\\b(?:pack|packet|container)(?:\\s+(?:nutrition|facts|values|amounts))\\s*:`
    + `|\\b(?:for|in)\\s+(?:the\\s+|a\\s+)?\\d+(?:\\.\\d+)?\\s*(?:kg|grammes?|grams?|gms?|gm|g|ml|litres?|liters?|l)\\s+(?:pack|packet|bottle|can|box|size)\\b`
    + `|(?<![\\d.])\\d+(?:\\.\\d+)?\\s*(?:kg|grammes?|grams?|gms?|gm|g|ml|litres?|liters?|l)\\s+(?:pack|packet|bottle|can|box|size)(?:\\s+(?:nutrition|facts|values|amounts))?\\s*:`
    + `|\\b(?:other|another|bigger|smaller|family|jumbo)\\s+size\\b[^.:]{0,40}:`
    + `|\\bper[-\\s]+(?:piece|pc|unit|cookie|biscuit)\\b|\\/\\s*(?:piece|pc|unit)\\b|\\beach\\s+(?:piece|pc|unit)\\b`
    + `|\\bper[-\\s]+(\\d+(?:\\.\\d+)?)\\s*(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|litres?|liters?|l|ml|millilitres?|milliliters?|cl|centilitres?|centiliters?|fluid ounces?|fl\\s*oz|ounces?|oz)\\b`
    + `|प्रति\\s*100\\s*(?:ग्राम|ग्रा|मिलीलीटर|मिली|ml|g)|प्रति\\s*(?:पैक|पैकेट)|प्रति\\s*(?:सर्विंग|परोस|सर्व)|(?:सर्विंग|परोस)\\s*(?:पोषण|मूल्य)?\\s*:`,
    'g',
  );
  const markers = [];
  for (const match of text.matchAll(markerPattern)) {
    const marker = match[0];
    let type = 'other';
    const servingGrams = Number(match[1] || match[2]);
    if (/^(?:per[-\s]*100\s*(?:grammes?|grams?|gms?|gm|g|ml)|\/\s*100\s*(?:grammes?|grams?|gms?|gm|g|ml)|100\s*(?:grammes?|grams?|gms?|gm|g|ml)\s+basis|(?:for|in)\s+(?:each\s+|the\s+|a\s+)?100\s*(?:grammes?|grams?|gms?|gm|g|ml))\b/.test(marker)
      || (servingGrams > 0 && Math.abs(servingGrams - 100) <= 0.11
        && /serving|serve|portion|scoop|cup|tablespoon|tbsp|teaspoon|tsp/.test(marker))) type = 'per100';
    else if (/^प्रति\s*100\s*(?:ग्राम|ग्रा|मिलीलीटर|ml|g)/.test(marker)) type = 'per100';
    else if (/serving|serve|portion|scoop|cup|tablespoon|tbsp|teaspoon|tsp|प्रति\s*(?:सर्विंग|परोस|सर्व)|(?:सर्विंग|परोस)/.test(marker)) type = 'serving';
    else if (/piece|pc|unit|cookie|biscuit/.test(marker)) type = 'piece';
    else if (/pack|packet|bottle|can|bar|pouch|sachet|tub|box|container|प्रति\s*(?:पैक|पैकेट)/.test(marker)) type = 'pack';
    else if (match[3]) {
      const grams = Number(match[3]) * (PLAIN_UNIT_FACTORS.gram[match[4].replace(/\s+/g, ' ')] || 1);
      if (Math.abs(grams - 100) <= 0.11) type = 'per100';
      else if (value?.pack_weight_g && Math.abs(grams - value.pack_weight_g) <= Math.max(0.11, value.pack_weight_g * 0.01)) type = 'pack';
      else if (value?.serving_size_g && Math.abs(grams - value.serving_size_g) <= Math.max(0.11, value.serving_size_g * 0.01)) type = 'serving';
    }
    // A negated basis, not per 100 g but per serving, names
    // no basis for its values. It still blocks the unlabelled
    // reading, so its section is other, never per 100 g.
    const beforeMarker = text.slice(Math.max(0, match.index - 20), match.index);
    if (/\b(?:not|no|never|isn'?t|aren'?t)\s*$/.test(beforeMarker)) type = 'other';
    // An other size section is another SKU size, however
    // exact its optional values look: 200 g pack nutrition,
    // per pack (200 g) and other size 200 g values never
    // prove this 56.2 g pack core or optional values. The
    // same size named in the heading stands as this pack.
    {
      let clauseStart = 0;
      for (const boundary of text.slice(0, match.index).matchAll(/[.;|\n](?=\s|$)/g)) {
        clauseStart = boundary.index + 1;
      }
      const afterMarker = /^\s*\(\s*\d+(?:\.\d+)?\s*(?:kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|ml|cl|centilitres?|centiliters?|fluid ounces?|fl\s*oz|ounces?|oz|litres?|liters?|l)\s*\)/
        .exec(text.slice(match.index + marker.length))?.[0] || '';
      const heading = `${text.slice(clauseStart, match.index + marker.length)}${afterMarker}`;
      if (evidenceHeadingBlocked(heading)
        || evidenceHeadingBlocked(text.slice(match.index, match.index + marker.length + 36))) type = 'other';
      const sizeUnit = '(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|ml|cl|centilitres?|centiliters?|fluid ounces?|fl\\s*oz|ounces?|oz|litres?|liters?|l)';
      const sizeFigures = [
        ...heading.matchAll(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${sizeUnit}\\s+(?:pack|packet|bottle|can|box|size)\\b`, 'g')),
        ...heading.matchAll(new RegExp(`\\b(?:pack|packet|bottle|can|box|size|also available|available in|other size|another size)\\b[^0-9]{0,18}(\\d+(?:\\.\\d+)?)\\s*${sizeUnit}\\b`, 'g')),
        ...heading.matchAll(new RegExp(`\\(\\s*(\\d+(?:\\.\\d+)?)\\s*${sizeUnit}\\s*\\)\\s*$`, 'g')),
      ].map(figure => Number(figure[1]) * (PLAIN_UNIT_FACTORS.gram[figure[2].replace(/\s+/g, ' ')] || 1));
      const packWeight = Number(value?.pack_weight_g) || 0;
      const servingWeight = Number(value?.serving_size_g) || 0;
      const otherSize = /\b(?:other|another|bigger|smaller|family|jumbo)\s+size\b/.test(heading)
        || sizeFigures.some(grams => packWeight > 0
          && Math.abs(grams - packWeight) > Math.max(0.6, packWeight * 0.02)
          && Math.abs(grams - 100) > 0.11
          && !(servingWeight > 0 && Math.abs(grams - servingWeight) <= Math.max(0.6, servingWeight * 0.02))
          && /\b(?:pack|packet|bottle|can|box|size|also available|available in)\b/.test(heading));
      if (otherSize) type = 'other';
      else if (type === 'other' && /\b(?:pack|packet|bottle|can|box|size)\b/.test(marker)
        && sizeFigures.some(grams => packWeight > 0
          && Math.abs(grams - packWeight) <= Math.max(0.6, packWeight * 0.02))) type = 'pack';
    }
    // An availability mention is not a nutrition basis: also
    // available in a pack of 6 names another SKU option, and
    // a single pack stated beside it still proves itself on
    // its own weight, price and unlabelled values. The same
    // words heading values, in a pack: energy 292, or after
    // them, energy 292 in a pack, stay a pack basis.
    if (/^(?:in|for)\s+(?:each|the\s+whole|a\s+whole|the|a|one)\s+(?:pack|packet|bottle|can|bar|pouch|container|serving|serve|portion)\b/.test(marker)) {
      let clauseStart = 0;
      for (const boundary of text.slice(0, match.index).matchAll(/[.;|\n](?=\s|$)/g)) {
        clauseStart = boundary.index + 1;
      }
      const clauseBefore = text.slice(clauseStart, match.index);
      if (/\b(?:also\s+available|available|comes?|sold|also)\b/.test(clauseBefore)
        && !/\b(?:energy|calories|protein|carbohydrate|carbs|fat|nutrition|values?)\b/.test(clauseBefore)) continue;
    }
    markers.push({ type, index: match.index, end: match.index + marker.length });
  }
  // A transposed table names nutrients as columns and basis
  // as rows. Values map by column order under each basis
  // row. Approx rows and other size rows and other flavour
  // headings prove nothing.
  const transposedContexts = () => {
    const found = [];
    const labelHits = [];
    for (const [key, labels] of Object.entries(NUTRIENT_EVIDENCE_LABELS)) {
      for (const label of labels) {
        const pattern = new RegExp(`(?<![a-z])${label.replace(/ /g, '\\s+')}(?![a-z])`, 'g');
        for (const match of text.matchAll(pattern)) {
          labelHits.push({ key, label, index: match.index, end: match.index + match[0].length });
        }
      }
    }
    labelHits.sort((a, b) => a.index - b.index || b.label.length - a.label.length);
    const hits = [];
    for (const hit of labelHits) {
      if (hits.some(kept => hit.index < kept.end && kept.index < hit.end)) continue;
      hits.push(hit);
    }
    const allowedFlavours = flavourTokensIn(allowedFlavourText || '');
    const packWeight = Number(value?.pack_weight_g) || 0;
    const servingWeight = Number(value?.serving_size_g) || 0;
    const unit = '(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|ml|millilitres?|milliliters?|cl|centilitres?|centiliters?|fluid ounces?|fl\\s*oz|ounces?|oz|litres?|liters?|l)';
    const rowLabel = new RegExp(
      `^(?:per[-\\s]*100\\s*(?:grammes?|grams?|gms?|gm|g|ml)\\b`
      + `|per[-\\s]+(?:pack|packet|container|serving|serve|portion|piece)\\b`
      + `|(\\d+(?:\\.\\d+)?)\\s*${unit}\\s+(?:pack|packet|bottle|can|box|size|serving|serve|portion)\\b`
      + `|(\\d+(?:\\.\\d+)?)\\s*${unit}(?![a-z])(?=\\s*[:\\-]?\\s*\\d)`
      + `|(?:pack|packet|container|serving|serve|portion|piece)\\b(?=\\s*[:\\-]?\\s*\\d))`,
    );
    for (let startAt = 0; startAt < hits.length; startAt += 1) {
      const header = [hits[startAt]];
      for (let at = startAt + 1; at < hits.length; at += 1) {
        const gap = text.slice(header.at(-1).end, hits[at].index);
        if (gap.length > 24 || !/^[\s|,:/()a-z]*$/.test(gap)
          || /\b(?:per|pack|serving|serve|portion|nutrition|values?|basis)\b/.test(gap)
          || header.some(entry => entry.key === hits[at].key)) break;
        header.push(hits[at]);
      }
      const coreKeys = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'];
      if (header.length < 4 || !coreKeys.every(key => header.some(entry => entry.key === key))) continue;
      const headerStart = header[0].index;
      const headerEnd = header.at(-1).end;
      let clauseStart = 0;
      for (const boundary of text.slice(0, headerStart).matchAll(/[.;|\n](?=\s|$)/g)) {
        clauseStart = boundary.index + 1;
      }
      const headingClause = text.slice(clauseStart, headerEnd);
      const otherFlavour = [...flavourTokensIn(headingClause)]
        .some(token => !allowedFlavours.has(token));
      const otherSizeHeading = [...headingClause.matchAll(
        new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${unit}\\s+(?:pack|packet|bottle|can|box|size)\\b`, 'g'),
      )].some(figure => {
        const grams = Number(figure[1]) * (PLAIN_UNIT_FACTORS.gram[figure[2].replace(/\s+/g, ' ')] || 1);
        return packWeight > 0 && Math.abs(grams - packWeight) > Math.max(0.6, packWeight * 0.02)
          && Math.abs(grams - 100) > 0.11;
      });
      if (otherFlavour || otherSizeHeading || evidenceHeadingBlocked(headingClause)) continue;
      let pos = headerEnd;
      for (let rowAt = 0; rowAt < 6; rowAt += 1) {
        const rest = text.slice(pos, pos + 900);
        const lead = /^[\s|,:/()a-z]{0,24}?(?=(?:per[-\s]*100|per[-\s]+(?:pack|packet|container|serving|serve|portion|piece)|\d|pack\b|packet\b|serving\b|serve\b|portion\b|piece\b|approx\b|about\b|around\b|roughly\b|~|≈))/.exec(rest);
        if (!lead) break;
        const labelAt = pos + lead[0].length;
        const labelText = text.slice(labelAt, labelAt + 80);
        const approxRow = /(?:~|≈|±|\bapprox\.?\b|\bapproximately\b|\babout\b|\baround\b|\broughly\b|\bnearly\b|\balmost\b)/.test(
          text.slice(pos, labelAt + 24),
        ) || approxOrBoundClauseBefore(text, labelAt)
          || evidenceHeadingBlocked(text.slice(pos, labelAt + 48));
        const labelMatch = rowLabel.exec(labelText);
        if (!labelMatch) break;
        const label = labelMatch[0];
        let type = 'other';
        if (/^per[-\s]*100/.test(label)) type = 'per100';
        else if (/^per[-\s]+(?:serving|serve|portion)/.test(label)) type = 'serving';
        else if (/^per[-\s]+piece/.test(label) || /^piece/.test(label)) type = 'piece';
        else if (/^per[-\s]+(?:pack|packet|container)/.test(label)
          || /^(?:pack|packet|container)\b/.test(label)) type = 'pack';
        else if (/^(?:serving|serve|portion)\b/.test(label)) type = 'serving';
        else {
          const amount = Number(labelMatch[1] || labelMatch[3]);
          const amountUnit = labelMatch[2] || labelMatch[4] || '';
          const grams = amount * (PLAIN_UNIT_FACTORS.gram[amountUnit.replace(/\s+/g, ' ')] || 1);
          if (Math.abs(grams - 100) <= 0.11) type = 'per100';
          else if (packWeight > 0 && Math.abs(grams - packWeight) <= Math.max(0.6, packWeight * 0.02)) type = 'pack';
          else if (servingWeight > 0 && Math.abs(grams - servingWeight) <= Math.max(0.6, servingWeight * 0.02)) type = 'serving';
        }
        let valuePos = labelAt + label.length;
        const paren = /^\s*\(\s*\d+(?:\.\d+)?\s*(?:kg|grammes?|grams?|gms?|gm|g|ml|cl|centilitres?|centiliters?|fluid ounces?|fl\s*oz|ounces?|oz)\s*\)/.exec(text.slice(valuePos));
        if (paren) valuePos += paren[0].length;
        const rowText = text.slice(valuePos, valuePos + 320);
        const numbers = [...rowText.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(kcal|mg|grammes?|grams?|g|%)?/g)]
          .filter(entry => entry[2] !== '%');
        const values = numbers.slice(0, header.length);
        if (values.length < header.length) break;
        const lastValue = values.at(-1);
        const rowEnd = valuePos + lastValue.index + lastValue[0].length;
        const rangeRow = /\d\s*(?:-|\u2013|\u2014|\bto\b)\s*\d/.test(text.slice(valuePos, rowEnd + 12));
        if (!approxRow && !rangeRow && type !== 'other') {
          found.push({
            type,
            text: header.map((entry, columnAt) => {
              const canonical = NUTRIENT_EVIDENCE_LABELS[entry.key][0];
              return `${canonical} ${values[columnAt][1]} ${values[columnAt][2] || ''}`;
            }).join('. '),
          });
        }
        pos = rowEnd;
      }
      startAt += header.length - 1;
    }
    return found;
  };
  if (!markers.length) {
    const transposed = transposedContexts();
    return transposed.length ? transposed : [{ type: 'unknown', text }];
  }
  const columnSequences = [];
  for (let firstAt = 0; firstAt < markers.length; firstAt += 1) {
    const columns = [firstAt];
    for (let at = firstAt + 1; at < markers.length; at += 1) {
      const gap = text.slice(markers[columns.at(-1)].end, markers[at].index);
      const gapWithoutServingGrams = gap.replace(/\(\s*\d+(?:\.\d+)?\s*(?:kg|grammes?|grams?|gms?|gm|g|ml|ग्राम)\s*\)/g, ' ');
      if (gap.length > 70 || /\d/.test(gapWithoutServingGrams) || /[.;\n]/.test(gapWithoutServingGrams)
        || /\b(?:energy|calories|protein|carbohydrate|carbs|fat|fiber|fibre|sugar|sodium)\b|ऊर्जा|प्रोटीन|कार्बोहाइड्रेट|वसा|शर्करा|सोडियम/.test(gap)) break;
      columns.push(at);
    }
    if (columns.length > 1) {
      columnSequences.push(columns);
      firstAt += columns.length - 1;
    }
  }
  const columnMarkerIndexes = new Set(columnSequences.flat());
  const contexts = [];
  // A basis named after its values in the same sentence,
  // energy 519 kcal per 100 g, still names that basis.
  const first = markers[0];
  let sentenceStart = -1;
  for (const match of text.slice(0, first.index).matchAll(/[.;|\n](?=\s|$)/g)) sentenceStart = match.index;
  const beforeFirst = text.slice(sentenceStart + 1, first.index);
  if (/\d/.test(beforeFirst)) contexts.push({ type: first.type, text: `${beforeFirst} ${text.slice(first.index, first.end)}` });
  // A basis declaration in its own sentence after the
  // values, energy 519 kcal protein 6.7 g. All values are
  // per 100 g, names the basis of the sentence before it.
  // It never reassigns values an earlier marker already
  // claimed, and a declaration with its own values after it
  // keeps the normal heading reading.
  markers.forEach((marker, index) => {
    let start = -1;
    for (const boundary of text.slice(0, marker.index).matchAll(/[.;|\n](?=\s|$)/g)) {
      if (!/[.;|]/.test(text[boundary.index + 1] || '')) start = boundary.index;
    }
    const declaration = text.slice(start + 1, marker.index);
    const afterMarker = text.slice(marker.end, markers[index + 1]?.index ?? text.length);
    if (start > 0 && !/\d/.test(declaration)
      && (/\b(?:values?|basis|nutrition|amounts?|figures?)\b/.test(declaration)
        || /^\s*(?:basis|values?)\b/.test(afterMarker))
      && !/\b(?:energy|calories|protein|carbohydrate|carbs|fat)\b[^.]{0,24}\d/.test(afterMarker)) {
      let previousStart = -1;
      for (const boundary of text.slice(0, start).matchAll(/[.;|\n](?=\s|$)/g)) {
        // Joined segments can double the sentence mark,
        // values g.. all values. The first mark ends the
        // values sentence, never an empty sentence after it.
        if (boundary.index < start - 1 && !/[.;|]/.test(text[boundary.index + 1] || '')) {
          previousStart = boundary.index;
        }
      }
      const previous = text.slice(previousStart + 1, start);
      const earlierMarker = markers.slice(0, index)
        .some(other => other.index > previousStart && other.index < start);
      if (!earlierMarker && /\d/.test(previous)) {
        contexts.push({ type: marker.type, text: `${previous} ${text.slice(marker.index, marker.end)}` });
      }
    }
    if (!columnMarkerIndexes.has(index)) {
      contexts.push({
        type: marker.type,
        text: `${approxOrBoundClauseBefore(text, marker.index) ? 'approx: ' : ''}${text.slice(marker.index, markers[index + 1]?.index ?? text.length)}`,
      });
    }
  });
  for (const sequence of columnSequences) {
    const columns = sequence.map(at => markers[at]);
    const rowsStart = columns.at(-1).end;
    const rowsEnd = markers[sequence.at(-1) + 1]?.index ?? Math.min(text.length, rowsStart + 1600);
    const rowsText = text.slice(rowsStart, rowsEnd);
    const labelRows = [];
    for (const labels of Object.values(NUTRIENT_EVIDENCE_LABELS)) {
      for (const label of labels) {
        const pattern = new RegExp(`(?<![a-z])${label.replace(/ /g, '\\s+')}(?![a-z])`, 'g');
        for (const match of rowsText.matchAll(pattern)) {
          labelRows.push({ label, index: match.index, end: match.index + match[0].length });
        }
      }
    }
    labelRows.sort((a, b) => a.index - b.index || b.label.length - a.label.length);
    const rows = [];
    for (const row of labelRows) {
      if (rows.some(kept => row.index < kept.end && kept.index < row.end)) continue;
      rows.push(row);
    }
    const columnTexts = columns.map(() => []);
    // A compound heading names one basis in two ways and its
    // rows carry one value. That value stands under every
    // named basis. A real two column table carries two
    // values and each value stays in its own column. An
    // approx heading or an other size column blocks the
    // one value reading.
    const headingApprox = approxOrBoundClauseBefore(text, columns[0].index)
      || evidenceHeadingBlocked(text.slice(Math.max(0, columns[0].index - 80), rowsStart))
      || /(?:~|≈|±|\bapprox\.?\b|\bapproximately\b|\babout\b|\baround\b|\broughly\b|\bnearly\b|\balmost\b)/
        .test(text.slice(columns[0].index, rowsStart));
    const unionAllowed = !headingApprox
      && columns.every(column => ['per100', 'pack', 'serving', 'piece'].includes(column.type));
    rows.forEach((row, rowAt) => {
      const segment = rowsText.slice(row.end, rows[rowAt + 1]?.index ?? rowsText.length);
      if (headingApprox) return;
      if (/(?:~|≈|±|\bapprox\.?\b|\bapproximately\b|\babout\b|\baround\b|\broughly\b)/.test(segment.slice(0, 40))) return;
      if (/\d\s*(?:-|\u2013|\u2014|\bto\b)\s*\d/.test(segment.slice(0, 60))) return;
      const unitMatch = /^\s*\(\s*(kcal|mg|grammes?|grams?|g|ग्राम|मिलीग्राम|मिलीलीटर|मिली|किलो कैलोरी|कैलोरी)\s*\)/.exec(segment);
      const unit = unitMatch ? unitMatch[1] : '';
      const values = [...segment.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(kcal|mg|grammes?|grams?|g|ग्राम|मिलीग्राम|मिलीलीटर|मिली|किलो कैलोरी|कैलोरी|%)?/g)]
        .filter(value => value[2] !== '%')
        .slice(0, columns.length);
      if (values.length === 1 && unionAllowed) {
        columnTexts.forEach(columnText => {
          columnText.push(`${row.label} ${values[0][1]} ${values[0][2] || unit}`);
        });
        return;
      }
      if (values.length < columns.length) return;
      values.forEach((value, columnAt) => {
        columnTexts[columnAt].push(`${row.label} ${value[1]} ${value[2] || unit}`);
      });
    });
    columns.forEach((column, columnAt) => {
      if (columnTexts[columnAt].length) {
        contexts.push({ type: column.type, text: columnTexts[columnAt].join('. ') });
      }
    });
  }
  contexts.push(...transposedContexts());
  return contexts;
}

function labeledNutrientEvidence(item, key, value, contexts = null, allowedFlavourText = null) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (contexts) return contexts.some(context => labeledNutrientEvidence(context.text, key, value));
  const text = typeof item === 'string' ? item
    : evidenceItemText(item, allowedFlavourText);
  const tolerance = nutrientEvidenceTolerance(key, value);
  const close = number => Math.abs(number - value) <= tolerance;
  // Sodium in milligrams is proven by its printed conversions
  // too: salt grams times 400, salt milligrams times 0.4 and
  // sodium grams times 1000. The prompt orders that conversion
  // when a source gives salt and no sodium, so the evidence
  // check must accept the salt grams it told the model to use.
  // A salt claim with no number, no added salt, proves nothing.
  // Energy in kilojoules is the same printed energy:
  // 2172 kJ is 519 kcal. The conversion proves the kcal
  // value beside its energy label, never a bare kJ number
  // elsewhere, and an approx kJ value is never exact.
  if (key === 'calories_kcal') {
    const kjPatterns = [
      /\b(?:energy|calories|calorie)\s*[:\-]?\s*(?:\([^)]{0,14}\)\s*)?(\d+(?:\.\d+)?)\s*(?:kj|kilojoules?)\b/g,
      /(?<![\d.])(\d+(?:\.\d+)?)\s*(?:kj|kilojoules?)\b/g,
    ];
    for (const pattern of kjPatterns) {
      for (const match of text.matchAll(pattern)) {
        if (!close(Number(match[1]) / 4.184)) continue;
        const start = match.index + match[0].lastIndexOf(match[1]);
        if (approxOrBoundClauseBefore(text, match.index)) continue;
        if (exactNumberContext(text, start, start + match[1].length)) return true;
      }
    }
  }
  if (key === 'sodium_mg') {
    const conversions = [
      [/\bsalt\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(grammes?|grams?|gms?|gm|g|milligrams?|mg)\b/g,
        (number, unit) => unit.startsWith('m') ? number * 0.4 : number * 400],
      [/(?<![\d.])(\d+(?:\.\d+)?)\s*(grammes?|grams?|gms?|gm|g|milligrams?|mg)\s+(?:of\s+)?salt\b/g,
        (number, unit) => unit.startsWith('m') ? number * 0.4 : number * 400],
      [/\bsodium\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(grammes?|grams?|gms?|gm|g)\b/g,
        number => number * 1000],
      [/(?<![\d.])(\d+(?:\.\d+)?)\s*(grammes?|grams?|gms?|gm|g)\s+(?:of\s+)?sodium\b/g,
        number => number * 1000],
      [/नमक\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(ग्राम|ग्रा|मिलीग्राम)/g,
        (number, unit) => unit === 'मिलीग्राम' ? number * 0.4 : number * 400],
      [/सोडियम\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(ग्राम|ग्रा)/g,
        number => number * 1000],
    ];
    for (const [pattern, convert] of conversions) {
      for (const match of text.matchAll(pattern)) {
        if (!close(convert(Number(match[1]), match[2] || 'g'))) continue;
        const start = match.index + match[0].lastIndexOf(match[1]);
        const before = text.slice(Math.max(0, match.index - 20), match.index);
        if (/(?:~|≈|±|\+\/-|\bapprox\.?|\bapproximately|\babout|\baround|\broughly|\bnearly|\bnear|\balmost|\bno|\bnot|\bnever|\bwithout|\bstale|\bold|\bprevious)\s*$/.test(before)) continue;
        if (exactNumberContext(text, start, start + match[1].length)) return true;
      }
    }
  }
  for (const label of NUTRIENT_EVIDENCE_LABELS[key] || []) {
    const pattern = new RegExp(`(?<![a-z])${label.replace(/ /g, '\\s+')}(?![a-z])`, 'g');
    for (const match of text.matchAll(pattern)) {
      const index = match.index;
      const beforeLabel = text.slice(Math.max(0, index - 16), index);
      if (approxOrBoundClauseBefore(text, index)) continue;
      if (key === 'sugar_g' && /(?:added|मिलाई गई|अतिरिक्त)\s*$/.test(beforeLabel)) continue;
      if (key === 'fat_g' && /(?:saturated|trans|संतृप्त|ट्रांस)\s*$/.test(beforeLabel)) continue;
      // Label first: protein 6.7 g, energy (kcal): 519. Only a
      // short filler may stand between label and number, so a
      // missing value never borrows the next nutrient number.
      const after = text.slice(index + match[0].length, index + match[0].length + 32);
      const afterMatch = /^[\s:=()\-]*(?:\([^)]{0,14}\)\s*)?(?:content|value|amount|is|of)?[\s:=()\-]*(\d+(?:\.\d+)?)/.exec(after);
      if (afterMatch && close(Number(afterMatch[1]))) {
        const start = index + match[0].length + afterMatch[0].lastIndexOf(afterMatch[1]);
        const approxBeforeLabel = /(?:~|\u2248|\u00b1|\+\/-|\bapprox\.?|\bapproximately|\babout|\baround|\broughly|\bnearly|\bnear|\balmost)\s*$/.test(beforeLabel);
        if (!approxBeforeLabel && exactNumberContext(text, start, start + afterMatch[1].length)) return true;
      }
      // Number first needs its unit against the label: 6.7 g
      // protein, 6.7 grams of protein, 519 kcal. A bare
      // previous number is the previous nutrient value, never
      // this one.
      const before = text.slice(Math.max(0, index - 32), index);
      const beforeMatch = /(?<![\d.])(\d+(?:\.\d+)?)\s*(?:grammes?|grams?|gms?|gm|g|milligrams?|mg|kcal|cal|ग्राम|ग्रा|मिलीग्राम|मिलीलीटर|मिली|किलो कैलोरी|कैलोरी)(?:\s+of)?\s*$/.exec(before);
      if (beforeMatch && close(Number(beforeMatch[1]))) {
        const start = index - before.length + beforeMatch.index;
        if (exactNumberContext(text, start, start + beforeMatch[1].length)) return true;
      }
      if (label === 'kcal') {
        const bare = /(?<![\d.])(\d+(?:\.\d+)?)\s*$/.exec(before);
        if (bare && close(Number(bare[1]))) {
          const start = index - before.length + bare.index;
          if (exactNumberContext(text, start, start + bare[1].length)) return true;
        }
      }
    }
  }
  return false;
}

// Pack weight is proven by a weight unit or a weight label,
// never by the same number as a price, a rating or a nutrient.
// A serving size or a per 100 g basis is not the pack weight,
// and a multipack piece weight is not a single pack.
function labeledWeightEvidence(item, packWeight, allowedFlavourText = null) {
  if (typeof packWeight !== 'number' || !Number.isFinite(packWeight) || packWeight <= 0) return false;
  const text = evidenceItemText(item, allowedFlavourText);
  const close = grams => Math.abs(grams - packWeight) <= 0.11;
  const unitGrams = unit => ({
    kg: 1000, kilogram: 1000, kilograms: 1000, kilogramme: 1000, kilogrammes: 1000, g: 1, gram: 1, grams: 1, gramme: 1, grammes: 1,
    gm: 1, gms: 1, ml: 1, millilitre: 1, millilitres: 1, milliliter: 1,
    milliliters: 1, cl: 10, centilitre: 10, centilitres: 10, centiliter: 10, centiliters: 10, l: 1000, litre: 1000, litres: 1000,
    liter: 1000, liters: 1000,
    // Ounce and pound weights are exact weights too:
    // 2 oz is 56.7 g and 1 lb is 453.6 g.
    oz: 28.349523125, ounce: 28.349523125, ounces: 28.349523125,
    'fl oz': 29.5735295625, 'fluid ounce': 29.5735295625, 'fluid ounces': 29.5735295625,
    lb: 453.59237, lbs: 453.59237, pound: 453.59237, pounds: 453.59237,
    'किलोग्राम': 1000, 'किलो': 1000, 'ग्राम': 1, 'ग्रा': 1,
    'मिलीलीटर': 1, 'मिली': 1, 'लीटर': 1000,
  })[unit];
  const unitPattern = /(?<![\d.])(\d+(?:\.\d+)?)\s*(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|g|millilitres?|milliliters?|ml|cl|centilitres?|centiliters?|litres?|liters?|l|fluid ounces?|fl\s*oz|ounces?|oz|lbs?|pounds?|किलोग्राम|किलो|ग्राम|ग्रा|मिलीलीटर|मिली|लीटर)(?![a-z])/g;
  for (const match of text.matchAll(unitPattern)) {
    const grams = Number(match[1]) * unitGrams(match[2].replace(/\s+/g, ' '));
    if (!close(grams)) continue;
    const before = text.slice(Math.max(0, match.index - 28), match.index);
    const after = text.slice(match.index + match[0].length, match.index + match[0].length + 24);
    if (approxOrBoundClauseBefore(text, match.index)) continue;
    // Drained weight is the food without its liquid, never
    // the pack weight, and a unit price denominator, Rs 20
    // per 100 g or Rs 20/100 g, names a price basis, never
    // this pack. A separate net weight in the same source
    // still proves itself on its own match.
    if (/\bdrained\b[^.]{0,20}$/.test(before) || /^\s*(?:drained|net drained)\b/.test(after) || /(?:छना|छाना|पानी निकाला)[^.]{0,20}$/.test(before)) continue;
    // Gross, shipping and package weight include packaging,
    // and a nutrient or serving amount is not the pack: gross
    // weight 56.2 g, protein 56.2 g and 56.2 g per serving
    // never prove this pack weight, in either word order.
    if (/\b(?:gross|shipping|shipment|package)\s+(?:weight|wt)\b[^.]{0,12}$/.test(before)
      || /^\s*(?:gross|shipping|shipment|package)(?:\s+weight)?\b/.test(after)
      || /(?:कुल|पैकेज|शिपिंग)\s*(?:वजन|भार)?\s*[:\-]?\s*$/.test(before)) continue;
    if (/\b(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt|calories|energy)(?:\s+(?:content|value|amount))?\s*[:\-]?\s*$/.test(before)
      || /(?:प्रोटीन|कार्बोहाइड्रेट|कार्ब्स|वसा|फैट|फाइबर|शर्करा|चीनी|सोडियम|नमक|ऊर्जा|कैलोरी)\s*[:\-]?\s*$/.test(before)) continue;
    if (/^\s*(?:per[-\s]+|\/\s*)?(?:serving|serve|portion)\b/.test(after)
      || /^\s*\(\s*(?:1\s+|one\s+)?(?:serving|serve|portion)\b/.test(after)
      || /^\s*(?:प्रति\s*)?(?:सर्विंग|परोस)/.test(after)) continue;
    if (/\bunit price\b[^.]{0,20}$/.test(before) || /(?:₹|\brs\.?|\binr)\s*[\d.]+\s*\/\s*$/.test(before)) continue;
    // Per 100 g, per serve and serving size name a basis or a
    // serving, not this pack. A net or pack weight label in
    // front wins over that reading.
    const basis = (/\b(?:per|serving|serve|portion)\b[^.]{0,18}$/.test(before)
      || /(?:प्रति|सर्विंग|परोस)[^.]{0,18}$/.test(before))
      && !/\b(?:net|pack|packet)\s+(?:weight|quantity|wt)\b[^.]{0,12}$/.test(before)
      && !/(?:शुद्ध|नेट|पैक)\s*(?:वजन|भार)\s*[:\-]?\s*$/.test(before);
    if (basis) continue;
    // A nutrient amount, 56.2 g protein, is not a pack weight.
    if (/^\s*(?:of\s+)?(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|calories|energy)\b/.test(after) || /^\s*(?:प्रोटीन|कार्बोहाइड्रेट|वसा|फाइबर|शर्करा|सोडियम|ऊर्जा|कैलोरी)/.test(after)) continue;
    // Multipack piece weights: 50 g x 6, 6 x 50 g, pack of 6
    // with 50 g each and 6 packs of 50 g. A range or approx
    // weight is not an exact pack weight either.
    if (/^\s*[x×*]\s*\d/.test(after) || /\d\s*[x×*]\s*$/.test(before)) continue;
    if (!exactNumberContext(text, match.index, match.index + match[1].length)) continue;
    if (multipackClause(clauseAround(text, match.index, match.index + match[0].length))) continue;
    return true;
  }
  // Weight label with no unit: net weight: 56.2. A serving
  // weight label is a serving, never the pack.
  for (const match of text.matchAll(/(?<![a-z])(net weight|pack weight|packet weight|net quantity|net wt|weight|शुद्ध वजन|शुद्ध भार|नेट वजन|पैक वजन|वजन|भार)\s*[:\-]?\s*(\d+(?:\.\d+)?)/g)) {
    if (!close(Number(match[2]))) continue;
    const before = text.slice(Math.max(0, match.index - 24), match.index);
    if (/\b(?:serving|serve|portion|gross|shipping|shipment|package|drained)\s*$/.test(before)
      || /(?:सर्विंग|परोस|कुल|पैकेज|शिपिंग|छना|छाना)\s*$/.test(before)) continue;
    if (/\b(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt|calories|energy)\s*$/.test(before)) continue;
    const start = match.index + match[0].lastIndexOf(match[2]);
    if (!exactNumberContext(text, start, start + match[2].length)) continue;
    if (approxOrBoundClauseBefore(text, match.index)) continue;
    if (multipackClause(clauseAround(text, match.index, match.index + match[0].length))) continue;
    return true;
  }
  return false;
}

function otherSizePriceSegment(text, start, end, packWeight) {
  let left = -1;
  for (const boundary of text.slice(0, start).matchAll(/[.;|,\n](?=\s|$)/g)) left = boundary.index;
  const rightMatch = /[.;|,\n](?=\s|$)/.exec(text.slice(end));
  const segment = text.slice(left + 1, rightMatch ? end + rightMatch.index : text.length);
  if (/\b(?:other|another|bigger|smaller|family|jumbo)\s+size\b/.test(segment)) return true;
  const unit = '(kg|grammes?|grams?|gms?|gm|g|ml|litres?|liters?|l)';
  const figures = [
    ...segment.matchAll(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${unit}\\s+(?:pack|packet|bottle|can|box|size)\\b`, 'g')),
    ...segment.matchAll(new RegExp(`\\b(?:pack|packet|bottle|can|box|size|also available|available in)\\b[^0-9]{0,18}(\\d+(?:\\.\\d+)?)\\s*${unit}(?![a-z])`, 'g')),
    ...segment.matchAll(new RegExp(`^\\s*(\\d+(?:\\.\\d+)?)\\s*${unit}\\s*[:\\-]`, 'g')),
  ].map(figure => Number(figure[1]) * (PLAIN_UNIT_FACTORS.gram[figure[2].replace(/\s+/g, ' ')] || 1));
  if (!figures.length) return false;
  if (!(packWeight > 0)) return /\b(?:also available|available in|other|another)\b/.test(segment);
  return figures.some(grams => Math.abs(grams - packWeight) > Math.max(0.6, packWeight * 0.02));
}

// Printed price is proven beside a currency or price label,
// never by the same number as a weight or a nutrient. A
// discount amount, Rs 10 off, is not the printed price.
function labeledPriceEvidence(item, price, allowedFlavourText = null, packWeight = null) {
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return false;
  const text = evidenceItemText(item, allowedFlavourText);
  const close = number => Math.abs(number - price) <= 0.01;
  const patterns = [
    { pattern: /(?:₹|rs\.?|inr|mrp|price|अधिकतम खुदरा मूल्य|लेबल कीमत|कीमत|मूल्य|दाम|एमआरपी|रुपये|रुपया)\s*[:\-]?\s*(?:₹|rs\.?|inr|रुपये|रुपया|रु\.?)?\s*(\d+(?:\.\d+)?)/g, scale: 1 },
    { pattern: /(?<![\d.])(\d+(?:\.\d+)?)\s*(?:₹|rs\.?|inr|rupees?|रुपये|रुपया|रु\.?|\/-)(?![a-z])/g, scale: 1 },
    { pattern: /(?<![\d.])(\d+(?:\.\d+)?)\s*(?:paise|paisa|पैसे|पैसा)(?![a-z])/g, scale: 0.01 },
  ];
  for (const { pattern, scale } of patterns) {
    for (const match of text.matchAll(pattern)) {
      if (!close(Number(match[1]) * scale)) continue;
      const before = text.slice(Math.max(0, match.index - 20), match.index);
      const after = text.slice(match.index + match[0].length, match.index + match[0].length + 20);
      if (/\b(?:save|discount|cashback|off|extra)\b[^.]{0,12}$/.test(before) || /(?:छूट|बचत|कैशबैक)[^.]{0,12}$/.test(before)) continue;
      if (/^\s*(?:off|discount|cashback)\b/.test(after) || /^\s*(?:छूट|बचत|कैशबैक)/.test(after)) continue;
      // An old price is not the printed price and a sale price
      // is not the printed MRP: price was Rs 20 now Rs 25
      // proves neither 20 as current nor 25 as printed, MRP
      // Rs 25 now Rs 20 proves only the MRP match, and Rs 20
      // onwards or starting at Rs 20 is a bound, never exact.
      if (/\b(?:was|old|earlier|originally|previously|strike|strikethrough|starting|starts|from)\b[^.]{0,16}$/.test(before)) continue;
      // A sale, offer, discounted, deal or selling price is
      // the shop price, never the printed MRP, with or without
      // an MRP beside it. A separate MRP match still proves
      // itself on its own match.
      if (/\b(?:sale|offer|discounted|selling|deal|special|promotional)\s*(?:price)?\b[^.]{0,16}$/.test(before) || /(?:बिक्री|ऑफर|छूट वाली|पुरानी)\s*(?:कीमत|मूल्य|दाम)?\s*[:\-]?\s*$/.test(before)) continue;
      if (/\bnow\b[^.]{0,16}$/.test(before)
        && /(?:\bmrp\b|\bwas\b|\bold price\b)[^.]{0,16}\d/.test(text)) continue;
      // A per serving or per piece price, price per serving
      // Rs 20, Rs 20 per serving, Rs 20/serving and Rs 20/piece,
      // is a serving or piece basis, never the printed pack
      // price. Rs 20 per pack still names the pack.
      if (/(?:per[-\s]+|\/\s*)(?:serving|serve|portion|piece|pc|unit|cookie|biscuit)\b[^.]{0,16}$/.test(before)
        || /प्रति\s*(?:सर्विंग|परोस|पीस)[^.]{0,16}$/.test(before)) continue;
      if (/^\s*(?:\/|per[-\s]+)\s*(?:serving|serve|portion|piece|pc|unit|cookie|biscuit)\b/.test(after)
        || /^\s*(?:\/|प्रति)\s*(?:सर्विंग|परोस|पीस)/.test(after)) continue;
      if (/^\s*(?:was|old price|onwards|or more|or less)\b/.test(after)) continue;
      if (approxOrBoundClauseBefore(text, match.index)) continue;
      // A unit price, unit price Rs 20, Rs 20 per 100 g,
      // Rs 20/100 g or Rs 20 per kg, is a price basis, never
      // the printed pack price. A separate MRP in the same
      // source still proves itself on its own match.
      if (/\bunit price\b[^.]{0,16}$/.test(before)) continue;
      if (/^\s*(?:\/|per)\s*\d+(?:\.\d+)?\s*(?:kg|grammes?|grams?|gms?|gm|g|ml|l|litres?|liters?)\b/.test(after)
        || /^\s*(?:\/|प्रति)\s*\d+(?:\.\d+)?\s*(?:किलोग्राम|किलो|ग्राम|ग्रा|मिलीलीटर|मिली|लीटर)/.test(after)) continue;
      if (/^\s*(?:\/|per)\s*(?:kg|gram|g|ml|litre|liter|l)\b/.test(after)
        || /^\s*(?:\/|प्रति)\s*(?:किलोग्राम|किलो|ग्राम|मिलीलीटर|लीटर)/.test(after)) continue;
      // A range, approx or multipack piece price, Rs 20-25,
      // approx Rs 20, Rs 20 each in a pack of 6, never proves
      // the printed single pack price.
      const start = match.index + match[0].lastIndexOf(match[1]);
      if (!exactNumberContext(text, start, start + match[1].length)) continue;
      if (multipackClause(clauseAround(text, match.index, match.index + match[0].length))) continue;
      if (otherSizePriceSegment(text, match.index, match.index + match[0].length, packWeight)) continue;
      return true;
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
  'added sugar', 'refined sugar', 'added salt', 'added flavoring', 'added coloring',
  // Sugar alcohol is its own subject, never sugar: no sugar
  // alcohol and sugar alcohol free say nothing about sugar,
  // and low sugar alcohol is not a low sugar claim.
  'sugar alcohol', 'palm oil', 'refined oil', 'tran fat',
  'saturated fat', 'added fat',
  'artificial flavoring', 'artificial coloring',
  'artificial flavor', 'artificial color', 'artificial preservative',
  'flavoring', 'coloring', 'flavor', 'color',
  'sugar', 'maida', 'onion', 'garlic', 'gluten', 'preservative', 'cholesterol', 'lactose',
  'dairy', 'caffeine', 'alcohol', 'salt', 'sodium', 'msg', 'nut', 'soy', 'egg', 'fat',
];
// A combined printed claim is two claims in one line: no
// artificial flavours or preservatives, without added
// flavouring or colouring, flavour and colour free. Split it
// into atomic claims so it matches the same claims listed
// separately, and the separate list matches the combined line.
// A shared added or artificial modifier carries to a bare
// flavour or colour beside it. It never carries to
// preservative, which the line names on its own.
function expandCombinedClaim(text) {
  // Commas ride through normalisation as a sentinel token,
  // because normalisation itself strips punctuation. A comma
  // list is a combined claim exactly like an and or or list:
  // no palm oil, no preservatives and no palm oil,
  // preservatives are the same two claims as the separate
  // list, in either direction.
  const splitParts = body => body.split(/\s+zzcomma\s+|\s*,\s*|\s+(?:or|and)\s+/)
    .map(part => part.trim()).filter(Boolean)
    .flatMap(part => {
      const repeated = part.split(/\s+(?:no|without)\s+/).map(entry => entry.trim()).filter(Boolean);
      return repeated.length > 1 && repeated.every(entry => CLAIM_FREE_SUBJECTS.includes(entry))
        ? repeated : [part];
    });
  const segmentSubjects = body => {
    const words = body.split(' ').filter(Boolean);
    const subjects = [];
    let at = 0;
    while (at < words.length) {
      const subject = [...CLAIM_FREE_SUBJECTS]
        .sort((a, b) => b.split(' ').length - a.split(' ').length)
        .find(entry => words.slice(at, at + entry.split(' ').length).join(' ') === entry);
      if (!subject) return null;
      subjects.push(`no ${subject}`);
      at += subject.split(' ').length;
    }
    return subjects.length > 1 && subjects.every(subject => ['no onion', 'no garlic'].includes(subject)) ? subjects : null;
  };
  const distribute = (rawParts, trailingAdded = false) => {
    // A repeated negation or free suffix on a later part is
    // the same combined claim: no palm oil and no
    // preservatives, sugar free and gluten free.
    const parts = rawParts.map(part => part
      .replace(/^(?:no|without|free from|contains no|with no|zero)(?: any)? /, '')
      .replace(/ free$/, '')
      .trim());
    if (parts.length < 2 || parts.some(part => !part || part.split(' ').length > 3)) return null;
    const first = parts[0];
    return parts.map((part, index) => {
      let subject = part;
      if (index > 0 && !/^(?:added|artificial) /.test(subject)) {
        if (/^added /.test(first)
          && ['sugar', 'salt', 'flavoring', 'coloring', 'flavor', 'color'].includes(subject)) {
          subject = `added ${subject}`;
        } else if (/^artificial /.test(first)
          && ['flavor', 'color', 'flavoring', 'coloring'].includes(subject)) {
          subject = `artificial ${subject}`;
        }
      }
      if (trailingAdded && !subject.startsWith('added ')) subject = `added ${subject}`;
      return `no ${subject}`;
    });
  };
  const prefix = /^(?:made )?(?:no|without|free from|contains no|with no|zero)(?: any)? (.+)$/.exec(text);
  if (prefix) {
    let body = prefix[1];
    let trailingAdded = false;
    if (/\badded$/.test(body) && /\s(?:or|and|zzcomma)\s|,/.test(body)) {
      trailingAdded = true;
      body = body.replace(/\s+added$/, '');
    }
    const expanded = distribute(splitParts(body), trailingAdded) || segmentSubjects(body);
    if (expanded) return expanded;
  }
  if (text.endsWith(' free')) {
    const body = text.slice(0, -5);
    const expanded = distribute(splitParts(body)) || segmentSubjects(body);
    if (expanded) return expanded;
  }
  return [text];
}

function canonicalSingleClaim(text) {
  for (const subject of CLAIM_FREE_SUBJECTS) {
    const escaped = subject.replace(/ /g, '\\s+');
    text = text
      .replace(new RegExp(`\\b${escaped} free\\b`, 'g'), `no ${subject}`)
      // 0 g trans fat, without any added sugar and made without
      // artificial flavouring are the same no claim.
      .replace(new RegExp(`\\b(?:made )?(?:free from|without|zero|0|contains no|with no)(?: any)?(?: g| gram| mg)? ${escaped}\\b`, 'g'), `no ${subject}`)
      .replace(new RegExp(`\\b0(?:g|mg) ${escaped}\\b`, 'g'), `no ${subject}`)
      // Label order is the same claim: trans fat 0 g, added
      // sugar 0 g and cholesterol 0 mg are no trans fat, no
      // added sugar and no cholesterol.
      .replace(new RegExp(`\\b${escaped}\\s*[:\\-]?\\s*0(?:\\s*(?:g|gram|mg))?\\b`, 'g'), `no ${subject}`);
  }
  // No sugar added is the no added sugar claim. The same word
  // order for any subject is no added that subject, never the
  // stronger no subject claim.
  text = text.replace(/\bno (added sugar|sugar|added salt|salt|preservative|msg) added\b/g,
    (match, subject) => subject.startsWith('added ') ? `no ${subject}` : `no added ${subject}`);
  return text.replace(/\s+/g, ' ').trim();
}

export function canonicalPacketClaim(claim) {
  // The joined atomic form is idempotent: canonicalising it
  // again returns the same joined form.
  const rawClaim = String(claim || '');
  if (/\s\+\s/.test(rawClaim)) {
    const joined = [...new Set(rawClaim.split(/\s\+\s/)
      .flatMap(part => canonicalPacketClaim(part).split(' + '))
      .map(part => part.trim()).filter(Boolean))].sort();
    return joined.join(' + ');
  }
  // A comma list of whole claims is the separate list in one
  // line: sugar free, gluten free and high protein, low fat
  // join their atomics. A comma list whose later parts are
  // bare subjects, no palm oil, preservatives, falls through
  // to the combined expansion below with the comma kept.
  if (/[,;]/.test(rawClaim)) {
    const parts = rawClaim.split(/[,;]/).map(part => part.trim()).filter(Boolean);
    const claimLike = part => /\b(?:no|without|free|zero|high|low|source of|baked|whole grain|vegan|vegetarian|pure veg|organic|maida|onion|garlic|refined sugar|refined oil|eggless|multigrain|multi grain|stoneground|stone ground|sugarfree|glutenfree|preservativefree)\b/i.test(part);
    if (parts.length > 1 && parts.every(claimLike)) {
      const joined = [...new Set(parts
        .flatMap(part => canonicalPacketClaim(part).split(' + '))
        .map(part => part.trim()).filter(Boolean))].sort();
      return joined.join(' + ');
    }
  }
  // Slash and ampersand join claims exactly like or and
  // and: no artificial flavours/colours, no palm oil &
  // preservatives and sugar & gluten free are combined
  // claims, never one longer subject.
  let text = normalizePacketText(String(claim || '')
    .replace(/&/g, ' and ')
    .replace(/\//g, ' or ')
    .replace(/[,;]/g, ' zzcomma '))
    .replace(/^made with /, '')
    .replace(/\bflavouring\b/g, 'flavoring')
    .replace(/\bcolouring\b/g, 'coloring')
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
    .replace(/\bmultigrain\b/g, 'multi grain')
    .replace(/\bstoneground\b/g, 'stone ground')
    .replace(/\beggless\b/g, 'no egg')
    .replace(/\blow (?:carbs?|carbohydrates?)\b/g, 'low carb')
    .replace(/\blow in (?:carbs?|carbohydrates?)\b/g, 'low carb')
    .replace(/\b(?:100(?: percent)?|made (?:with|from)) whole grains?\b/g, 'whole grain')
    .replace(/\b(?:pure|100(?: percent)?) (?:veg|vegetarian)\b/g, 'vegetarian')
    .replace(/\bbaked instead of fried\b/g, 'baked not fried')
    .replace(/\b(?:high|rich) in (protein|fiber)\b/g, 'high $1')
    .replace(/\blow in (fat|sugar|salt|sodium)\b/g, 'low $1')
    .replace(/\bgood source of (protein|fiber)\b/g, 'source of $1')
    // Basis words are optional on a claim: 0 g trans fat per
    // serving, no added sugar per pack and high protein per
    // 100 g are the same claims without the basis.
    .replace(/\bper (?:100 g|100g|serving|serve|pack|packet|portion|bottle|can|bar|piece)\b/g, '')
    .replace(/\b(?:in|for) (?:every|each|one|a) (?:serving|pack|portion)\b/g, '')
    .replace(/\bas sold\b/g, '')
    // Claim plurals fold, no preservatives beside no
    // preservative. This is claim text only, never variant.
    .split(' ')
    .map(token => foldTrailingS(token))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  // A joined free form names the same claim as the spaced
  // form. Sugarfree is no sugar and never no added sugar.
  for (const subject of CLAIM_FREE_SUBJECTS) {
    const joinedFree = `${subject.replace(/ /g, '')}free`;
    text = text.replace(new RegExp(`\\b${joinedFree}\\b`, 'g'), `${subject} free`);
  }
  const atomics = [...new Set(expandCombinedClaim(text)
    .flatMap(part => canonicalSingleClaim(part.replace(/\bzzcomma\b/g, ' '))
      .split(/\s+(?:and|or)\s+(?=(?:no|high|low|source of|baked|whole grain|multi grain|stone ground|vegan|vegetarian|organic)\b)|,\s+(?=no )|\s+\+\s+/)
      .map(part2 => part2.replace(/\bzzcomma\b/g, ' ').replace(/\s+/g, ' ').trim())
      .filter(Boolean)))];
  // One atomic claim stays plain. A combined claim joins its
  // sorted atomics, so word order on the pack never matters.
  return atomics.length > 1 ? atomics.sort().join(' + ') : (atomics[0] || '');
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
    const after = haystack.slice(index + needle.length).trim().split(' ').filter(Boolean);
    // A compound word after the phrase is another claim: low
    // sugar alcohol and no sugar alcohol never prove low
    // sugar or no sugar. The sugar alcohol claim itself ends
    // in alcohol and still matches its own phrase.
    const compound = claim.endsWith('sugar') && after[0] === 'alcohol';
    // A negation inside the claim itself, baked not fried, is
    // part of the needle. A negation right before the phrase,
    // and a withdrawn claim, no longer sugar free, not any
    // longer no palm oil, formerly gluten free, is the
    // opposite claim, never proof of it.
    const withdrawn = /(?:^| )(?:no longer|not any longer|not longer|no more|not anymore|formerly|previously|used to be)(?: a| the)?$/
      .test(before.slice(-5).join(' '));
    if (!compound && !withdrawn && !CLAIM_NEGATIONS.has(previous)) return true;
    index = haystack.indexOf(needle, index + 1);
  }
  return false;
}

function claimsMatch(estimateClaims, candidateClaims, candidateText = '') {
  // Combined claims expand to atomics on both sides, so a
  // combined printed line matches the separate list and the
  // separate list matches the combined line.
  const atomics = claims => (Array.isArray(claims) ? claims : [])
    .flatMap(claim => canonicalClaim(claim).split(' + '))
    .map(claim => claim.trim()).filter(Boolean);
  const wanted = atomics(estimateClaims);
  if (!wanted.length) return true;
  const offered = atomics(candidateClaims);
  // A printed claim the candidate does not carry, in its claims
  // or its name, is another SKU. A longer offered claim can carry
  // the wanted phrase, but a negated phrase never does.
  return wanted.every(claim => offered.some(entry => entry === claim || claimPhraseInText(entry, claim))
    || claimPhraseInText(candidateText, claim));
}

// A missing variant field never makes a wrong variant exact.
// When the variant fields are absent the flavour words in the
// two names are the variant: Chatpata Masala in the estimate
// name against Tangy Tomato in the candidate name is another
// SKU even when the shared product words overlap enough and
// the price agrees. Every flavour word in the estimate name
// must stand in the candidate name, so a subset flavour,
// Masala alone for Chatpata Masala, never matches, while a
// generic name can still be completed by a searched variant.
const FLAVOUR_TOKENS = new Set([
  'masala', 'chatpata', 'tangy', 'tomato', 'peri', 'piri', 'cheese',
  'cheesy', 'spicy', 'sweet', 'sour', 'salted', 'classic', 'original',
  'pudina', 'mint', 'onion', 'cream', 'barbecue', 'bbq', 'jalapeno',
  'chilli', 'chili', 'lemon', 'lime', 'pepper', 'garlic', 'oregano',
  'roasted', 'smoked', 'tandoori', 'achari', 'hing', 'jeera', 'methi',
  'schezwan', 'manchurian', 'ketchup', 'mustard', 'wasabi', 'salsa',
  'nacho', 'ranch', 'amchur', 'imli', 'tamarind',
  // Sweet flavours are variant identity too. A Chocolate bar
  // against a Vanilla bar is another SKU even when both
  // variant fields only say a generic word like Classic.
  'chocolate', 'choco', 'cocoa', 'vanilla', 'strawberry', 'mango',
  'coffee', 'caramel', 'butterscotch', 'pistachio', 'pista', 'kesar',
  'saffron', 'cardamom', 'elaichi', 'rose', 'banana', 'orange',
  'pineapple', 'coconut', 'almond', 'hazelnut', 'peanut', 'honey',
  'matcha', 'blueberry', 'raspberry', 'blackcurrant', 'lychee',
  'peach', 'apple', 'milk', 'malai', 'kulfi', 'falooda', 'thandai',
  'badam', 'kaju', 'cashew', 'walnut', 'raisin', 'fig',
  'jaggery', 'gur', 'paan', 'pan', 'betel', 'supari',
  'asafoetida', 'cumin', 'fenugreek',
  'हींग', 'जीरा', 'मेथी', 'पान',
  'paneer', 'tikka', 'aloo', 'bhujia', 'barbeque', 'vinegar',
  'butter', 'ghee', 'korean', 'mexican', 'hakka', 'punjabi',
  'tadka', 'biryani', 'fiery', 'hot',
  'sriracha', 'teriyaki', 'chipotle', 'pesto', 'alfredo',
  'makhani', 'korma', 'vindaloo',
]);
// One flavour, two spellings. Pudina is mint, imli is
// tamarind and choco is chocolate on either side of a match.
const FLAVOUR_SYNONYMS = new Map(Object.entries({
  pudina: 'mint', imli: 'tamarind', chilli: 'chili', bbq: 'barbecue',
  hing: 'asafoetida', jeera: 'cumin', methi: 'fenugreek',
  betel: 'pan', 'हींग': 'asafoetida', 'जीरा': 'cumin',
  'मेथी': 'fenugreek', 'पान': 'pan',
  choco: 'chocolate', cocoa: 'chocolate', pista: 'pistachio',
  kesar: 'saffron', elaichi: 'cardamom', badam: 'almond',
  kaju: 'cashew', gur: 'jaggery', paan: 'pan', cheesy: 'cheese',
  piri: 'peri', barbeque: 'barbecue',
}));

function flavourTokensIn(text) {
  return new Set(normalizePacketText(text).split(' ')
    .filter(token => FLAVOUR_TOKENS.has(token))
    .map(token => FLAVOUR_SYNONYMS.get(token) || token));
}

function flavourIdentityMatches(leftText, rightText) {
  const left = flavourTokensIn(leftText);
  const right = flavourTokensIn(rightText);
  if (!left.size) return true;
  return [...left].every(token => right.has(token));
}

// An estimate naming a flavour in its name or variant names
// that flavour exactly. An extra candidate flavour is
// another SKU even when the variant field is omitted. A
// generic estimate with no flavour can still be completed
// by a searched flavour.
function flavourIdentityExact(estimateText, candidateText) {
  const estimate = flavourTokensIn(estimateText);
  if (!estimate.size) return true;
  const candidate = flavourTokensIn(candidateText);
  return estimate.size === candidate.size
    && [...estimate].every(token => candidate.has(token));
}

// Specific identity tokens are never subset matched. A
// specific name, Tata Sampann Moong Dal or Aloo Bhujia Sev,
// is another SKU beside the subset Dal or Aloo Bhujia,
// however well the shared words overlap. Only generic
// category words, claim words, units and numbers may be
// missing from the other side. A generic estimate can still
// be completed by a specific candidate.
const GENERIC_PRODUCT_TOKENS = new Set([
  'chip', 'biscuit', 'cookie', 'noodle', 'snack', 'bar', 'drink',
  'juice', 'soda', 'food', 'product', 'pack', 'packet', 'pouch',
  'bottle', 'can', 'box', 'sachet', 'tub', 'jar', 'carton', 'flavour', 'flavor', 'flavoured',
  'flavored', 'taste', 'style', 'type', 'new', 'india', 'indian',
  'g', 'gm', 'gram', 'kg', 'ml', 'l', 'rs', 'mrp', 'price',
  'and', 'no', 'free', 'added', 'sugar', 'palm', 'oil', 'preservative',
  'artificial', 'gluten', 'whole', 'grain', 'baked', 'fried',
  'high', 'low', 'source', 'protein', 'fiber', 'fibre', 'salt',
  'trans', 'fat', 'vegan', 'vegetarian', 'pure', 'veg', 'organic',
  'natural', 'percent',
]);
function specificTokensIn(text, exemptText = '') {
  const exempt = new Set(normalizePacketText(exemptText).split(' ').filter(Boolean));
  const words = normalizePacketText(text).split(' ').filter(Boolean);
  const units = new Set(['g', 'gm', 'gms', 'gram', 'kg', 'ml', 'l', 'litre', 'liter', 'rs', 'mrp', 'kcal', 'mg']);
  return new Set(words
    .filter((token, index) => {
      // A category name carrying a number or a single
      // letter is that exact variant: Biscuit 7, Parle G
      // and Vitamin D never collapse to Biscuit, Parle or
      // Vitamin. A weight or price figure is not identity:
      // 56 g, Rs 20 and 100 ml beside the name stay filler,
      // and the unit letter after a figure stays a unit.
      if (/^\d+$/.test(token)) {
        const previous = words[index - 1] || '';
        return GENERIC_PRODUCT_TOKENS.has(previous)
          && !units.has(words[index + 1] || '');
      }
      if (token.length === 1 && /^\d+$/.test(words[index - 1] || '')) return false;
      return token.length > 1 || (token !== 'a' && token !== 'i');
    })
    .map(token => FLAVOUR_SYNONYMS.get(token) || token)
    .filter(token => (!GENERIC_PRODUCT_TOKENS.has(token) || token.length === 1 || /^\d+$/.test(token))
      && !exempt.has(token)));
}
function specificTokensPresent(wantedText, offeredText, exemptText = '') {
  const wanted = [...specificTokensIn(wantedText, exemptText)];
  if (!wanted.length) return true;
  const offeredWords = normalizePacketText(offeredText).split(' ')
    .filter(Boolean)
    .map(token => FLAVOUR_SYNONYMS.get(token) || token);
  const offered = new Set(offeredWords);
  // A joined spelling in the offered text, MoongDal beside
  // Moong Dal, still carries both specific tokens, but only
  // on a whole word boundary: one offered word must be the
  // exact joining of wanted tokens, or wanted tokens must be
  // the exact joining of offered words. A substring inside a
  // longer word, dal inside dalia or sev inside seven, is a
  // different product and proves nothing.
  const joinedWanted = new Set();
  for (let start = 0; start < wanted.length; start += 1) {
    let joined = '';
    for (let end = start; end < wanted.length; end += 1) {
      joined += wanted[end];
      if (end > start) joinedWanted.add(joined);
    }
  }
  const present = new Set(wanted.filter(token => offered.has(token)));
  for (const word of offeredWords) {
    if (!joinedWanted.has(word)) continue;
    // The joined word covers a consecutive run of wanted
    // tokens. Mark exactly that run, never a substring.
    for (let start = 0; start < wanted.length; start += 1) {
      let joined = '';
      for (let end = start; end < wanted.length; end += 1) {
        joined += wanted[end];
        if (joined === word && end > start) {
          for (let at = start; at <= end; at += 1) present.add(wanted[at]);
        }
        if (joined.length >= word.length) break;
      }
    }
  }
  // The reverse joining, Moong Dal offered for a wanted
  // MoongDal token, is the same whole boundary joining.
  for (const token of wanted) {
    if (present.has(token)) continue;
    for (let start = 0; start < offeredWords.length; start += 1) {
      let joined = '';
      for (let end = start; end < offeredWords.length; end += 1) {
        joined += offeredWords[end];
        if (joined === token && end > start) present.add(token);
        if (joined.length >= token.length) break;
      }
    }
  }
  return wanted.every(token => present.has(token));
}

// Brand identity is exact when both sides name a brand. A
// subset brand, Tata for Tata Sampann or Tata Sampann for
// Tata, is another brand line and never exact, however well
// the product words overlap.
function brandExactMatches(left, right) {
  const a = brandJoinedText(left);
  const b = brandJoinedText(right);
  return Boolean(a && b && a === b);
}

function itemIdentityMatches(value, item, estimate = null, options = {}) {
  if (titleDisqualifiesPacket(item)) return false;
  const rawText = `${item?.title || ''} ${item?.snippet || ''}`;
  const text = normalizePacketText(rawText);
  // Identity proof lives in the source, in the wanted
  // flavour sections only. A claim or variant the extraction
  // model copied into its own fields, or one printed only in
  // another flavour section or an also available tail, proves
  // nothing for this SKU. Claim proof may come from a sister
  // identity source, so the caller can defer that one check
  // across sources; it never comes from candidate fields.
  const allowedFlavourText = `${estimate?.food_name || ''} ${estimate?.product_variant || ''} ${value.brand || ''} ${value.product_name || value.food_name || ''} ${value.variant || ''}`;
  const evidenceText = evidenceItemText(item, allowedFlavourText);
  const brand = value.brand || estimate?.brand;
  const product = normalizePacketText(value.product_name || value.food_name || estimate?.food_name);
  const variant = normalizePacketText(value.variant || estimate?.product_variant);
  const brandSubset = Boolean(value.brand && estimate?.brand
    && !brandExactMatches(value.brand, estimate.brand));
  const subsetLine = !estimate?.brand && value.brand
    && subsetOfKnownBrandIn(value.brand, rawText);
  const brandMatches = !brandSubset && !subsetLine
    && (!brand || brandTextIncludes(evidenceText, brand) || brandTextIncludes(text, brand));
  const productExempt = `${brand || ''} ${(value.claims || []).join(' ')}`;
  const productIn = offered => specificTokensPresent(product, offered, productExempt)
    && (tokenOverlap(product, offered) >= 0.6
      // A joined spelling, MoongDal in the source for Moong
      // Dal, has no shared spaced token to overlap. Every
      // specific token present on a whole word boundary is
      // the same identity proof.
      || specificTokensIn(product, productExempt).size > 0);
  const productMatches = !product || productIn(evidenceText) || productIn(text);
  const variantMatches = !variant || packetTextIncludes(evidenceText, variant)
    || tokenOverlap(variant, evidenceText) >= 0.99
    // A Hindi printed variant beside an English source
    // variant is the same SKU when brand, weight and price
    // prove it in the identity source. The Devanagari
    // phrase itself can never stand in the English listing.
    || (REGIONAL_SCRIPT_PATTERN.test(variant) && !/[a-z]/.test(variant)
      && brandMatches);
  const claimMatches = options.deferClaimProof === true
    || claimsMatch(estimate?.claims, [], evidenceText);
  const flavourMatches = !estimate || flavourIdentityExact(
    `${estimate.food_name || ''} ${estimate.product_variant || ''}`,
    `${value.product_name || value.food_name || ''} ${value.variant || ''}`,
  );
  // A source naming only another flavour is another SKU
  // listing, even when the candidate variant field is generic.
  const allowedFlavours = flavourTokensIn(
    `${estimate?.food_name || ''} ${estimate?.product_variant || ''} ${value.product_name || value.food_name || ''} ${value.variant || ''}`,
  );
  const itemFlavours = flavourTokensIn(text);
  const itemFlavourMatches = !allowedFlavours.size
    || ![...itemFlavours].some(token => !allowedFlavours.has(token))
    || [...itemFlavours].some(token => allowedFlavours.has(token));
  return brandMatches && productMatches && variantMatches && claimMatches && flavourMatches
    && itemFlavourMatches;
}

// Serving grams printed in a source, tied to the word serving
// itself: serving size 56.2 g, per 56.2 g serving, per serving
// (56.2 g). A candidate serving_size_g field alone proves
// nothing, so per serving values become per pack or per 100 g
// values only when a source prints that serving weight.
function explicitServingGrams(item, allowedFlavourText = null) {
  const text = evidenceItemText(item, allowedFlavourText);
  const unit = '(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|millilitres?|milliliters?|ml|cl|centilitres?|centiliters?|litres?|liters?|l|fluid ounces?|fl\\s*oz|ounces?|oz|lbs?|pounds?|किलोग्राम|किलो|ग्राम|ग्रा|मिलीलीटर|मिली|लीटर)';
  // Serving size prints in many forms: serving size: 1 pack
  // (56.2 g), serving size: 2 pieces (56.2 g), each serving
  // is 56.2 g, a serving of 56.2 g and serving weight 56.2 g
  // all name the same serving grams. An approx or negated
  // serving size names none.
  // A counted serving is a serving: 1 scoop (30 g), per cup
  // (240 ml) and serving size: 2 scoops (60 g) name the same
  // serving grams as the word serving itself.
  const counted = '(?:serving|serve|portion|scoops?|cups?|tablespoons?|tbsp|teaspoons?|tsp)';
  const patterns = [
    new RegExp(`\\b(?:serving|serve|portion)\\s+(?:size|weight)\\s*[:\\-=]?\\s*(?:\\d+(?:\\.\\d+)?\\s+(?:packs?|packets?|pieces?|pcs?|bars?|bottles?|cans?|pouches?|sachets?|scoops?|cups?|tablespoons?|tbsp|teaspoons?|tsp)\\s*)?\\(?\\s*(\\d+(?:\\.\\d+)?)\\s*${unit}(?![a-z])`, 'g'),
    new RegExp(`\\b${counted}\\s*(?:[:\\-=]\\s*\\(?\\s*|\\(\\s*)(\\d+(?:\\.\\d+)?)\\s*${unit}(?![a-z])`, 'g'),
    new RegExp(`\\b(?:each|a|an|one|1)\\s+${counted}\\s+(?:is\\s+|of\\s+|=\\s*|:\\s*)?\\(?\\s*(\\d+(?:\\.\\d+)?)\\s*${unit}(?![a-z])`, 'g'),
    new RegExp(`\\bper[-\\s]+(\\d+(?:\\.\\d+)?)\\s*${unit}\\s+${counted}\\b`, 'g'),
    new RegExp(`(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*${unit}\\s+${counted}\\b`, 'g'),
    new RegExp(`(?:\\b(?:per|each|one|1)[-\\s]+|\\/\\s*)${counted}\\s*(?:of\\s+|\\(\\s*|[:\\-=]\\s*\\(?\\s*)(\\d+(?:\\.\\d+)?)\\s*${unit}(?![a-z])`, 'g'),
    new RegExp(`\\b(?:one|1|each)\\s+${counted}\\s*\\(\\s*(\\d+(?:\\.\\d+)?)\\s*${unit}\\s*\\)`, 'g'),
    new RegExp(`(?:सर्विंग|परोस)\\s*(?:आकार|वजन|भार)?\\s*[:\\-=]?\\s*\\(?\\s*(\\d+(?:\\.\\d+)?)\\s*${unit}(?![a-z])`, 'g'),
    new RegExp(`प्रति\\s*(?:सर्विंग|परोस)\\s*(?:\\(\\s*|[:\\-=]\\s*\\(?\\s*)?(\\d+(?:\\.\\d+)?)\\s*${unit}(?![a-z])`, 'g'),
    new RegExp(`(?:एक|1)\\s*(?:सर्विंग|परोस)\\s*(?:है\\s*)?\\(?\\s*(\\d+(?:\\.\\d+)?)\\s*${unit}(?![a-z])`, 'g'),
  ];
  const grams = new Set();
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index + match[0].lastIndexOf(match[1]);
      if (!exactNumberContext(text, start, start + match[1].length)) continue;
      // An approx serving heading taints its grams however
      // the colon sits: approx serving size: 28.1 g and
      // serving size approx 28.1 g name no exact serving.
      if (approxOrBoundClauseBefore(text, match.index)) continue;
      const beforeMatch = text.slice(Math.max(0, match.index - 24), match.index);
      if (/\b(?:not|no|never)\s*$/.test(beforeMatch)
        || /\b(?:not|never)\b[^.]{0,16}$/.test(text.slice(Math.max(0, start - 28), start))) continue;
      const factor = PLAIN_UNIT_FACTORS.gram[match[2].replace(/\s+/g, ' ')] || 1;
      const value = Number(match[1]) * factor;
      if (Number.isFinite(value) && value > 0 && value <= 5000) grams.add(Math.round(value * 10) / 10);
    }
  }
  return grams;
}

// Exa ranking is identity first. Exact brand and variant
// phrases, printed claims, labelled pack weight and price,
// and printed per serve calories all outrank a generic page
// that only repeats nutrition words. Another flavour listing
// ranks below every wanted flavour listing. Manufacturer
// pages rank first for the same identity, Open Food Facts
// last. Stable order breaks ties, so one search stays one
// deterministic shortlist for Luna extraction.
export function rankPacketSearchItems(items, estimate) {
  const allowedFlavourText = `${estimate?.brand || ''} ${estimate?.food_name || ''} ${estimate?.product_variant || ''}`;
  const allowedFlavours = flavourTokensIn(allowedFlavourText);
  const identityTokens = [...tokens(allowedFlavourText)];
  const claimAtomics = (Array.isArray(estimate?.claims) ? estimate.claims : [])
    .flatMap(claim => canonicalClaim(claim).split(' + '))
    .map(claim => claim.trim()).filter(Boolean);
  const rows = (items || []).map((item, index) => {
    const rawText = `${item?.title || ''} ${item?.snippet || ''}`;
    const text = normalizePacketText(rawText);
    const textTokens = new Set(text.split(' ').filter(Boolean));
    let score = identityTokens.filter(token => textTokens.has(token)).length * 8;
    if (estimate?.brand && brandTextIncludes(rawText, estimate.brand)) score += 30;
    if (estimate?.product_variant && packetTextIncludes(rawText, estimate.product_variant)) score += 30;
    for (const claim of claimAtomics) {
      if (claimPhraseInText(rawText, claim)) score += 18;
    }
    if (estimate?.pack_weight_grams
      && labeledWeightEvidence(item, estimate.pack_weight_grams, allowedFlavourText)) score += 25;
    if (estimate?.price_inr !== undefined
      && labeledPriceEvidence(item, estimate.price_inr, allowedFlavourText, estimate.pack_weight_grams)) score += 20;
    const printed = Number(estimate?.printed_per_serve_calories);
    if (estimate?.printed_per_serve_calories !== undefined
      && estimate?.printed_per_serve_calories !== null && printed >= 0) {
      const grouped = normalizeGroupedNumbersInText(rawText).toLowerCase();
      const perServe = new RegExp(
        `(?:energy|calories|kcal)[^0-9]{0,24}${printed}(?:\\.0)?\\s*(?:kcal|cal)?[^.]{0,32}(?:per\\s+(?:serve|serving)|/\\s*(?:serve|serving))`
        + `|${printed}(?:\\.0)?\\s*kcal[^.]{0,32}(?:per\\s+(?:serve|serving)|/\\s*(?:serve|serving))`
        + `|(?:per\\s+(?:serve|serving))[^0-9]{0,24}${printed}(?:\\.0)?\\s*(?:kcal|cal)?`,
      );
      if (perServe.test(grouped)) score += 20;
    }
    const nutritionLabels = ['nutrition', 'protein', 'carbohydrate', 'carbs', 'sodium',
      'calories', 'saturated', 'trans fat', 'added sugar']
      .filter(label => packetTextIncludes(rawText, label)).length;
    score += Math.min(30, nutritionLabels * 5);
    // A labelled nutrition table outranks generic nutrition
    // words in the shortlist: basis plus core values with
    // numbers is the source Luna can actually extract from.
    const groupedText = normalizeGroupedNumbersInText(rawText).toLowerCase();
    if (/\bper\s*100\s*(?:g|ml)\b|\bper\s+(?:pack|serving|serve|scoop|cup)\b/.test(groupedText)) score += 18;
    score += ['energy', 'protein', 'carbohydrate', 'carbs', 'fat']
      .filter(label => new RegExp(`\\b${label}\\b[^0-9]{0,24}\\d`).test(groupedText)).length * 6;
    if (titleDisqualifiesPacket(item)) score -= 120;
    else if (evidenceHeadingBlocked(String(item?.snippet || '').toLowerCase())) score -= 40;
    const itemFlavours = flavourTokensIn(rawText);
    const otherFlavours = [...itemFlavours].filter(token => !allowedFlavours.has(token));
    if (otherFlavours.length && allowedFlavours.size) {
      score -= [...itemFlavours].some(token => allowedFlavours.has(token)) ? 25 : 80;
    }
    try {
      const host = new URL(item.link).hostname.toLowerCase().replace(/^www\./, '');
      if (packetManufacturerDomains(estimate?.brand)
        .some(domain => host === domain || host.endsWith(`.${domain}`))) score += 25;
      if (host === 'openfoodfacts.org' || host.endsWith('.openfoodfacts.org')) score -= 20;
    } catch { /* an unparseable link ranks on text alone */ }
    const host = sourceHost(item?.link) || '';
    const titleKey = normalizePacketText(item?.title);
    // Distinct sizes on one host with one title stay distinct
    // rows. Title weights and labelled snippet weights name
    // the size and a duplicate size still dedupes away.
    const sizeFigures = new Set();
    const sizeUnit = '(kg|grammes?|grams?|gms?|gm|g|ml|litres?|liters?|l|किलोग्राम|किलो|ग्राम|ग्रा|मिलीलीटर|मिली|लीटर)';
    const addSize = (value, unit) => {
      const grams = Number(value) * (PLAIN_UNIT_FACTORS.gram[unit] || 1);
      if (Number.isFinite(grams) && grams > 0) sizeFigures.add(Math.round(grams * 10) / 10);
    };
    const titleText = normalizeGroupedNumbersInText(item?.title || '').toLowerCase();
    for (const match of titleText.matchAll(new RegExp(`(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*${sizeUnit}(?![a-z])`, 'g'))) {
      const before = titleText.slice(Math.max(0, match.index - 24), match.index);
      if (/\b(?:per|serving|serve|portion|protein|carbs?|fat|sugar|sodium)\b[^.]{0,16}$/.test(before)) continue;
      addSize(match[1], match[2]);
    }
    const snippetText = normalizeGroupedNumbersInText(item?.snippet || '').toLowerCase();
    for (const match of snippetText.matchAll(new RegExp(`(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*${sizeUnit}(?![a-z])`, 'g'))) {
      const before = snippetText.slice(Math.max(0, match.index - 36), match.index);
      const after = snippetText.slice(match.index + match[0].length, match.index + match[0].length + 24);
      const labelled = /\b(?:net|pack|packet|weight|quantity|size|available)\b[^.]{0,24}$/.test(before)
        || /(?:शुद्ध|नेट|पैक|वजन|भार)[^.]{0,24}$/.test(before)
        || /^\s*(?:pack|packet|box|sachet|tub|jar|carton|bottle|can|size|mrp|rs\.?|price)\b/.test(after)
        || /^\s*(?:एमआरपी|कीमत|रुपये)/.test(after);
      const basis = /\b(?:per|serving|serve|portion|protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt|energy|calories)\b[^.]{0,18}$/.test(before)
        && !/\b(?:net|pack|packet)\s+(?:weight|quantity)\b[^.]{0,12}$/.test(before);
      if (labelled && !basis) addSize(match[1], match[2]);
    }
    const sizeKey = [...sizeFigures].sort((a, b) => a - b).join(' ');
    const coreNutrition = /(?:per\s*100\s*(?:g|ml|grammes?|grams?)|per\s+(?:pack|serving|serve|scoop|cup)|प्रति\s*100\s*(?:ग्राम|मिलीलीटर|मिली)|प्रति\s*(?:पैक|सर्विंग))/.test(groupedText)
      && ['energy|calories|ऊर्जा|कैलोरी', 'protein|प्रोटीन', 'carbohydrate|carbs|कार्बोहाइड्रेट', 'fat|वसा']
        .every(label => new RegExp(`(?:${label})[^0-9]{0,24}\\d`).test(groupedText));
    const manufacturer = Boolean(host) && packetManufacturerDomains(estimate?.brand)
      .some(domain => host === domain || host.endsWith(`.${domain}`));
    return { item, index, score, host, titleKey, sizeKey, coreNutrition, manufacturer };
  }).sort((a, b) => b.score - a.score || a.index - b.index);
  const seen = new Set();
  const deduped = rows.filter(row => {
    const linkKey = row.item?.link ? `link ${String(row.item.link).toLowerCase().replace(/\/+$/, '')} ${row.sizeKey}` : '';
    const pageKey = row.host && row.titleKey ? `page ${row.host} ${row.titleKey} ${row.sizeKey}` : '';
    if ((linkKey && seen.has(linkKey)) || (pageKey && seen.has(pageKey))) return false;
    if (linkKey) seen.add(linkKey);
    if (pageKey) seen.add(pageKey);
    return true;
  });
  if (deduped.length <= 5) return deduped.map(row => row.item);
  const top = deduped.slice(0, 5);
  const reserved = [deduped.find(row => row.coreNutrition), deduped.find(row => row.manufacturer)]
    .filter((row, at, list) => row && list.indexOf(row) === at);
  for (const row of reserved) {
    if (top.includes(row)) continue;
    let replaceAt = -1;
    for (let at = top.length - 1; at >= 0; at -= 1) {
      if (!reserved.includes(top[at])) { replaceAt = at; break; }
    }
    if (replaceAt >= 0) top[replaceAt] = row;
  }
  const rest = deduped.filter(row => !top.includes(row));
  return [...top, ...rest].map(row => row.item);
}

export function packetCandidateWithSourceEvidence(value, items = [], estimate = null) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !items.length) return null;
  const per100 = value.nutrition_per_100g && typeof value.nutrition_per_100g === 'object' ? value.nutrition_per_100g : {};
  const perPack = value.nutrition_per_pack && typeof value.nutrition_per_pack === 'object' ? value.nutrition_per_pack : {};
  const allowedFlavourText = `${estimate?.food_name || ''} ${estimate?.product_variant || ''} ${value.brand || ''} ${value.product_name || value.food_name || ''} ${value.variant || ''}`;
  const baseIdentityItems = items.filter(item =>
    itemIdentityMatches(value, item, estimate, { deferClaimProof: true }));
  const identityItems = baseIdentityItems.filter(item => {
    // Weight and price carry their own labels or units in the
    // identity source. The same numbers as a rating, a review
    // count or a nutrient prove neither. Weight and price in
    // another flavour section prove neither either.
    const weights = value.multi_size === true && Array.isArray(value.candidate_weights_g)
      ? value.candidate_weights_g : [value.pack_weight_g];
    return weights.some(weight => labeledWeightEvidence(item, weight, allowedFlavourText)) &&
      (value.price_inr === undefined || labeledPriceEvidence(item, value.price_inr, allowedFlavourText, value.pack_weight_g));
  });
  if (!identityItems.length) return null;
  // A printed claim is proven in a source, never in the
  // candidate fields. One identity source may prove the
  // claim while another proves nutrition, but a claim no
  // identity source prints in the wanted flavour sections
  // keeps the candidate from matching this exact SKU.
  const claimProvenIn = item => claimsMatch(
    estimate?.claims, [], evidenceItemText(item, allowedFlavourText),
  );
  if ((estimate?.claims?.length || 0) && !baseIdentityItems.some(claimProvenIn)) return null;
  const sourceHostValue = sourceHost(value.source_url);
  const nutritionItems = [...items].sort((a, b) => {
    const aPreferred = a.link === value.source_url || (sourceHostValue && sourceHost(a.link) === sourceHostValue) ? 0 : 1;
    const bPreferred = b.link === value.source_url || (sourceHostValue && sourceHost(b.link) === sourceHostValue) ? 0 : 1;
    return aPreferred - bPreferred;
  });
  for (const item of nutritionItems) {
    if (!itemIdentityMatches(value, item, estimate, { deferClaimProof: true })) continue;
    // One basis must prove every core number beside its own
    // label in this source. Mixing a per-serve calorie with
    // per-100g macros is not evidence for either, and a core
    // number that only appears as a price or a weight is a
    // coincidence, never proof.
    const packWeight = Number(value.pack_weight_g) || 0;
    const printedServingGrams = new Set([
      ...explicitServingGrams(item, allowedFlavourText),
      ...identityItems.flatMap(identityItem => [...explicitServingGrams(identityItem, allowedFlavourText)]),
    ]);
    // Evidence reads one source at a time. Core values need
    // one basis in one source. Optional values may fill from
    // a second proven identity source on their own basis.
    const evidenceInItem = (sourceItem, name, key, candidateValue) => {
      if (candidateValue === undefined) return false;
      const contexts = nutritionBasisContexts(sourceItem, value, allowedFlavourText);
      const servingGrams = new Set([
        ...explicitServingGrams(sourceItem, allowedFlavourText),
        ...identityItems.flatMap(identityItem => [...explicitServingGrams(identityItem, allowedFlavourText)]),
      ]);
      const servingIs = target => target > 0 && [...servingGrams]
        .some(grams => Math.abs(grams - target) <= Math.max(0.11, target * 0.01));
      const itemWeightProven = labeledWeightEvidence(sourceItem, packWeight, allowedFlavourText);
      const contextsFor = contexts.filter(context => {
        if (name === 'per100') {
          return context.type === 'unknown' || context.type === 'per100'
            || (context.type === 'pack' && Math.abs(packWeight - 100) <= 0.11)
            || (context.type === 'serving' && servingIs(100));
        }
        return (context.type === 'serving' && servingIs(packWeight))
          || (context.type === 'per100' && Math.abs(packWeight - 100) <= 0.11)
          || ((context.type === 'pack' || context.type === 'unknown') && itemWeightProven);
      });
      if (labeledNutrientEvidence(sourceItem, key, candidateValue, contextsFor)) return true;
      const servingContexts = contexts.filter(context => context.type === 'serving');
      if (!servingContexts.length) return false;
      const basisGrams = name === 'per100' ? 100 : packWeight;
      if (!(basisGrams > 0)) return false;
      return [...servingGrams].some(grams => grams > 0
        && (name === 'per100' || grams <= packWeight + 0.5)
        && labeledNutrientEvidence(
          sourceItem, key, candidateValue * grams / basisGrams, servingContexts,
        ));
    };
    const evidenceFor = (name, key, candidateValue) =>
      evidenceInItem(item, name, key, candidateValue);
    const optionalEvidenceFor = (name, key, candidateValue) =>
      [...new Set([item, ...baseIdentityItems])].some(sourceItem =>
        evidenceInItem(sourceItem, name, key, candidateValue));
    const basis = (value.multi_size === true ? ['per100'] : ['per100', 'perPack']).find(name => {
      const source = name === 'per100' ? per100 : perPack;
      return ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].every(key =>
        evidenceFor(name, key, source[key]));
    });
    if (!basis) continue;
    const supported = structuredClone(value);
    // Optional values are proven on their own basis. An exact
    // per pack zero proven in a per pack section stays known
    // beside per 100 g core, and a per 100 g optional proven
    // there stays known beside per pack core. Only the
    // unproven basis value is dropped, never both.
    for (const key of ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g']) {
      const per100Supported = optionalEvidenceFor('per100', key, per100[key]);
      const perPackSupported = optionalEvidenceFor('perPack', key, perPack[key]);
      if (!per100Supported && supported.nutrition_per_100g) delete supported.nutrition_per_100g[key];
      if (!perPackSupported && supported.nutrition_per_pack) delete supported.nutrition_per_pack[key];
    }
    // Exact per pack core values ride along only when proven
    // on the per pack basis tied to this pack weight. Proven
    // per pack core also derives the per 100 g core, so the
    // candidate stands without an invented serving size.
    if (basis === 'perPack' && packWeight > 0) {
      supported.nutrition_per_100g = supported.nutrition_per_100g || {};
      for (const key of ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g']) {
        if (supported.nutrition_per_100g[key] === undefined && perPack[key] !== undefined) {
          supported.nutrition_per_100g[key] = perPack[key] * 100 / packWeight;
        }
      }
    } else if (supported.nutrition_per_pack) {
      for (const key of ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g']) {
        if (perPack[key] !== undefined
          && !evidenceFor('perPack', key, perPack[key])) {
          delete supported.nutrition_per_pack[key];
        }
      }
    }
    // The serving size field is proven only by printed
    // serving grams for this exact SKU. An unproven or
    // contradicted serving field is unknown: it never rides
    // along to scale a later merge on a wrong basis.
    if (supported.serving_size_g
      && ![...printedServingGrams].some(grams =>
        Math.abs(grams - supported.serving_size_g) <= Math.max(0.11, supported.serving_size_g * 0.01))) {
      delete supported.serving_size_g;
    }
    // One printed serving size in the source fills a missing
    // serving field. Two different printed servings, or a
    // printed serving contradicting the candidate field,
    // stay unknown instead of choosing one.
    if (!value.serving_size_g && !supported.serving_size_g && printedServingGrams.size === 1) {
      const [grams] = [...printedServingGrams];
      const maxWeight = value.multi_size === true && Array.isArray(value.candidate_weights_g)
        ? Math.max(...value.candidate_weights_g) : packWeight;
      if (grams > 0 && grams <= maxWeight + 0.5) supported.serving_size_g = grams;
    }
    supported.source_url = item.link;
    supported.source_name = sourceNameForHost(sourceHost(item.link)) || supported.source_name;
    // Candidate claims ride along only when a source prints
    // them for this flavour. An invented extra claim the
    // estimate never made stays unknown, never printed fact.
    if (Array.isArray(supported.claims)) {
      const proofItems = [...new Set([...baseIdentityItems, item])];
      supported.claims = supported.claims.filter(claim => proofItems.some(proofItem =>
        claimsMatch([claim], [], evidenceItemText(proofItem, allowedFlavourText))));
    }
    if (supported.ingredients) {
      const firstIngredient = normalizePacketText(String(supported.ingredients).split(/[,;]/)[0].replace(/\([^)]*\)/g, ' '));
      const proven = firstIngredient.length >= 3 && [...new Set([...baseIdentityItems, item])]
        .some(proofItem => normalizePacketText(evidenceItemText(proofItem, allowedFlavourText)).includes(firstIngredient));
      if (!proven) delete supported.ingredients;
    }
    return supported;
  }
  return null;
}

// Printed front energy per serve is identity. A candidate
// whose calories cannot make that printed serve is another
// SKU or another serving, however well the name matches. A
// known label serving, or a candidate serving smaller than
// the pack, pins the expected serve calories. With no known
// serving the printed serve still cannot pass the whole pack.
function printedPerServeMatches(estimate, candidate) {
  if (estimate?.printed_per_serve_calories === undefined
    || estimate?.printed_per_serve_calories === null) return true;
  const printed = Number(estimate.printed_per_serve_calories);
  if (!Number.isFinite(printed) || printed < 0) return true;
  const per100 = Number(candidate?.nutrition_per_100g?.calories_kcal);
  // A printed zero kcal serve is printed proof. Only a zero
  // calorie candidate can match it. A sugary regular variant
  // never matches a zero sugar bottle.
  if (printed === 0) return per100 === 0;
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
function offPriceWaiverSizeProof(estimate, candidate) {
  const packWeight = Number(candidate?.pack_weight_g) || 0;
  const printedWeight = Number(estimate?.pack_weight_grams) || 0;
  if (printedWeight > 0 && packWeight > 0
    && Math.abs(printedWeight - packWeight) <= Math.max(0.11, packWeight * 0.01)) return true;
  const labelServing = Number(estimate?.label_serving_grams) || 0;
  const candidateServing = Number(candidate?.serving_size_g) || 0;
  return estimate?.printed_per_serve_calories !== undefined
    && estimate?.printed_per_serve_calories !== null
    && Number(estimate.printed_per_serve_calories) >= 0
    && labelServing > 0 && candidateServing > 0
    && Math.abs(labelServing - candidateServing)
      <= Math.max(0.11, candidateServing * 0.01)
    && printedPerServeMatches(estimate, candidate);
}

export function packetIdentityMatches(estimate, candidate) {
  if (!estimate || !candidate) return false;
  const estimateBrand = estimate.brand || '';
  const estimateName = estimate.food_name || '';
  const candidateName = `${candidate.brand} ${candidate.product_name} ${candidate.variant || ''}`;
  const brandMatches = estimateBrand
    ? brandExactMatches(estimateBrand, candidate.brand)
    : brandTextIncludes(estimateName, candidate.brand)
      && !subsetOfKnownBrandIn(candidate.brand, estimateName);
  const joinedNameOverlap = (() => {
    const a = brandJoinedText(estimateName);
    const b = brandJoinedText(candidateName);
    return Boolean(a && b && (a.includes(b) || b.includes(a)));
  })();
  const productMatches = (tokenOverlap(estimateName, candidateName) >= 0.6
    || joinedNameOverlap)
    && specificTokensPresent(
      `${estimateName} ${estimate.product_variant || ''}`,
      candidateName,
      `${estimateBrand} ${(estimate.claims || []).join(' ')}`,
    );
  const variantTokens = (value) => new Set([...tokens(value)]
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
  // Zero variant words are additive identity. A printed zero
  // serve or a zero claim on the photo lets the candidate add
  // Black or Zero Sugar words the front read missed. Without
  // that printed proof the variant must match exactly.
  const zeroWords = new Set(['black', 'zero', 'sugar', 'no', 'free', 'diet', 'calorie']);
  const printedZero = estimate.printed_per_serve_calories !== undefined
    && estimate.printed_per_serve_calories !== null
    && Number(estimate.printed_per_serve_calories) === 0;
  const estimateZero = printedZero || Number(estimate.estimated_calories) === 0
    || isZeroSugarDrinkIdentity(`${estimateName} ${estimate.product_variant || ''} ${(estimate.claims || []).join(' ')}`);
  const additiveZeroVariant = estimateZero && candidateVariant.size > 0
    && [...estimateVariant].every(token => candidateVariant.has(token) || zeroWords.has(token))
    && [...candidateVariant].every(token => estimateVariant.has(token) || zeroWords.has(token));
  const variantMatches = !estimate.product_variant || additiveZeroVariant ||
    (candidateVariant.size > 0 && estimateVariant.size === candidateVariant.size &&
      [...estimateVariant].every(token => candidateVariant.has(token))) ||
    (!candidate.variant && packetTextIncludes(candidateName, estimate.product_variant));
  const priceMatches = estimate.price_inr === undefined ||
    (candidate.price_inr !== undefined && Math.abs(Number(estimate.price_inr) - candidate.price_inr) <= 0.01) ||
    (candidate.price_inr === undefined && candidate.source_kind === 'open_food_facts' && productMatches && tokenOverlap(estimateName, candidateName) >= 0.85
      && offPriceWaiverSizeProof(estimate, candidate));
  const identityEvidence = Boolean(estimate.product_variant || estimate.price_inr !== undefined || candidate.variant || candidate.price_inr !== undefined);
  const claimMatches = claimsMatch(estimate.claims, candidate.claims, candidateName);
  // Hindi printed identity beside an English candidate:
  // Devanagari name and variant, an exact English brand,
  // exact printed price and exact pack weight or printed
  // serve calories are one SKU. Hindi alone with no exact
  // brand, price or weight never matches an English row,
  // and the Hindi tokens keep their own cache identity.
  const estimateIdentityText = `${estimateName} ${estimate.product_variant || ''}`;
  const latinSpecific = [...specificTokensIn(estimateIdentityText, estimateBrand)]
    .filter(token => /[a-z]/.test(token));
  if (REGIONAL_SCRIPT_PATTERN.test(estimateIdentityText) && !latinSpecific.length) {
    const priceExact = estimate.price_inr !== undefined
      && candidate.price_inr !== undefined
      && Math.abs(Number(estimate.price_inr) - candidate.price_inr) <= 0.01;
    const weightExact = estimate.pack_weight_grams > 0
      && Math.abs(estimate.pack_weight_grams - candidate.pack_weight_g)
        <= Math.max(0.11, candidate.pack_weight_g * 0.01);
    const offWeightOnly = candidate.source_kind === 'open_food_facts'
      && estimate.price_inr !== undefined
      && offPriceWaiverSizeProof(estimate, candidate);
    return brandMatches && (priceExact || offWeightOnly)
      && (weightExact || (estimate.printed_per_serve_calories !== undefined && estimate.printed_per_serve_calories !== null && Number(estimate.printed_per_serve_calories) >= 0))
      && claimMatches && printedPerServeMatches(estimate, candidate);
  }
  // Missing variant fields on either side: the flavour words
  // in the names still name the variant, and a different or
  // subset flavour is a different SKU.
  const flavourMatches = flavourIdentityExact(
    `${estimateBrand} ${estimateName} ${estimate.product_variant || ''}`,
    candidateName,
  );
  return brandMatches && productMatches && variantMatches && priceMatches && claimMatches
    && flavourMatches && printedPerServeMatches(estimate, candidate)
    && (identityEvidence || joinedNameOverlap
      || tokenOverlap(estimateName, candidateName) >= 0.85);
}

const BADGE_ORDER = ['front', 'back_label', 'google_search', 'web_search', 'open_food_facts', 'unknown'];
const orderedBadges = (badges) => BADGE_ORDER.filter(badge => badges.has(badge));

function searchedPacketNutrition(candidate, precise = false) {
  const scale = (candidate.multi_size ? (candidate.serving_size_g || 100) : candidate.pack_weight_g) / 100;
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
  if (estimate.food_type === 'home_meal') return false;
  // A back_label food type from typed or voice words is a
  // claim, never a printed label. It must not hide a mixed
  // meal from the component search or finish exact unsearched.
  if (estimate.food_type === 'back_label' && kind !== 'voice') return false;
  return (estimate.ingredients?.length ?? 0) > 1 && Boolean(
    estimate.brand || estimate.product_variant || estimate.price_inr !== undefined ||
    estimate.claims?.length || estimate.needs_pack_weight ||
    estimate.food_type === 'back_label' || estimate.food_type === 'packet',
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
  // Several ingredients can carry the brand word, a homemade
  // Kurkure style chips beside the real Kurkure Masala Munch.
  // The ingredient naming the printed variant and the
  // specific product tokens is the packet component. A tie
  // stays ambiguous and never guesses.
  const pickByIdentity = indexes => {
    if (indexes.length <= 1) return indexes[0] ?? -1;
    const variant = candidate?.variant || estimate.product_variant || '';
    const identityText = candidate
      ? `${candidate.product_name || ''} ${candidate.variant || ''}`
      : `${estimate.food_name || ''} ${variant}`;
    const scored = indexes.map(index => {
      const name = ingredients[index].name || '';
      let score = 0;
      if (variant && packetTextIncludes(name, variant)) score += 10;
      score += [...specificTokensIn(identityText, brand || '')]
        .filter(token => specificTokensPresent(token, name)).length * 2;
      score += [...flavourTokensIn(identityText)]
        .filter(token => flavourTokensIn(name).has(token)).length * 3;
      return { index, score };
    }).sort((a, b) => b.score - a.score);
    return scored[0].score > 0 && scored[0].score > scored[1].score
      ? scored[0].index : -1;
  };
  if (!candidate) return pickByIdentity(brandMatches);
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
  if (identityMatches.length > 1) return pickByIdentity(identityMatches);
  return pickByIdentity(brandMatches);
}

// The packet component ingredient name for the one search.
// The combined mixed meal name would pollute the query and
// fragment the cache, and the first brand word ingredient
// may be a homemade lookalike, so the identity pick above
// names the component.
export function packetComponentName(estimate) {
  const index = packetComponentIndex(estimate);
  return index >= 0 ? estimate.ingredients[index].name : undefined;
}

// One exact packet name with no repeated part: a product
// name already carrying the brand, Kurkure Masala Munch for
// brand Kurkure, and a variant already inside the product
// name never repeat in the ingredient name.
function dedupePacketName(candidate) {
  const brand = String(candidate.brand || '').trim();
  let product = String(candidate.product_name || '').trim();
  const variant = String(candidate.variant || '').trim();
  if (brand && product) {
    const brandWords = brand.split(/\s+/).length;
    const productWords = product.split(/\s+/);
    if (productWords.length > brandWords
      && normalizePacketText(productWords.slice(0, brandWords).join(' '))
        === normalizePacketText(brand)) {
      product = productWords.slice(brandWords).join(' ');
    }
  }
  const parts = [brand, product].filter(Boolean);
  if (variant && !packetTextIncludes(parts.join(' '), variant)) parts.push(variant);
  return parts.join(' ');
}
function dedupeAdjacentNameWords(name) {
  const kept = [];
  for (const word of String(name || '').split(/\s+/).filter(Boolean)) {
    if (kept.length
      && normalizePacketText(kept.at(-1)) === normalizePacketText(word)) continue;
    kept.push(word);
  }
  return kept.join(' ');
}

// Ingredient source proof by flow. A printed label source is
// proof only in a photo, where the mixed prompt marks the
// packet ingredient itself. Typed and voice words claiming a
// printed label, and any searched source claim, strip to a
// plain AI estimate. Validation uses this same rule, so the
// printed mark survives the real photo flow.
export function hasPrintedLabelSource(rawSource) {
  const source = String(rawSource || '').toLowerCase();
  if (!/\b(?:printed|back|nutrition)\s+label\b/.test(source)
    && !/\blabel\s+(?:was\s+)?printed\b/.test(source)) return false;
  // A negated printed source is the opposite claim: not a
  // printed label, no printed label, without a back label,
  // printed label not visible and label not printed never
  // prove printed values, however the words are ordered.
  if (/\b(?:not|no|never|without|non|isn'?t|wasn'?t|aren'?t)\b[^.]{0,24}\b(?:printed|back|nutrition)\s+label\b/.test(source)) return false;
  if (/\b(?:printed|back|nutrition)\s+label\b[^.]{0,24}\b(?:not|never|no longer)\b[^.]{0,16}\b(?:visible|readable|available|provided|shown|seen|used)\b/.test(source)) return false;
  if (/\b(?:printed|back|nutrition)\s+label\b[^.]{0,16}\b(?:unavailable|missing|unreadable|illegible|absent|hidden)\b/.test(source)) return false;
  if (/\blabel\b[^.]{0,16}\b(?:not|never)\b[^.]{0,16}\b(?:visible|readable|printed|available|provided|shown|seen)\b/.test(source)) return false;
  if (/\blabel\b[^.]{0,16}\b(?:unavailable|missing|unreadable|illegible|absent)\b/.test(source)) return false;
  if (/\bno\s+label\b/.test(source)) return false;
  return true;
}

export function ingredientSourceForFlow(rawSource, kind = 'photo') {
  const source = String(rawSource || '').trim() || 'AI estimate';
  if (hasPrintedLabelSource(source)) return kind === 'photo' ? 'printed label' : 'AI estimate';
  // A negated printed claim strips to the plain estimate
  // source. It never rides along as a printed source name.
  if (/\b(?:printed|back|nutrition)\s+label\b/i.test(source)
    || /\blabel\b[^.]{0,16}\b(?:not|never|unavailable|missing|unreadable|illegible|absent)\b/i.test(source)
    || /\b(?:not|no|never|without)\b[^.]{0,16}\blabel\b/i.test(source)) return 'AI estimate';
  if (/web search|google search|open food facts/i.test(source)) return 'AI estimate';
  return source;
}

function printedPacketComponent(estimate, ingredient, kind = 'photo') {
  // Words alone never print a label: a back_label badge or
  // food type on a typed or voice estimate is a model claim.
  // In the real photo flow the mixed prompt marks the printed
  // packet ingredient itself, source printed label, and may
  // carry no back_label badge on the whole mixed meal. That
  // ingredient mark is the printed proof, in a photo only.
  if (kind === 'voice') return false;
  if (estimate.source_badges?.includes('back_label')) return true;
  return hasPrintedLabelSource(ingredient?.source);
}

// One printed mixed component proof for the server flow: the
// identifiable packet ingredient carries printed label values
// in a photo, so search may only fill its missing values and
// a failed search keeps the printed known values.
export function hasPrintedPacketComponent(estimate, kind = 'photo') {
  if (!estimate || kind === 'voice') return false;
  const index = packetComponentIndex(estimate);
  return index >= 0 && printedPacketComponent(estimate, estimate.ingredients[index], kind);
}

/**
 * Keep the whole mixed meal when the packet part cannot be proven. Only the
 * identifiable packet ingredient loses invented fiber and sugar. Serving,
 * home ingredients and core totals stay exactly as estimated.
 */
export function preserveMixedPacketEstimate(estimate, kind = 'photo') {
  const ingredients = (estimate.ingredients || []).map(item => ({ ...item }));
  const componentIndex = packetComponentIndex(estimate);
  const printedComponent = componentIndex >= 0
    && printedPacketComponent(estimate, ingredients[componentIndex], kind);
  const proven = estimate.needs_pack_weight !== true && Boolean(estimate.source_badges?.some(badge =>
    badge === 'google_search' || badge === 'web_search' || badge === 'open_food_facts'
    || (badge === 'back_label' && kind !== 'voice')));
  const badges = new Set((estimate.source_badges || []).filter(badge => badge !== 'unknown' && (kind !== 'voice' || (badge !== 'front' && badge !== 'back_label'))));
  if (kind === 'photo') badges.add('front');
  if (printedComponent) badges.add('back_label');
  if (proven || printedComponent) {
    // Printed known values survive a failed search. A printed
    // component with a known pack weight and known fiber and
    // sugar needs no pack weight search at all, even when the
    // model still flagged needs_pack_weight for a missing
    // optional total. Missing optional totals stay unknown.
    const component = printedComponent ? ingredients[componentIndex] : null;
    const printedComplete = printedComponent && estimate.pack_weight_grams > 0
      && component.fiber_g !== undefined && component.sugar_g !== undefined;
    const missingOptional = ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g']
      .some(field => estimate[field] === undefined);
    if (missingOptional || estimate.unknown_nutrients?.length) badges.add('unknown');
    const preserved = { ...estimate, food_type: 'mixed', ingredients, source_badges: orderedBadges(badges) };
    // A mixed total is known only when every ingredient
    // knows it. A printed component with missing fiber or
    // sugar never keeps an invented whole meal total beside
    // the unknown badge, and the unknown list names it.
    const unknownTotals = [
      ...(ingredients.some(item => item.fiber_g === undefined) ? ['fiber'] : []),
      ...(ingredients.some(item => item.sugar_g === undefined) ? ['sugar'] : []),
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
    // Printed values surviving a failed search carry no
    // searched origin. A proven searched component keeps
    // its source, a printed only component strips it.
    if (printedComponent && !proven) {
      delete preserved.source_name;
      delete preserved.source_url;
      delete preserved.source_confidence;
      preserved.source_badges = orderedBadges(new Set(
        preserved.source_badges.filter(badge =>
          !['google_search', 'web_search', 'open_food_facts'].includes(badge)),
      ));
    }
    if (printedComplete) delete preserved.needs_pack_weight;
    return preserved;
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
    if (itemIndex !== index || printedPacketComponent(estimate, item, kind)) return item;
    const { fiber_g: _fiber, sugar_g: _sugar, ...rest } = item;
    return rest;
  });
  return withMixedIngredientTotals(base, nextIngredients);
}

// A range or bound or approx amount eaten is ambiguous.
// It stays unknown and never scales exact nutrition by one
// end of the range. English and Hindi forms read the same.
function ambiguousPacketAmount(raw) {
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

function packetComponentAmount(quantity, candidate) {
  // A price figure names the pack and never counts packs.
  // Rs 20 pack is one pack and two Rs 20 packs are two.
  const raw = normalizeGroupedNumbersInText(String(quantity || '').slice(0, 500)).toLowerCase()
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
  const packWeight = candidate.pack_weight_g;
  // Nutrient grams in the quantity text, protein 2 g or
  // 20 g protein, name nutrition, never the amount eaten.
  const gramValues = [...raw.matchAll(/(\d+(?:\.\d+)?)\s*(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|litres?|liters?|l|ml|millilitres?|milliliters?|cl|centilitres?|centiliters?|fluid ounces?|fl\s*oz|ounces?|oz|lbs?|pounds?)\b/g)]
    .filter(match => {
      const before = raw.slice(Math.max(0, match.index - 24), match.index);
      const after = raw.slice(match.index + match[0].length, match.index + match[0].length + 24);
      return !/\b(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt|calories|energy)\s*[:\-]?\s*$/.test(before)
        && !/^\s*(?:of\s+)?(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt)\b/.test(after);
    })
    .map(match => Number(match[1]) * (PLAIN_UNIT_FACTORS.gram[match[2].replace(/\s+/g, ' ')] || 1))
    .filter(value => Number.isFinite(value) && value > 0 && value <= 5000);
  const distinctGrams = [...new Set(gramValues.map(value => Math.round(value * 10) / 10))];
  const countWords = {
    half: 0.5, aadha: 0.5, aadhi: 0.5, quarter: 0.25, chauthai: 0.25,
    'three quarters': 0.75, 'one quarter': 0.25, 'one third': 1 / 3,
    'one-half': 0.5, 'one half': 0.5,
    'two thirds': 2 / 3, dedh: 1.5, dhai: 2.5, paune: 0.75, paun: 0.75, sawa: 1.25, tihai: 1 / 3,
    ek: 1, one: 1, do: 2, two: 2,
    teen: 3, three: 3, char: 4, chaar: 4, four: 4, paanch: 5, panch: 5, five: 5,
    chhe: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8,
    nau: 9, nine: 9, das: 10, ten: 10,
  };
  // A fraction pack is a fraction, never its denominator: 1/2
  // pack is half a pack, not two packs. Half a pack, a half
  // pack, quarter pack and one and a half packs read the same.
  // Two and a half packs is two and a half, never the half
  // alone, and 2 1/2 packs and 2½ packs read the same way.
  const containerWord = '(?:packs?|packets?|bars?|pouch(?:es)?|bottles?|cans?|sachets?|box(?:es)?|tubs?|jars?|cartons?)';
  // A pack weight may sit between the count and the container:
  // half of a 56.2 g pack, half a 56.2 gm pack. That weight
  // names the pack, it is not the amount eaten.
  const descriptor = '(?:of\\s+(?:a\\s+|the\\s+)?)?(?:a\\s+|the\\s+)?(?:\\d+(?:\\.\\d+)?\\s*(?:kg|grammes?|grams?|gms?|gm|g|ml)\\s+)?(?:whole\\s+)?';
  const wholeWord = '(\\d+|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|nau|nine|das|ten)';
  // Every count form is an occurrence: half pack, pack ka
  // aadha, 50% pack, pack ka 50 percent and 1/2 pack are one
  // amount each. Two count occurrences in one quantity, 1
  // pack and 2 packs or half pack and half pack, never scale
  // exact nutrition by the first count alone.
  const percentWords = { pachchis: 25, pachas: 50, pachaas: 50, pachattar: 75, sau: 100 };
  const percentValue = token => percentWords[token] ?? Number(token);
  const occurrencePatterns = [
    // Hindi fraction words are exact amounts. Paune do is
    // one and three quarters. Sawa do is two and a quarter.
    // Teen chauthai is three quarters. Do tihai is two thirds.
    [new RegExp(`\\b(?:paune|paun)\\s+${wholeWord}[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      m => (countWords[m[1]] ?? Number(m[1])) - 0.25],
    [new RegExp(`\\bsawa\\s+${wholeWord}[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      m => (countWords[m[1]] ?? Number(m[1])) + 0.25],
    [new RegExp(`\\b${wholeWord}\\s+chauthai[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      m => (countWords[m[1]] ?? Number(m[1])) / 4],
    [new RegExp(`\\b${wholeWord}\\s+tihai[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      m => (countWords[m[1]] ?? Number(m[1])) / 3],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+${wholeWord}\\s+(chauthai|tihai)\\b`, 'g'),
      m => (countWords[m[1]] ?? Number(m[1])) / (m[2] === 'chauthai' ? 4 : 3)],
    [new RegExp(`\\b${wholeWord}[\\s-]+and[\\s-]+(?:a[\\s-]+)?half[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      m => (countWords[m[1]] ?? Number(m[1])) + 0.5],
    [new RegExp(`\\b(\\d+)\\s+(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      m => Number(m[1]) + Number(m[2]) / Number(m[3])],
    [new RegExp(`\\b(\\d+)\\s*([½¼¾⅓⅔])[\\s-]*${descriptor}${containerWord}\\b`, 'g'),
      m => Number(m[1]) + { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 }[m[2]]],
    [new RegExp(`\\b(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      m => Number(m[1]) / Number(m[2])],
    [new RegExp(`([½¼¾⅓⅔])[\\s-]*${descriptor}${containerWord}\\b`, 'g'),
      m => ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 })[m[1]]],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+(aadha|aadhi|half|quarter|chauthai|tihai|paune|paun)\\b`, 'g'),
      m => countWords[m[1]]],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+(\\d+)\\s*\\/\\s*(\\d+)\\b`, 'g'),
      m => Number(m[1]) / Number(m[2])],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+([½¼¾⅓⅔])`, 'g'),
      m => ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 })[m[1]]],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)(?![a-z])`, 'g'),
      m => percentValue(m[1]) / 100],
    [new RegExp(`\\b(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      m => percentValue(m[1]) / 100],
    [new RegExp(
      `\\b(?:a\\s+)?(three quarters|one quarter|one third|two thirds|one-half|one half|\\d+(?:\\.\\d+)?|half|aadha|aadhi|quarter|chauthai|tihai|paune|paun|sawa|dedh|dhai|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|nau|nine|das|ten)[\\s-]+${descriptor}${containerWord}\\b`, 'g',
    ), m => countWords[m[1]] ?? Number(m[1])],
    // A pack with no count word is one pack.
    [new RegExp(`\\b(?:a|an)\\s+${containerWord}\\b`, 'g'), () => 1],
  ];
  const occurrences = [];
  for (const [pattern, countOf] of occurrencePatterns) {
    for (const match of raw.matchAll(pattern)) {
      const count = countOf(match);
      if (!Number.isFinite(count) || count <= 0 || count > 20) continue;
      occurrences.push({ index: match.index, end: match.index + match[0].length, count });
    }
  }
  occurrences.sort((a, b) => a.index - b.index || b.end - a.end);
  const counts = [];
  for (const occurrence of occurrences) {
    if (counts.some(kept => occurrence.index < kept.end && kept.index < occurrence.end)) continue;
    counts.push(occurrence);
  }
  // The same amount repeated counts with multiplicity.
  // Two halves make one whole. Different amounts stay
  // ambiguous and never scale by the first amount alone.
  if (counts.length > 1 && counts.every(item => item.count === counts[0].count)) {
    const total = counts.reduce((sum, item) => sum + item.count, 0);
    if (!(total > 0 && total <= 20)) return null;
    counts.splice(0, counts.length, { ...counts[0], count: total });
  }
  // A Hindi fraction word with no exact amount covering it
  // stays unknown and never falls back to one whole pack.
  for (const match of raw.matchAll(/\b(?:paune|paun|sawa|chauthai|tihai)\b/g)) {
    if (!counts.some(item => match.index >= item.index && match.index < item.end)
      && !/^\s*(?:paune|paun|sawa|chauthai|tihai)(?:\s+(?:khaya|khaye|khayi|ate|eaten|had|finished|consumed))?\s*$/.test(raw)
      && !/\b(?:servings?|serves?|portions?|scoops?|cups?)\s+(?:ka|ki|of)\s*$/.test(raw.slice(0, match.index))
      && !new RegExp(`\\b(?:paune|paun|sawa|chauthai|tihai)\\b[^.]{0,24}\\b(?:servings?|serves?|portions?|scoops?|cups?)\\b`).test(raw.slice(match.index))) return null;
  }
  // A fraction of one pack above the whole pack beside a
  // share word is out of bound and stays unknown.
  if (/\b(?:share|hissa|hisse)\b/.test(raw)
    && /\b(?:packs?|packets?|bars?|bottles?|cans?|sachets?|box(?:es)?|tubs?|jars?|cartons?)\s+(?:ka|ki|of)\b/.test(raw)
    && counts.some(item => item.count > 1)) return null;
  // A serving amount is an amount eaten: 2 servings, one
  // serve, half a serving and ek serving scale by the
  // candidate serving grams, or by serving grams stated in
  // the quantity itself, 2 servings of 28.1 g. A serving
  // count with no known serving grams and no stated total
  // grams stays unknown, never a whole pack by default. A
  // parenthetical gram figure is the total eaten, so
  // 2 servings (28.1 g) beside a 28.1 g serving is
  // ambiguous and never guessed either way.
  const servingWord = '(?:servings?|serves?|portions?|scoops?|cups?|tablespoons?|tbsp|teaspoons?|tsp)';
  const servingPatterns = [
    [new RegExp(`\\b(?:paune|paun)\\s+${wholeWord}[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => (countWords[m[1]] ?? Number(m[1])) - 0.25],
    [new RegExp(`\\bsawa\\s+${wholeWord}[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => (countWords[m[1]] ?? Number(m[1])) + 0.25],
    [new RegExp(`\\b${wholeWord}\\s+chauthai[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => (countWords[m[1]] ?? Number(m[1])) / 4],
    [new RegExp(`\\b${wholeWord}\\s+tihai[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => (countWords[m[1]] ?? Number(m[1])) / 3],
    [new RegExp(`\\b(\\d+)\\s+(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => Number(m[1]) + Number(m[2]) / Number(m[3])],
    [new RegExp(`\\b(\\d+)\\s*([½¼¾⅓⅔])[\\s-]*(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => Number(m[1]) + { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 }[m[2]]],
    [new RegExp(`\\b(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => Number(m[1]) / Number(m[2])],
    [new RegExp(`([½¼¾⅓⅔])[\\s-]*(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 })[m[1]]],
    [new RegExp(`\\b(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => percentValue(m[1]) / 100],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+(three quarters|two thirds|one quarter|one third|one-half|one half|aadha|aadhi|half|quarter|chauthai|tihai|paune|paun)\\b`, 'g'),
      m => countWords[m[1]]],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+(\\d+)\\s*\\/\\s*(\\d+)\\b`, 'g'),
      m => Number(m[1]) / Number(m[2])],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+([½¼¾⅓⅔])`, 'g'),
      m => ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 })[m[1]]],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)(?![a-z])`, 'g'),
      m => percentValue(m[1]) / 100],
    [new RegExp(`\\b(?:a\\s+)?(three quarters|one quarter|one third|two thirds|one-half|one half|\\d+(?:\\.\\d+)?|half|aadha|aadhi|quarter|chauthai|tihai|paune|paun|sawa|dedh|dhai|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|nau|nine|das|ten)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => countWords[m[1]] ?? Number(m[1])],
    // A serving with no count word is one serving.
    [new RegExp(`\\b(?:a|an|one|ek)\\s+${servingWord}\\b`, 'g'), () => 1],
  ];
  const servingOccurrences = [];
  for (const [pattern, countOf] of servingPatterns) {
    for (const match of raw.matchAll(pattern)) {
      const count = countOf(match);
      if (!Number.isFinite(count) || count <= 0 || count > 20) continue;
      servingOccurrences.push({ index: match.index, end: match.index + match[0].length, count });
    }
  }
  servingOccurrences.sort((a, b) => a.index - b.index || b.end - a.end);
  const servingCounts = [];
  for (const occurrence of servingOccurrences) {
    if (servingCounts.some(kept => occurrence.index < kept.end && kept.index < occurrence.end)) continue;
    servingCounts.push(occurrence);
  }
  if (servingCounts.length > 1 && servingCounts.every(item => item.count === servingCounts[0].count)) {
    const total = servingCounts.reduce((sum, item) => sum + item.count, 0);
    if (!(total > 0 && total <= 20)) return null;
    servingCounts.splice(0, servingCounts.length, { ...servingCounts[0], count: total });
  }
  if (servingCounts.length > 1) return null;
  if (servingCounts.length === 1) {
    const servingCount = servingCounts[0].count;
    const eachMatch = /(\d+(?:\.\d+)?)\s*(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|ml|cl|centilitres?|centiliters?|fluid ounces?|fl\s*oz|ounces?|oz)\s+each\b/.exec(raw)
      || new RegExp(`${servingWord}\\s+of\\s+(\\d+(?:\\.\\d+)?)\\s*(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|ml|cl|centilitres?|centiliters?|fluid ounces?|fl\\s*oz|ounces?|oz)\\b`).exec(raw);
    const eachGrams = eachMatch
      ? Number(eachMatch[1]) * (PLAIN_UNIT_FACTORS.gram[eachMatch[2].replace(/\s+/g, ' ')] || 1)
      : null;
    const servingGrams = eachGrams || candidate.serving_size_g || null;
    if (counts.length) {
      // A pack count and a serving count in one quantity
      // must name the same grams, or the amount is ambiguous.
      if (counts.length !== 1 || !servingGrams) return null;
      const packGrams = counts[0].count * packWeight;
      const serveGrams = servingCount * servingGrams;
      if (Math.abs(packGrams - serveGrams) > Math.max(0.6, packGrams * 0.02)) return null;
      return { grams: packGrams, count: counts[0].count, servingCount };
    }
    if (servingGrams) {
      const totalGrams = servingCount * servingGrams;
      const otherGrams = distinctGrams.filter(grams =>
        Math.abs(grams - totalGrams) > Math.max(0.6, totalGrams * 0.02)
        && !(eachGrams && Math.abs(grams - eachGrams) <= Math.max(0.6, eachGrams * 0.02)));
      if (otherGrams.length) return null;
      return { grams: totalGrams, servingCount };
    }
    if (distinctGrams.length === 1) return { grams: distinctGrams[0], servingCount };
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
    const bareCount = bareWord ? countWords[bareWord[1]]
      : barePercent ? percentValue(barePercent[1]) / 100
        : bareFraction ? Number(bareFraction[1]) / Number(bareFraction[2])
          : bareUnicode ? ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 })[bareUnicode[1]] : null;
    if (bareCount !== null && bareCount !== undefined) {
      if (!(bareCount > 0 && bareCount <= 20)) return null;
      const wholeGrams = bareCount * packWeight;
      if (distinctGrams.length > 1) return null;
      if (distinctGrams.length === 1) {
        const grams = distinctGrams[0];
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
  // 1 pack, half eaten is half a pack, never the whole pack
  // beside the fraction. A fraction eaten beside any other
  // count is ambiguous.
  const trailingFraction = /\b(half|quarter)\s+(?:eaten|consumed|finished|had)\b/.exec(raw)
    || /\b(?:ate|had|eaten|consumed)\s+(?:a\s+)?(half|quarter)\b/.exec(raw);
  if (trailingFraction && counts.length) {
    if (counts.length === 1 && counts[0].count === 1) {
      const count = trailingFraction[1] === 'half' ? 0.5 : 0.25;
      return { grams: count * packWeight, count };
    }
    return null;
  }
  if (counts.length > 1) return null;
  if (counts.length === 1) {
    const { count } = counts[0];
    const wholeGrams = count * packWeight;
    if (distinctGrams.length > 1) return null;
    if (distinctGrams.length === 1) {
      const grams = distinctGrams[0];
      if (Math.abs(grams - wholeGrams) <= Math.max(0.6, wholeGrams * 0.02)) return { grams: wholeGrams, count };
      // A gram figure equal to the pack weight names the pack
      // itself: half pack (56.2 g) and 2 packs (56.2 g) eat
      // half and two of that pack, never the whole figure.
      if (Math.abs(grams - packWeight) <= Math.max(0.6, packWeight * 0.02)) {
        return { grams: wholeGrams, count };
      }
      // A stated gram amount under one pack is the amount
      // eaten, half pack (28.1 g) or half pack, ate 30 g.
      if (count < 1 && grams < packWeight) return { grams, count };
      if (grams < packWeight && /\b(eaten|consumed|had|ate)\b/.test(raw)) return { grams, count };
      return null;
    }
    return { grams: wholeGrams, count };
  }
  if (/^\s*(?:1\s+|one\s+|ek\s+)?(?:pack|packet|bar|pouch|bottle|can|sachet|box|tub|jar|carton)\s*$/.test(raw)) {
    return { grams: packWeight, count: 1 };
  }
  if (distinctGrams.length === 1) {
    // 56.2 g pack, half eaten: the gram figure names the pack
    // and the fraction names the amount.
    const trailing = /\b(half|quarter)\s+(?:eaten|consumed|finished|had)\b/.exec(raw)
      || /\b(?:ate|had|eaten|consumed)\s+(?:a\s+)?(half|quarter)\b/.exec(raw);
    if (trailing && Math.abs(distinctGrams[0] - packWeight) <= Math.max(0.6, packWeight * 0.02)) {
      const count = trailing[1] === 'half' ? 0.5 : 0.25;
      return { grams: count * packWeight, count };
    }
    return { grams: distinctGrams[0] };
  }
  if (distinctGrams.length > 1) return null;
  return null;
}

/**
 * Merge exact search into the packet ingredient only. Returns null when the
 * component or the amount eaten cannot be identified safely, so the caller
 * preserves the mixed meal with needs_pack_weight instead of guessing.
 */
export function mergeMixedPacketComponentEstimate(estimate, candidate, kind = 'photo') {
  if (!isMixedPacketEstimate(estimate, kind) || (estimate.ingredients?.length ?? 0) < 2) return null;
  if (!candidate.multi_size && estimate.pack_weight_grams &&
      Math.abs(estimate.pack_weight_grams - candidate.pack_weight_g) > Math.max(0.11, candidate.pack_weight_g * 0.01)) return null;
  const index = packetComponentIndex(estimate, candidate);
  if (index < 0) return null;
  const ingredient = estimate.ingredients[index];
  const amount = packetComponentAmount(ingredient.quantity, candidate);
  if (!amount) return null;
  const searchedPack = searchedPacketNutrition(candidate, true);
  const scale = amount.grams / (candidate.multi_size ? (candidate.serving_size_g || 100) : candidate.pack_weight_g);
  const round2 = value => Math.round(value * 100) / 100;
  const searched = {};
  for (const [, field] of NUTRIENTS) {
    if (searchedPack[field] !== undefined) {
      searched[field] = field === 'estimated_calories' || field === 'sodium_mg'
        ? Math.round(searchedPack[field] * scale)
        : round2(searchedPack[field] * scale);
    }
  }
  // Printed back label values win even when the model did not
  // return a pack weight or still flagged needs_pack_weight
  // for a missing optional value. Search may only fill
  // missing fiber and sugar on the printed component.
  const printedWins = printedPacketComponent(estimate, ingredient, kind);
  const exactName = dedupePacketName(candidate);
  const quantity = amount.servingCount !== undefined && amount.count === undefined
    ? `${amount.servingCount} ${amount.servingCount === 1 ? 'serving' : 'servings'} (${round1(amount.grams)} g)`
    : amount.count === 1 && Math.abs(amount.grams - candidate.pack_weight_g) <= 0.11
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
        name: tokenOverlap(ingredient.name, exactName) >= 0.6 ? dedupeAdjacentNameWords(ingredient.name) : exactName,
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
  const identityFilled = (!estimate.brand && Boolean(candidate.brand))
    || (!estimate.product_variant && Boolean(candidate.variant))
    || (estimate.price_inr === undefined && candidate.price_inr !== undefined)
    || (!(estimate.claims?.length) && Boolean(candidate.claims?.length))
    || (!estimate.pack_weight_grams && candidate.pack_weight_g > 0);
  const searchFilled = !printedWins || identityFilled
    || (ingredient.fiber_g === undefined && searched.fiber_g !== undefined)
    || (ingredient.sugar_g === undefined && searched.sugar_g !== undefined);
  const badges = new Set((estimate.source_badges || []).filter(badge => badge !== 'unknown' && (kind !== 'voice' || (badge !== 'front' && badge !== 'back_label'))));
  if (searchFilled) badges.add(candidate.source_kind);
  if (printedWins) badges.add('back_label');
  if (kind === 'photo') badges.add('front');
  const base = {
    ...estimate,
    food_type: 'mixed',
    brand: estimate.brand || candidate.brand,
    product_variant: estimate.product_variant || candidate.variant,
    price_inr: estimate.price_inr ?? candidate.price_inr,
    claims: estimate.claims?.length ? estimate.claims : candidate.claims,
    ...(estimate.pack_weight_grams ?? candidate.pack_weight_g ? { pack_weight_grams: estimate.pack_weight_grams ?? candidate.pack_weight_g } : {}),
    ...(candidate.multi_size ? { pack_sizes_g: candidate.candidate_weights_g } : {}),
    ...(candidate.ingredients ? { ingredients_text: candidate.ingredients } : {}),
    // A printed serving wins. Search fills it only when the
    // estimate carries no serving of its own.
    ...(estimate.label_serving_grams === undefined && candidate.serving_size_g
      ? { label_serving_grams: candidate.serving_size_g } : {}),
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
export function isIdentityRescuePlaceholder(estimate) {
  if (!estimate || typeof estimate !== 'object') return false;
  if (estimate.identity_rescue_placeholder === true) return true;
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

export function mergePacketSearchEstimate(estimate, rawCandidate, kind = 'photo') {
  if (estimate.food_type === 'home_meal') return null;
  if (isMixedPacketEstimate(estimate, kind)) return mergeMixedPacketComponentEstimate(estimate, rawCandidate, kind);
  if (!packetIdentityMatches(estimate, rawCandidate)) return null;
  // Multi size nutrition is exact per 100 g and on the
  // printed serving. Basis math uses that serving gram
  // amount, never a guessed pack weight.
  const multiSize = rawCandidate.multi_size === true;
  const basisGrams = rawCandidate.serving_size_g || 100;
  const candidate = multiSize ? { ...rawCandidate, pack_weight_g: basisGrams } : rawCandidate;
  const searched = searchedPacketNutrition(candidate);
  // Printed back label values always win. That covers the packet and
  // label flows and any estimate carrying a back_label badge, as long
  // as the pack weight was readable. Search only fills missing
  // values, and only when the printed basis is known, so a searched
  // whole pack number never lands beside printed per serve macros.
  // Typed and voice words never print a label, so a back_label
  // food type or badge there is a model claim and search
  // values replace it like any other packet estimate.
  // A needs_pack_weight flag beside a printed label only
  // asks search to fill what is missing. It never demotes
  // the printed values, so printed still wins and search
  // only fills the missing values on the printed basis.
  const rescuePlaceholder = isIdentityRescuePlaceholder(estimate);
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
  const merged = { ...estimate };
  if (kind === 'voice' && merged.food_type === 'back_label') merged.food_type = 'packet';
  const fields = merged;
  const wholeCalories = searched.estimated_calories;
  const close = (value, target) => target !== undefined && Math.abs(value - target) <= Math.max(8, target * 0.15);
  // The printed basis is the gram amount whose searched
  // calories match the printed calories: the whole pack, the
  // label serving, the estimate serving, the candidate
  // serving, or 100 g. A label read per 100 g with a 100 g
  // serving is a 100 g basis even when the searched serving
  // is 20 g, so missing values fill at the 100 g scale and
  // never at the 20 g serving scale beside per 100 g macros.
  let printedBasisGrams = null;
  if (printedCore && wholeCalories !== undefined) {
    const basisOptions = [
      candidate.pack_weight_g,
      estimate.label_serving_grams,
      estimate.serving_grams,
      candidate.serving_size_g,
      100,
    ].filter(grams => Number.isFinite(grams) && grams > 0)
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
      // basis is the serving it was read on, so missing
      // optional values fill at that scale, never unknown
      // only because zero cannot name a ratio.
      printedBasisGrams = estimate.serving_grams || estimate.label_serving_grams
        || candidate.serving_size_g || candidate.pack_weight_g;
    }
    if (printedBasisGrams === null && wholeCalories > 0
      && estimate.estimated_calories > 0) {
      // Printed per serve core with no serving grams anywhere:
      // the core ratios themselves name the basis. Calories
      // give the grams and every printed macro must agree at
      // that scale, so a per serve core fills its missing
      // optional values per serve and scales to the whole
      // pack in the packet flow, never mixing bases. A core
      // whose macros disagree at that scale stays unproven.
      const derivedGrams = estimate.estimated_calories / wholeCalories
        * candidate.pack_weight_g;
      const macroFields = ['protein_g', 'carbs_g', 'fat_g'];
      const macrosAgree = derivedGrams >= 1
        && derivedGrams <= candidate.pack_weight_g * 1.02
        && macroFields.every(field => {
          const whole = searched[field];
          const printed = estimate[field];
          if (!(whole > 0) || !(printed >= 0)) return false;
          const expected = whole * derivedGrams / candidate.pack_weight_g;
          return Math.abs(printed - expected) <= Math.max(0.6, expected * 0.2);
        });
      if (macrosAgree) printedBasisGrams = Math.round(derivedGrams * 10) / 10;
    }
    if (printedBasisGrams === null && kind === 'packet') {
      // The packet flow reads the whole pack, so printed
      // values that match no searched basis still stand as
      // whole pack values and search fills on that basis.
      printedBasisGrams = candidate.pack_weight_g;
    }
    if (printedBasisGrams === null && kind === 'label') {
      // The label flow reads one serving. The estimate
      // serving grams are that basis, before any searched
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
  // Scale for filling a missing printed value from searched whole
  // pack nutrition. Null means the printed basis is unproven, so
  // missing values stay unknown instead of mixing bases.
  const fillScale = !keepPrinted ? 1
    : kind === 'packet' && printedBasisGrams !== null ? 1
    : printedBasisGrams !== null ? printedBasisGrams / candidate.pack_weight_g
    : null;
  // A printed optional value copied from another label
  // column, per 100 g fiber beside per serve core, is known
  // on its own basis. When it matches the searched value on
  // that other basis and not on the core basis, convert it
  // to the core basis by exact scaling. It never stands
  // unconverted beside core values on a different basis,
  // and a value matching the core basis is never touched.
  if (keepPrinted && printedBasisGrams !== null) {
    for (const field of ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g']) {
      const printed = fields[field];
      const whole = searched[field];
      if (!(printed > 0) || !(whole > 0)) continue;
      const tolerance = expected => field === 'sodium_mg'
        ? Math.max(20, expected * 0.1) : Math.max(0.3, expected * 0.15);
      const atBasis = whole * printedBasisGrams / candidate.pack_weight_g;
      if (Math.abs(printed - atBasis) <= tolerance(atBasis)) continue;
      // Per serve optional beside per pack or per 100 g
      // core converts the same way: fiber 1 g from the
      // 28.1 g serve column beside whole pack core is 2 g
      // for the pack, never 1 g standing unconverted.
      for (const otherGrams of [100, candidate.pack_weight_g,
        estimate.label_serving_grams, candidate.serving_size_g,
        estimate.serving_grams]) {
        if (!(otherGrams > 0)) continue;
        if (Math.abs(otherGrams - printedBasisGrams) <= Math.max(0.11, printedBasisGrams * 0.01)) continue;
        const atOther = whole * otherGrams / candidate.pack_weight_g;
        if (Math.abs(printed - atOther) <= tolerance(atOther)) {
          const converted = printed * printedBasisGrams / otherGrams;
          fields[field] = field === 'sodium_mg'
            ? Math.round(converted) : Math.round(converted * 10) / 10;
          break;
        }
      }
    }
  }
  if (kind === 'packet' && printedCore && printedBasisGrams !== null && !printedWhole) {
    const ratio = candidate.pack_weight_g / printedBasisGrams;
    for (const [, field, , round] of NUTRIENTS) {
      if (typeof fields[field] === 'number') fields[field] = round(fields[field] * ratio);
    }
  }
  let nutritionFilled = false;
  for (const [, field, , round] of NUTRIENTS) {
    if (!keepPrinted) {
      if (searched[field] === undefined) delete fields[field];
      else fields[field] = searched[field];
      nutritionFilled = true;
    } else if (fields[field] === undefined && searched[field] !== undefined && fillScale !== null) {
      fields[field] = fillScale === 1 ? searched[field] : round(searched[field] * fillScale);
      nutritionFilled = true;
    }
  }
  const identityFilled = (!estimate.brand && Boolean(candidate.brand))
    || (!estimate.product_variant && Boolean(candidate.variant))
    || (estimate.price_inr === undefined && candidate.price_inr !== undefined)
    || (!(estimate.claims?.length) && Boolean(candidate.claims?.length))
    || (!unprovenPrinted && !estimate.pack_weight_grams && candidate.pack_weight_g > 0);
  const searchFilled = !unprovenPrinted && (nutritionFilled || identityFilled);
  if (!unprovenPrinted) merged.pack_weight_grams = estimate.pack_weight_grams ?? candidate.pack_weight_g;
  if (keepPrinted && printedBasisGrams !== null && kind === 'label') {
    merged.serving_grams = printedBasisGrams;
    merged.serving_description = `${printedBasisGrams} g`;
    merged.quantity = `${merged.pack_weight_grams} g`;
  } else if (keepPrinted && printedBasisGrams !== null && kind !== 'packet' && !printedWhole) {
    merged.serving_grams = printedBasisGrams;
    // Per serve printed values never sit under a whole pack
    // serving description.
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
      merged.serving_grams = basisGrams;
      merged.quantity = `${basisGrams} g`;
      merged.serving_description = `1 serving (${basisGrams} g)`;
    }
  } else if (rawCandidate.ingredients && !unprovenPrinted) {
    merged.ingredients_text = rawCandidate.ingredients;
  }
  // Printed with an unproven basis keeps its own serving text. Only
  // the missing pack weight above may be filled from search.
  if (unprovenPrinted) merged.needs_pack_weight = true;
  else delete merged.needs_pack_weight;
  delete merged.identity_rescue_placeholder;
  delete merged.ingredients;
  delete merged.unknown_nutrients;
  const missingUnknown = [
    ...(merged.fiber_g === undefined ? ['fiber'] : []),
    ...(merged.sugar_g === undefined ? ['sugar'] : []),
  ];
  if (missingUnknown.length) merged.unknown_nutrients = missingUnknown;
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
  if (kind === 'photo' && estimate.food_type === 'back_label') badges.add('back_label');
  else if (kind === 'photo') badges.add('front');
  if (kind === 'packet') {
    badges.add('front');
    if (!rescuePlaceholder) badges.add('back_label');
  }
  if (kind === 'label' && !rescuePlaceholder) badges.add('back_label');
  const missingOptional = ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g'].some(field => merged[field] === undefined);
  if (missingOptional) badges.add('unknown');
  else badges.delete('unknown');
  merged.source_badges = ['front', 'back_label', 'google_search', 'web_search', 'open_food_facts', 'unknown'].filter(badge => badges.has(badge));
  merged.confidence = searchFilled
    ? (candidate.confidence === 'high' && estimate.confidence !== 'low' ? 'high' : 'medium')
    : unprovenPrinted && estimate.confidence === 'high' ? 'medium' : estimate.confidence;
  return merged;
}

// One exact identity query for the one Exa search: brand,
// product, variant, printed claims, printed pack weight,
// printed price and printed per serve calories with its
// label serving. Parts already inside the food name are not
// repeated, so the query names the SKU once, in full.
// Exa snippet windows for Luna extraction and source
// evidence. A long page keeps its identity opening and the
// densest nutrition windows, wherever the table sits: a
// late per 100 g table with energy, protein, carbs and fat
// outranks early generic protein mentions, overlapping
// windows merge instead of repeating, and no window is cut
// mid value at the cap. One search stays one shortlist.
export function packetSearchSnippet(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 60000);
  if (clean.length <= 2500) return clean;
  const windows = [{ start: 0, end: 500, score: 40 }];
  const pattern = /nutrition|per\s*100|per\s+(?:pack|serving|serve|scoop|cup)|serving size|energy|calories|protein|carbohydrate|carbs|sodium|salt|fiber|fibre|sugar|saturated|trans fat|added sugar|pack weight|net (?:weight|qty|quantity)|mrp|price/gi;
  for (const match of clean.matchAll(pattern)) {
    let start = Math.max(0, match.index - 220);
    let end = Math.min(clean.length, match.index + 620);
    // Align a window on its nutrition heading so a filler
    // keyword before the table never cuts the table mid
    // value: the heading and the values after it stay whole.
    const heading = /\bnutrition\b|\bper\s*100\s*(?:g|ml)\b|\bper\s+(?:pack|serving|serve|scoop|cup)\b/i
      .exec(clean.slice(start, end));
    if (heading) {
      const headingAt = start + heading.index;
      start = Math.max(0, headingAt - 80);
      end = Math.min(clean.length, headingAt + 760);
    }
    const window = clean.slice(start, end).toLowerCase();
    let score = 0;
    if (/\bper\s*100\s*(?:g|ml)\b|\bper\s+(?:pack|serving|serve|scoop|cup)\b/.test(window)) score += 60;
    for (const label of ['energy', 'calories', 'protein', 'carbohydrate', 'carbs', 'fat', 'fiber', 'fibre', 'sugar', 'sodium', 'saturated', 'trans fat', 'added sugar']) {
      if (new RegExp(`\\b${label}\\b[^0-9]{0,24}\\d`).test(window)) score += 14;
    }
    if (/\bserving size\b[^0-9]{0,24}\d/.test(window)) score += 25;
    if (/\bingredients?\b/.test(window)) score += 18;
    if (/\b(?:net weight|pack weight|mrp|price)\b[^0-9]{0,24}\d/.test(window)) score += 20;
    if (/\d+(?:\.\d+)?\s*(?:g|ml)\b/.test(window)) score += 8;
    windows.push({ start, end, score });
  }
  // The identity opening is reserved first. Dense nutrition
  // windows fill only the space that remains after it.
  const opening = windows[0];
  windows.sort((a, b) => b.score - a.score || a.start - b.start);
  const chosen = [opening];
  let total = opening.end - opening.start + 5;
  for (const window of windows) {
    if (window.score < 20 && chosen.length >= 2) continue;
    if (chosen.some(kept => window.start < kept.end && kept.start < window.end)) continue;
    const length = window.end - window.start;
    if (total + length > 2450 && chosen.length) continue;
    chosen.push(window);
    total += length + 5;
    if (total >= 2400) break;
  }
  chosen.sort((a, b) => a.start - b.start);
  return chosen.map(window => clean.slice(window.start, window.end).trim())
    .join(' ... ').slice(0, 2500);
}

export function packetSearchQuery(estimate) {
  const parts = [];
  const add = (part, max = 200, exactPartOnly = false) => {
    const text = String(part || '').replace(/\s+/g, ' ').trim().slice(0, max).trim();
    if (!text) return;
    const needle = normalizePacketText(text);
    if (!needle) { parts.push(text); return; }
    if (exactPartOnly) {
      if (parts.some(entry => normalizePacketText(entry) === needle)) return;
    } else if (` ${normalizePacketText(parts.join(' '))} `.includes(` ${needle} `)) return;
    parts.push(text);
  };
  add(estimate?.food_name, 160);
  add(estimate?.brand, 80);
  add(estimate?.product_variant, 100);
  for (const claim of (Array.isArray(estimate?.claims) ? estimate.claims.slice(0, 8) : [])) {
    add(claim, 80, true);
  }
  if (estimate?.pack_weight_grams > 0) add(`${estimate.pack_weight_grams} g`);
  if (estimate?.price_inr !== undefined && estimate?.price_inr !== null) add(`Rs ${estimate.price_inr}`);
  if (estimate?.printed_per_serve_calories !== undefined
    && estimate?.printed_per_serve_calories !== null
    && Number(estimate.printed_per_serve_calories) >= 0) {
    add(estimate?.label_serving_grams > 0
      ? `${estimate.printed_per_serve_calories} kcal per ${estimate.label_serving_grams} g serve`
      : `${estimate.printed_per_serve_calories} kcal per serve`);
  }
  // Identity, weight, price and per serve calories are the
  // last parts and must survive the cap, so claims in the
  // middle give way first when the query runs long.
  let query = parts.join(' ');
  while (query.length > 500 && parts.length > 3) {
    const claimAt = parts.findIndex((part, index) => index >= 1
      && index < parts.length - 1
      && !/^\d+(?:\.\d+)? g$/.test(part) && !/^Rs /.test(part)
      && !/kcal per/.test(part)
      && normalizePacketText(part) !== normalizePacketText(estimate?.brand)
      && normalizePacketText(part) !== normalizePacketText(estimate?.product_variant));
    if (claimAt < 0) break;
    parts.splice(claimAt, 1);
    query = parts.join(' ');
  }
  return query.slice(0, 500).trim();
}

export function packetSearchPrompt(estimate, kind = 'photo') {
  const capText = (value, max) => typeof value === 'string'
    ? value.replace(/\s+/g, ' ').trim().slice(0, max) || null : null;
  const identity = {
    brand: capText(estimate.brand, 120),
    food_name: capText(estimate.food_name, 200),
    variant: capText(estimate.product_variant, 160),
    price_inr: estimate.price_inr ?? null,
    claims: (Array.isArray(estimate.claims) ? estimate.claims.slice(0, 8) : [])
      .map(claim => capText(claim, 120)).filter(Boolean),
    printed_pack_weight_g: estimate.pack_weight_grams ?? null,
    printed_per_serve_calories: estimate.printed_per_serve_calories ?? null,
    label_serving_grams: estimate.label_serving_grams ?? null,
  };
  return `Use only the provided search results to identify one exact packaged food SKU sold in India. Do not use any other search, browsing or model memory.
Identity read from the packet photo as JSON data: ${JSON.stringify(identity)}
Prefer manufacturer pages in the provided search results first, then major Indian retailers such as Blinkit, Zepto, Swiggy Instamart, BigBasket, Amazon India, Flipkart and JioMart. If retailer pages confirm exact identity weight and price but do not print nutrition, use a reliable nutrition database page for the same exact brand product and variant. Open Food Facts is last choice only when no manufacturer retailer or nutrition database source gives exact nutrition. Prefer a retailer or manufacturer page that prints exact nutrition per pack or per serve over rounded per 100 g database values.
For a mixed meal, food_name may also name unpackaged home food. Search only the packaged component identified by brand, product, variant, claims and printed price. Never search or return nutrition for the whole mixed meal.
Match brand, product, variant, claims and printed price exactly. Variant words such as Black, Zero Sugar, No Sugar, Sugar Free, Diet and Zero are exact identity and win over the generic brand. A zero sugar or Black cola is never the sugary regular cola and its exact zero calories and zero sugar stay zero. A printed 0 kcal per serve badge is printed proof and only a zero calorie candidate can match it. Keep the printed variant words in variant and put Zero Sugar or Black in claims as well. Never replace the printed variant with Zero Sugar alone. Price is a strong SKU signal. candidate_weights_g must contain exactly one number when exact_match is true. That number is the one weight sold for this exact identity at this exact printed price. Do not list weights for other prices, multipacks, combos, export packs or older listings. Rounded listings such as 56 g and 56.2 g are the same SKU weight and only the precise weight goes in candidate_weights_g. If the same identity and exact price can mean more than one real pack weight, exact_match must be false and candidate_weights_g lists those same price weights. If sources conflict on weight or nutrition, exact_match must be false. Never use a combo pack, multipack, export pack, another flavour, another price or a similar product. Never use values headed other product, competitor, category average, generic, homemade, imported or sample. Typical values or average values printed for this exact product are its label values. Hindi weight, price and serving labels with gram, ml and rupee units name the same exact fields. Distinct source pack sizes use the multi size rule below unless printed weight or printed price selects one size. Hindi MRP words with rupee words name printed price.
Return JSON only with keys exact_match, brand, product_name, variant, price_inr, claims, pack_weight_g, serving_size_g, candidate_weights_g, multi_size, ingredients, nutrition_per_100g, nutrition_per_pack, source_name, source_url, confidence, ambiguity. Copy ingredients exactly from the chosen source ingredient list when printed, omit when not printed. Multi size rule: when the same brand product variant and claims are sold in several pack sizes, for example oats or protein powder in 400 g, 1 kg and 2.5 kg, and the sources print the same nutrition per 100 g, the same serving size and the same ingredients for those sizes, and no printed price or printed pack weight selects one size, return exact_match true with multi_size true, candidate_weights_g listing every real size, no pack_weight_g, no price_inr, serving_size_g when printed, full nutrition_per_100g including fiber sugar sodium saturated fat trans fat and added sugar when printed, and ingredients. Pack weight unknown must not block exact per 100 g nutrition for a multi size product. If nutrition differs between sizes or an older recipe with different protein or claims is mixed in, use only sources matching the printed claims on the photo, for example 25 g protein, and exact_match false when that cannot be separated.
nutrition_per_100g and nutrition_per_pack keys are calories_kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, saturated_fat_g, trans_fat_g, added_sugar_g. When the chosen source prints nutrition per pack, copy those exact numbers into nutrition_per_pack. When it prints nutrition per serve and serving size equals pack weight, copy those exact numbers into nutrition_per_pack. Do not convert exact per pack values through rounded per 100 g values. Also fill nutrition_per_100g from the same source when printed, or calculate it from exact per pack values and pack weight.
A range or approximate weight, price or nutrition value is not exact: exact_match must be false when the only source gives a range or an approx value. A multipack piece weight or piece price, pack of 6 or Rs 20 each, is not a single pack. Drained weight is never pack weight and a unit price, Rs 20 per 100 g, is never the printed pack price. Per pack nutrition must come from a source that states the same pack weight. Copy nutrition on its printed basis, per 100 g, per serving, per scoop, per cup or per pack, and never move values from one basis to another. Values in an other size section belong to that size, never this pack.
Copy nutrition only from a reliable source for the exact SKU. Every core nutrition number must be printed in the chosen nutrition source. One source may prove exact identity weight and price while another source proves exact product nutrition. If no source prints core nutrition for the exact product and variant, exact_match must be false. Never use model memory or estimate nutrition from a similar product. Omit unknown nutrients. Never estimate fiber or sodium. Energy printed in kilojoules converts to kilocalories by dividing by 4.184. Convert salt grams to sodium milligrams only when the source clearly gives salt and no sodium, using sodium mg equals salt g multiplied by 400, and keep confidence medium.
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
  ['no-maida', 'No maida'],
  ['maida-free', 'Maida free'],
  ['pure-veg', 'Pure veg'],
  ['no-onion-no-garlic', 'No onion no garlic'],
  ['no-onion-garlic', 'No onion garlic'],
  ['onion-garlic-free', 'Onion garlic free'],
  ['no-refined-sugar', 'No refined sugar'],
  ['refined-sugar-free', 'Refined sugar free'],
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
]);

function openFoodFactsClaims(product) {
  const claims = [];
  const add = claim => {
    if (claim && !claims.some(entry => canonicalClaim(entry) === canonicalClaim(claim))) {
      claims.push(claim);
    }
  };
  const tags = Array.isArray(product.labels_tags) ? product.labels_tags.slice(0, 100) : [];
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
  for (const label of String(product.labels || '').slice(0, 1000).split(',').slice(0, 50)) {
    add(knownPhrases.get(canonicalClaim(label)));
  }
  return claims;
}

export function openFoodFactsCandidate(product) {
  if (!product || typeof product !== 'object') return null;
  // A listing sold only outside India is another market SKU.
  // Countries present with no India reject the row. No country
  // data at all stays unknown and identity decides as before.
  const countryTags = Array.isArray(product.countries_tags) ? product.countries_tags.slice(0, 100) : [];
  const countryNames = typeof product.countries === 'string'
    ? product.countries.slice(0, 1000).split(',').slice(0, 50).map(name => name.trim()).filter(Boolean) : [];
  const countries = [...countryTags, ...countryNames]
    .map(country => String(country || '').toLowerCase().trim()).filter(Boolean);
  if (countries.length && !countries.some(country =>
    country === 'india' || country === 'in' || country.endsWith(':india') || country.endsWith(':in'))) {
    return null;
  }
  const nutriments = product.nutriments || {};
  // Quantity commas are grouped or decimal, never stripped:
  // 1,000 g is one kilogram and 56,2 g is 56.2 g.
  // A long quantity field is capped before any pattern
  // reads it. The exact weight prints at the start of a
  // real quantity, never thousands of characters in.
  const quantityText = normalizeGroupedNumbersInText(
    String(product.quantity || (product.product_quantity ? `${product.product_quantity} ${product.product_quantity_unit || 'g'}` : '')).slice(0, 300),
  );
  // Every multipack form is ambiguous, single against total:
  // 6 x 50 g, 50 g x 6, 6*50g, pack of 6, 6 pack, 6 pcs.
  // One pack is a single pack, never a multipack: 1 pack
  // 56.2 g, 56.2 g (1 pack), pack of 1 and 1 x 56.2 g all
  // name the one pack weight beside them.
  const countForms = [
    ...quantityText.matchAll(/\b(?:pack|box|set) of (\d+(?:\.\d+)?)\b/gi),
    ...quantityText.matchAll(/\b(\d+(?:\.\d+)?)\s*[- ]?(?:packs?|packets?|pcs|pieces|bars|bottles|cans|pouches|sachets|boxes|tubs|jars|cartons)\b/gi),
  ];
  const timesForms = [...quantityText.matchAll(/(\d+(?:\.\d+)?)\s*(?:kg|grammes?|grams?|gms?|gm|g|ml|l)?\s*[x×*]\s*(\d+(?:\.\d+)?)/gi)];
  const offUnit = '(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|millilitres?|milliliters?|ml|cl|centilitres?|centiliters?|litres?|liters?|l|fluid ounces?|fl\\s*oz|ounces?|oz|lbs?|pounds?|किलोग्राम|किलो|ग्राम|ग्रा|मिलीलीटर|मिली|लीटर)';
  const servingSplitMatch = quantityText.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:servings?|serves?|portions?)\\s*(?:x|×|\\*|of)\\s*(\\d+(?:\\.\\d+)?)\\s*${offUnit}(?![a-z])`, 'i'))
    || quantityText.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:x|×|\\*)\\s*(\\d+(?:\\.\\d+)?)\\s*${offUnit}\\s*(?:servings?|serves?|portions?)\\b`, 'i'))
    || quantityText.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:servings?|serves?|portions?)\\s*\\(\\s*(\\d+(?:\\.\\d+)?)\\s*${offUnit}\\s*(?:each|per serving)?\\s*\\)`, 'i'));
  const servingSplitReverse = !servingSplitMatch && quantityText.match(
    new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${offUnit}\\s*(?:x|×|\\*)\\s*(\\d+(?:\\.\\d+)?)\\s*(?:servings?|serves?|portions?)\\b`, 'i'));
  const servingSplitApprox = Boolean((servingSplitMatch || servingSplitReverse)
    && /(?:~|≈|±|\+\/-|\bapprox\.?\b|\bapproximately\b|\babout\b|\baround\b|\broughly\b|\bnearly\b|\bnear\b|\balmost\b)[^,;|]{0,32}$/i
      .test(quantityText.slice(0, (servingSplitMatch || servingSplitReverse).index + 24)));
  if (countForms.some(match => Number(match[1]) !== 1)
    || (!servingSplitMatch && !servingSplitReverse
      && timesForms.some(match => Number(match[1]) !== 1 && Number(match[2]) !== 1))
    || /\bmulti\s*-?\s*pack\b/i.test(quantityText)) return null;
  // A promo quantity is ambiguous, base against total: 50 g
  // plus 10 g extra, 20 percent extra, buy one get one. The
  // first number is not proven as the whole pack weight, so
  // the listing is refused instead of guessing a basis.
  // Claim words in the quantity are identity and never a
  // promo. Sugar free and 100 percent whole wheat keep the
  // exact weight while extra free weight still refuses.
  const promoQuantityText = quantityText.toLowerCase()
    .replace(/\b100\s*(?:%|percent|per cent)\s+(?:whole\s*wheat|whole\s*grain|natural|organic)\b/g, ' ')
    .replace(/\b(?:sugar|gluten|fat|palm oil|preservatives?|maida|egg|trans fat|refined sugar|refined oil|onion garlic)\s*free\b/g, ' ');
  if (/\+|%|\bextra\b|\bfree\b|\bbonus\b|\bbogo\b|\bbuy\b[^.]*\bget\b/i.test(promoQuantityText)
    || /\bbuy\b[^.]*\bget\b|\bbogo\b|\d+\s*%\s*extra\b|\bextra\s+\d+\s*(?:g|ml)\b[^.]*\bfree\b/i
      .test(String(product.product_name || '').slice(0, 300))) return null;
  // Quantity forms print gm, gms, gram and grams as often as
  // g: 50 gm, 50 grams and a product_quantity_unit of gm are
  // the same exact weight.
  const unitGrams = unit => ({ kg: 1000, kilogram: 1000, kilograms: 1000, kilogramme: 1000, kilogrammes: 1000, g: 1, gm: 1, gms: 1, gram: 1, grams: 1, gramme: 1, grammes: 1, l: 1000, litre: 1000, litres: 1000, liter: 1000, liters: 1000, ml: 1, millilitre: 1, millilitres: 1, milliliter: 1, milliliters: 1, cl: 10, centilitre: 10, centilitres: 10, centiliter: 10, centiliters: 10,
    // Ounce and pound quantities are exact weights: 2 oz
    // is 56.7 g, 1 lb is 453.6 g and 12 fl oz is 355 ml.
    oz: 28.349523125, ounce: 28.349523125, ounces: 28.349523125,
    'fl oz': 29.5735295625, floz: 29.5735295625, 'fluid ounce': 29.5735295625, 'fluid ounces': 29.5735295625,
    lb: 453.59237, lbs: 453.59237, pound: 453.59237, pounds: 453.59237,
    'किलोग्राम': 1000, 'किलो': 1000, 'ग्राम': 1, 'ग्रा': 1,
    'मिलीलीटर': 1, 'मिली': 1, 'लीटर': 1000 })[unit.toLowerCase().replace(/\s+/g, ' ')];
  const weightPattern = /(\d+(?:\.\d+)?)\s*(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|millilitres?|milliliters?|ml|cl|centilitres?|centiliters?|litres?|liters?|l|fluid ounces?|fl\s*oz|ounces?|oz|lbs?|pounds?|किलोग्राम|किलो|ग्राम|ग्रा|मिलीलीटर|मिली|लीटर)(?![a-z])/gi;
  // Drained weight is never the pack weight. A net weight
  // named in the quantity wins, a leading weight before a
  // drained note is the pack, and a quantity naming only a
  // drained weight, or a drained weight before an unlabelled
  // second weight, is refused instead of guessed.
  let quantityMatch = null;
  {
    // The first weight is not always the pack weight. A
    // serving, drained, gross, shipping or nutrient weight
    // printed first never becomes the pack: serving 28.1 g,
    // net weight 56.2 g is a 56.2 g pack, and a quantity
    // naming only a serving or gross weight is unknown.
    const matches = [...quantityText.matchAll(weightPattern)];
    const classify = match => {
      const stripClaims = text => text
        .replace(/\b100\s*(?:%|percent|per cent)\s+(?:whole\s*wheat|whole\s*grain|natural|organic)\b/g, ' ')
        .replace(/\b(?:sugar|gluten|fat|palm oil|preservatives?|maida|egg|trans fat|refined sugar|refined oil|onion garlic)\s*free\b/g, ' ');
      const before = stripClaims(quantityText.slice(Math.max(0, match.index - 48), match.index).toLowerCase().split(/[,;|/]/).at(-1));
      const after = stripClaims(quantityText.slice(match.index + match[0].length, match.index + match[0].length + 28).toLowerCase());
      const netLabelled = /\bnet\s*(?:weight|quantity|wt)?\s*[:\-]?\s*$/.test(before)
        || /^\s*net\b/.test(after)
        || /(?:शुद्ध|नेट)\s*(?:वजन|भार)?\s*[:\-]?\s*$/.test(before);
      const approxSegment = /(?:~|≈|±|\+\/-|\bapprox\.?\b|\bapproximately\b|\babout\b|\baround\b|\broughly\b|\bnearly\b|\bnear\b|\balmost\b|\d\s*(?:-|\u2013|\u2014|to)\s*$)/.test(before)
        || /^\s*(?:-|\u2013|\u2014|to)\s*\d/.test(after);
      const bad = approxSegment
        || /\b(?:servings?|serves?|portions?|scoops?|cups?|drained|gross|shipping|shipment|package|protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt|calories|energy)\b[^.]{0,18}$/.test(before)
        || /(?:सर्विंग|परोस|छना|छाना|कुल|पैकेज|प्रोटीन|वसा|शर्करा|सोडियम|नमक|ऊर्जा)[^.]{0,18}$/.test(before)
        || /^\s*(?:drained|net drained|gross|shipping|servings?|serves?|portions?|scoops?|cups?|each)\b/.test(after)
        || /^\s*(?:of\s+)?(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt)\b/.test(after)
        || /^\s*[x×*]\s*\d+(?:\.\d+)?\s*(?:servings?|serves?|portions?)\b/.test(after)
        || /\bper\s*$/.test(before);
      return { match, netLabelled, bad: bad && !netLabelled };
    };
    const classified = matches.map(classify);
    const drainedAt = quantityText.toLowerCase().indexOf('drained');
    quantityMatch = classified.find(entry => entry.netLabelled && !entry.bad)?.match
      || classified.find(entry => !entry.bad
        && !(drainedAt >= 0 && drainedAt < entry.match.index))?.match
      || null;
    if (!quantityMatch && matches.length
      && (!(servingSplitMatch || servingSplitReverse) || servingSplitApprox)) {
      // Only guarded weights print, or a drained weight
      // stands before an unlabelled second weight. The
      // pack weight stays unknown instead of guessed.
      if (classified.every(entry => entry.bad) || drainedAt >= 0) return null;
    }
  }
  // A combined imperial quantity, 1 lb 2 oz, is the sum of
  // both parts, never the pound part alone.
  const combinedImperial = /^(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)\s+(\d+(?:\.\d+)?)\s*(?:ounces?|oz)\b/i
    .exec(quantityText.trim());
  const splitPackWeight = servingSplitApprox ? undefined
    : servingSplitMatch
      ? Number(servingSplitMatch[1]) * Number(servingSplitMatch[2]) * unitGrams(servingSplitMatch[3])
      : servingSplitReverse
        ? Number(servingSplitReverse[1]) * unitGrams(servingSplitReverse[2]) * Number(servingSplitReverse[3])
        : undefined;
  const statedPackWeight = combinedImperial
    ? Number(combinedImperial[1]) * 453.59237 + Number(combinedImperial[2]) * 28.349523125
    : quantityMatch
      ? Number(quantityMatch[1]) * unitGrams(quantityMatch[2])
      : undefined;
  if (splitPackWeight > 0 && statedPackWeight > 0
    && Math.abs(splitPackWeight - statedPackWeight) > Math.max(0.6, statedPackWeight * 0.02)) return null;
  const packWeight = statedPackWeight ?? splitPackWeight;
  const servingText = normalizeGroupedNumbersInText(String(product.serving_size || '').slice(0, 300));
  const pieceUnit = '(?:pieces?|pcs?|units?|items?|bars?|sachets?|pouches|pouch|cans?|bottles?|packs?|momos?|rotis?|chapatis?|bananas?|eggs?|idlis?|dosas?|samosas?|pakoras?|biscuits?|cookies?|slices?)';
  // A range can repeat the unit on both sides (15 g to 20 g).
  // Neither endpoint can be used for per-serving nutrition.
  const servingRange = new RegExp(`\\d\\s*(?:(?:${offUnit}|${pieceUnit}|servings?)\\s*)?(?:-|–|—|to|se)\\s*\\d`, 'i').test(servingText);
  const servingAmbiguous = servingRange || /(?:~|≈|±|\+\/-|\bapprox|\babout\b|\baround\b|\broughly\b|\bnear(?:ly)?\b|\balmost\b|\bdrained\b)/i.test(servingText);
  const servingWeightPattern = /(\d+(?:\.\d+)?)\s*(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|millilitres?|milliliters?|ml|cl|centilitres?|centiliters?|litres?|liters?|l|fluid ounces?|fl\s*oz|ounces?|oz|lbs?|pounds?|किलोग्राम|किलो|ग्राम|ग्रा|मिलीलीटर|मिली|लीटर)(?![a-z])/gi;
  const servingCandidates = [...servingText.matchAll(servingWeightPattern)].map(match => {
    const before = servingText.slice(Math.max(0, match.index - 48), match.index).toLowerCase().split(/[,;|/]/).at(-1);
    const after = servingText.slice(match.index + match[0].length, match.index + match[0].length + 28).toLowerCase();
    const ambiguous = /(?:~|≈|±|\+\/-|\bapprox\.?\b|\bapproximately\b|\babout\b|\baround\b|\broughly\b|\bnearly\b|\bnear\b|\balmost\b|\bdrained\b|\d\s*(?:-|\u2013|\u2014|to)\s*$)/.test(before)
      || /^\s*(?:-|\u2013|\u2014|to)\s*\d/.test(after);
    const servingLabelled = /\b(?:servings?|serves?|portions?|scoops?|cups?)\b[^.]{0,20}$/.test(before)
      || /^\s*(?:servings?|serves?|portions?)\b/.test(after)
      || /\bper\s*$/.test(before)
      || /(?:सर्विंग|परोस|प्रति)[^.]{0,20}$/.test(before)
      || /^\s*(?:सर्विंग|परोस)/.test(after);
    const packLabelled = /\b(?:pack|packet|container|bottle|can|box|net weight|net quantity)\b[^.]{0,20}$/.test(before)
      || /^\s*(?:pack|packet|container|bottle|can|box)\b/.test(after);
    return { match, ambiguous, servingLabelled, packLabelled };
  }).filter(entry => !entry.ambiguous);
  const servingMatch = servingRange ? null : servingCandidates.find(entry => entry.servingLabelled)?.match
    || servingCandidates.find(entry => !entry.packLabelled)?.match
    || null;
  // A per piece weight counts only with its piece count:
  // 2 cookies at 15 g each is a 30 g serving, and 15 g each
  // with no count stays unknown. serving_quantity takes
  // precedence as a structured weight, and a count unit
  // multiplies the per piece weight instead of reading as
  // grams, so dense cookie macros keep their real basis.
  const weight = `(\\d+(?:\\.\\d+)?)\\s*${offUnit}(?![a-z])`;
  const servingUnit = '(?:serving|serve|portion)';
  const perServingMatch = servingAmbiguous ? null
    : servingText.match(new RegExp(`${weight}\\s*(?:/\\s*|(?:per|each)\\s+)${servingUnit}\\b`, 'i'))
      || servingText.match(new RegExp(`\\b(?:per|each)\\s+${servingUnit}\\b[^0-9]{0,16}${weight}`, 'i'));
  const perServingGrams = perServingMatch
    ? Number(perServingMatch[1]) * unitGrams(perServingMatch[2]) : undefined;
  // A serving can contain several pieces. Never apply its total
  // weight once per piece, even when a structured count is present.
  const perPieceMatch = servingAmbiguous || perServingMatch ? null
    : servingText.match(new RegExp(`${weight}\\s*(?:each|(?:/\\s*|per\\s+)${pieceUnit})\\b`, 'i'))
      || servingText.match(new RegExp(`\\b(?:each|per\\s+${pieceUnit})\\b[^0-9]{0,16}${weight}`, 'i'));
  const perPieceGrams = perPieceMatch
    ? Number(perPieceMatch[1]) * unitGrams(perPieceMatch[2]) : null;
  const vulgarCounts = {
    '¼': 1 / 4, '½': 1 / 2, '¾': 3 / 4, '⅐': 1 / 7, '⅑': 1 / 9, '⅒': 1 / 10,
    '⅓': 1 / 3, '⅔': 2 / 3, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5,
    '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8,
  };
  const vulgar = Object.keys(vulgarCounts).join('');
  const countToken = `(?:\\d+\\s+\\d+\\s*/\\s*\\d+|\\d+\\s*[${vulgar}]|\\d+\\s*/\\s*\\d+|[${vulgar}]|\\d+(?:\\.\\d+)?|\\.\\d+)`;
  const pieceCountMatch = servingText.match(new RegExp(`(${countToken})\\s*${pieceUnit}\\b`, 'i'))
    || servingText.match(new RegExp(`\\b(?:pack|box|set) of\\s*(${countToken})(?=\\s|$|[,;)])`, 'i'))
    || servingText.match(new RegExp(`(${countToken})\\s*[- ]pack\\b`, 'i'));
  const pieceCount = (() => {
    const token = pieceCountMatch?.[1]?.trim();
    if (!token) return null;
    const fractionChar = vulgarCounts[token.at(-1)];
    if (fractionChar !== undefined) return Number(token.slice(0, -1).trim() || 0) + fractionChar;
    const fraction = token.match(/^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/);
    if (fraction) return Number(fraction[3]) > 0
      ? Number(fraction[1] || 0) + Number(fraction[2]) / Number(fraction[3]) : null;
    return Number(token);
  })();
  const splitServingGrams = (() => {
    if (servingAmbiguous || !(packWeight > 0)) return undefined;
    const fraction = servingText.match(/(\d+)\s*\/\s*(\d+)\s*(?:of\s+(?:a\s+|the\s+)?)?(?:pack|packet|container|bottle|can|box)\b/i);
    if (fraction && Number(fraction[2]) > 0 && Number(fraction[1]) < Number(fraction[2])) {
      return Math.round(packWeight * Number(fraction[1]) / Number(fraction[2]) * 100) / 100;
    }
    if (/\b(?:half|aadha|aadhi)\s+(?:of\s+(?:a\s+|the\s+)?)?(?:pack|packet|container|bottle|can|box)\b/i.test(servingText)) {
      return Math.round(packWeight / 2 * 100) / 100;
    }
    if (/\bquarter\s+(?:of\s+(?:a\s+|the\s+)?)?(?:pack|packet|container|bottle|can|box)\b/i.test(servingText)) {
      return Math.round(packWeight / 4 * 100) / 100;
    }
    const perPack = servingText.match(/(?:servings?|serves?|portions?)\s+per\s+(?:pack|packet|container|bottle|can|box)\s*[:\-]?\s*(\d+(?:\.\d+)?)/i)
      || servingText.match(/(\d+(?:\.\d+)?)\s*(?:servings?|serves?|portions?)\s+per\s+(?:pack|packet|container|bottle|can|box)\b/i)
      || servingText.match(/\b1\s*(?:pack|packet|container)\s*\/\s*(\d+(?:\.\d+)?)\s*(?:servings?|serves?|portions?)\b/i);
    return perPack && Number(perPack[1]) > 0
      ? Math.round(packWeight / Number(perPack[1]) * 100) / 100 : undefined;
  })();
  const textServingGrams = perServingGrams ?? splitServingGrams ?? (perPieceGrams !== null
    ? (pieceCount > 0 ? Math.round(perPieceGrams * pieceCount * 100) / 100 : undefined)
    : servingMatch ? Number(servingMatch[1]) * unitGrams(servingMatch[2]) : undefined);
  const servingQuantity = parseGroupedNumber(product.serving_quantity, 100000);
  const servingUnitKey = String(product.serving_quantity_unit || '')
    .toLowerCase().replace(/[^a-z]/g, '');
  const structuredServingGrams = !(servingQuantity > 0) ? undefined
    : ['g', 'gm', 'gms', 'gram', 'grams', 'gramme', 'grammes', 'ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters'].includes(servingUnitKey)
      ? servingQuantity
      : ['kg', 'kilogram', 'kilograms', 'kilogramme', 'kilogrammes', 'l', 'litre', 'litres', 'liter', 'liters'].includes(servingUnitKey)
        ? servingQuantity * 1000
        : ['cl', 'centilitre', 'centilitres', 'centiliter', 'centiliters'].includes(servingUnitKey) ? servingQuantity * 10
          : ['floz', 'fluidounce', 'fluidounces'].includes(servingUnitKey) ? servingQuantity * 29.5735295625
          : ['oz', 'ounce', 'ounces'].includes(servingUnitKey) ? servingQuantity * 28.349523125
            : ['lb', 'lbs', 'pound', 'pounds'].includes(servingUnitKey) ? servingQuantity * 453.59237
            : !servingUnitKey && !(perServingGrams > 0 && servingQuantity === pieceCount)
              && !(perPieceGrams !== null && textServingGrams !== undefined
              && (servingQuantity === perPieceGrams
                || Math.abs(servingQuantity * perPieceGrams - textServingGrams) < 0.01))
              ? servingQuantity : undefined;
  const countServingGrams = servingQuantity > 0 && perPieceGrams !== null
    && new RegExp(`^(?:${pieceUnit}|each)$`).test(servingUnitKey)
    ? Math.round(servingQuantity * perPieceGrams * 100) / 100 : undefined;
  const servingGrams = structuredServingGrams ?? countServingGrams ?? textServingGrams;
  // The source URL is Open Food Facts or it is nothing. A
  // retailer or invented URL on an Open Food Facts row never
  // rides along as a searched source, and a missing code
  // never becomes a product/undefined link. A valid barcode
  // code builds the canonical product URL, and a real Open
  // Food Facts product URL must name that same code.
  const codeText = String(product.code || '').trim();
  const validCode = /^\d{3,14}$/.test(codeText) ? codeText : null;
  let sourceUrl = null;
  try {
    const url = new URL(String(product.url || '').slice(0, 1000));
    const host = url.hostname.toLowerCase();
    // A fake Open Food Facts host, openfoodfacts.org.evil.com
    // or evilopenfoodfacts.org, or a credential dressing
    // another host as Open Food Facts, rejects the row. It
    // never launders into the canonical product URL.
    if (url.username || url.password
      || (host.includes('openfoodfacts')
        && host !== 'openfoodfacts.org' && !host.endsWith('.openfoodfacts.org'))) {
      return null;
    }
    const pathCode = url.pathname.match(/^\/product\/(\d{3,14})(?:\/|$)/)?.[1];
    if (url.protocol === 'https:' && (host === 'openfoodfacts.org' || host.endsWith('.openfoodfacts.org'))
      && pathCode && (!validCode || pathCode === validCode)) {
      sourceUrl = url.href;
    }
  } catch { /* an unparseable URL is no source URL */ }
  if (!sourceUrl && validCode) sourceUrl = `https://world.openfoodfacts.org/product/${validCode}`;
  if (!sourceUrl) return null;
  // Brand language prefixes are vocabulary, never the brand:
  // en:Kurkure and hi:kurkure in a string, an array or the
  // brands tags all name Kurkure. The first named brand wins.
  const stripBrandPrefix = value => String(value || '')
    .replace(/^[a-z]{2,3}:/i, '').trim();
  // An empty brands list or an empty brands string is no
  // brand at all, so the brands tags still name the brand.
  // A brand list names several brands, Kurkure, PepsiCo or
  // Kurkure; PepsiCo, in a string, in one array entry or in
  // the tags. The first named brand is the product brand,
  // never the whole list as one invented brand. Long lists
  // are capped before they are read.
  const splitBrandList = values => values.slice(0, 20)
    .flatMap(value => String(value || '').slice(0, 300).split(/[,;|/]/))
    .map(stripBrandPrefix).filter(Boolean).slice(0, 20);
  const namedBrands = splitBrandList(Array.isArray(product.brands) ? product.brands
    : typeof product.brands === 'string' ? [product.brands] : []);
  const tagBrands = splitBrandList(Array.isArray(product.brands_tags) ? product.brands_tags : []);
  const englishBrands = splitBrandList(Array.isArray(product.brands_en) ? product.brands_en
    : typeof product.brands_en === 'string' ? [product.brands_en] : []);
  // A Hindi brand or product name beside its English Open
  // Food Facts name is the English identity: the printed
  // English front and the English candidate are one SKU,
  // and a Devanagari only row still matches by that name.
  const offBrand = namedBrands[0] && /[a-z]/i.test(namedBrands[0])
    && !REGIONAL_SCRIPT_PATTERN.test(namedBrands[0])
    ? namedBrands[0]
    : englishBrands[0] || tagBrands[0] || namedBrands[0] || '';
  const rawProductName = typeof product.product_name === 'string' ? product.product_name : '';
  const englishProductName = [product.product_name_en, product.generic_name_en]
    .find(name => typeof name === 'string' && /[a-z]/i.test(name)) || '';
  const offProductName = /[a-z]/i.test(rawProductName)
    && !REGIONAL_SCRIPT_PATTERN.test(rawProductName)
    ? rawProductName : englishProductName || rawProductName;
  // Nutriment numbers sometimes arrive as strings. Sodium
  // and salt read through the same grouped number parser as
  // every other nutrient, never dropped for being a string.
  const sodiumGrams = parseGroupedNumber(nutriments.sodium_100g, 40);
  const saltGrams = parseGroupedNumber(nutriments.salt_100g, 100);
  // Salt and sodium are one value in two forms. When both
  // print and disagree past rounding, sodium 0.8 g beside
  // salt 1 g, neither form can be trusted and sodium stays
  // unknown while the exact core stands.
  const sodiumFromSodium = Number.isFinite(sodiumGrams) && sodiumGrams >= 0
    ? sodiumGrams * 1000 : undefined;
  const sodiumFromSalt = Number.isFinite(saltGrams) && saltGrams >= 0
    ? saltGrams * 400 : undefined;
  const sodiumConflict = sodiumFromSodium !== undefined && sodiumFromSalt !== undefined
    && Math.abs(sodiumFromSodium - sodiumFromSalt)
      > Math.max(50, Math.max(sodiumFromSodium, sodiumFromSalt) * 0.15);
  const sodium = sodiumConflict ? undefined
    : sodiumFromSodium ?? sodiumFromSalt;
  // Energy in kilojoules is the same printed energy:
  // energy-kj_100g, and energy_100g which Open Food Facts
  // stores in kilojoules unless its unit says kcal, convert
  // by dividing by 4.184. A kcal value and a kJ value that
  // disagree are a conflict, so calories stay unknown and
  // the row cannot stand as an exact candidate.
  const kcalValue = parseGroupedNumber(nutriments['energy-kcal_100g'], 2000);
  const kjValue = parseGroupedNumber(nutriments['energy-kj_100g'], 10000);
  const energyValue = parseGroupedNumber(nutriments.energy_100g, 10000);
  const energyUnit = String(nutriments.energy_unit || '').toLowerCase();
  const kjCandidates = [
    ...(Number.isFinite(kjValue) && kjValue >= 0 ? [kjValue / 4.184] : []),
    ...(Number.isFinite(energyValue) && energyValue >= 0 && energyUnit !== 'kcal'
      ? [energyValue / 4.184] : []),
  ];
  const kcalCandidates = [
    ...(Number.isFinite(kcalValue) && kcalValue >= 0 ? [kcalValue] : []),
    ...(Number.isFinite(energyValue) && energyValue >= 0 && energyUnit === 'kcal'
      ? [energyValue] : []),
  ];
  const allKcal = [...kcalCandidates, ...kjCandidates];
  const energyConflict = allKcal.length > 1
    && Math.max(...allKcal) - Math.min(...allKcal)
      > Math.max(10, Math.max(...allKcal) * 0.1);
  const caloriesKcal = energyConflict ? undefined
    : kcalCandidates[0] ?? kjCandidates[0];
  // Serving nutriments scale only with proven serving grams
  // inside the pack. Direct per 100 g values always win and
  // serving values only fill what they leave unknown.
  const servingScale = servingGrams > 0 && packWeight > 0
    && servingGrams <= packWeight + 0.5 ? 100 / servingGrams : undefined;
  const fromServing = (value, max) => {
    const parsed = parseGroupedNumber(value, max);
    return servingScale !== undefined && Number.isFinite(parsed) && parsed >= 0
      ? parsed * servingScale : undefined;
  };
  const servingKcal = fromServing(nutriments['energy-kcal_serving'], 2000)
    ?? (() => {
      const kj = fromServing(nutriments['energy-kj_serving'], 10000);
      if (kj !== undefined) return kj / 4.184;
      const energy = fromServing(nutriments.energy_serving, 10000);
      return energy === undefined ? undefined
        : energyUnit === 'kcal' ? energy : energy / 4.184;
    })();
  const servingSodiumGrams = fromServing(nutriments.sodium_serving, 40);
  const servingSaltGrams = fromServing(nutriments.salt_serving, 100);
  const servingSodium = servingSodiumGrams !== undefined
    ? servingSodiumGrams * 1000
    : servingSaltGrams !== undefined ? servingSaltGrams * 400 : undefined;
  const per100Value = (direct, servingValue) => {
    const parsed = parseGroupedNumber(direct, 100000);
    return Number.isFinite(parsed) && parsed >= 0 ? direct : servingValue;
  };
  return cleanPacketSearchCandidate({
    exact_match: true,
    brand: offBrand,
    product_name: offProductName,
    // No variant field exists on Open Food Facts, so variant
    // stays unknown here and identity must find the printed
    // variant phrase in the product name. Claims come only
    // from the controlled label vocabulary above.
    claims: openFoodFactsClaims(product),
    pack_weight_g: packWeight,
    candidate_weights_g: packWeight ? [packWeight] : [],
    serving_size_g: servingGrams,
    nutrition_per_100g: {
      calories_kcal: per100Value(caloriesKcal, servingKcal),
      protein_g: per100Value(nutriments.proteins_100g, fromServing(nutriments.proteins_serving, 100)),
      carbs_g: per100Value(nutriments.carbohydrates_100g, fromServing(nutriments.carbohydrates_serving, 100)),
      fat_g: per100Value(nutriments.fat_100g, fromServing(nutriments.fat_serving, 100)),
      fiber_g: per100Value(nutriments.fiber_100g, fromServing(nutriments.fiber_serving, 100)),
      sugar_g: per100Value(nutriments.sugars_100g, fromServing(nutriments.sugars_serving, 100)),
      sodium_mg: per100Value(sodium, servingSodium),
      saturated_fat_g: per100Value(nutriments['saturated-fat_100g'], fromServing(nutriments['saturated-fat_serving'], 100)),
      trans_fat_g: per100Value(nutriments['trans-fat_100g'], fromServing(nutriments['trans-fat_serving'], 100)),
      added_sugar_g: per100Value(nutriments['added-sugars_100g'], fromServing(nutriments['added-sugars_serving'], 100)),
    },
    source_name: 'Open Food Facts',
    source_url: sourceUrl,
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
  const claimSets = list.map(item => new Set((item.claims || [])
    .flatMap(claim => canonicalClaim(claim).split(' + '))
    .map(claim => claim.trim()).filter(Boolean)));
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
  // Different known brands or serving sizes are different
  // listings, never one merged serving: a 20 g serving beside
  // a 28 g serving for one pack weight is a conflict, and a
  // subset brand beside the full brand line conflicts too.
  const knownBrands = [...new Set(list.map(item => brandJoinedText(item.brand)).filter(Boolean))];
  if (knownBrands.length > 1) return { candidate: null, conflict: true };
  const knownServings = list.map(item => item.serving_size_g)
    .filter(serving => typeof serving === 'number' && Number.isFinite(serving) && serving > 0);
  if (knownServings.length > 1
    && Math.max(...knownServings) - Math.min(...knownServings)
      > Math.max(0.11, Math.max(...knownServings) * 0.01)) {
    return { candidate: null, conflict: true };
  }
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
  // Different known prices are different SKUs, same as
  // different known variants. One known price beside unknown
  // prices is only incomplete and fills in below.
  const knownPrices = [...new Set(list.map(item => item.price_inr)
    .filter(price => typeof price === 'number' && Number.isFinite(price)))];
  if (knownPrices.length > 1
    && Math.max(...knownPrices) - Math.min(...knownPrices) > 0.01) {
    return { candidate: null, conflict: true };
  }
  const preciseWeight = weights.find(weight => !Number.isInteger(weight)) ?? weights[0];
  const precise = list.filter(item => item.pack_weight_g === preciseWeight);
  // The most complete listing is the base: controlled claims,
  // a known variant and serving, every known optional nutrient
  // and exact per pack values all count. Optional completeness
  // matters as much as identity completeness, so a listing
  // knowing fiber, sodium and trans fat beats one knowing
  // only a claim.
  const optionalKeys = ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g'];
  const completeness = item => (item.claims?.length || 0) * 4
    + (item.variant ? 2 : 0)
    + (item.serving_size_g ? 1 : 0)
    + optionalKeys.filter(key => item.nutrition_per_100g?.[key] !== undefined).length * 2
    + Object.keys(item.nutrition_per_pack || {}).length;
  const candidate = [...precise].sort((a, b) => completeness(b) - completeness(a))[0];
  // Non conflicting listings of one SKU merge instead of
  // discarding known values: an optional nutrient, claim,
  // variant, serving or price known on any listing fills the
  // base when the base does not know it. Values already
  // agreed inside the conflict limits above, so a filled
  // value never contradicts the base. Exact per pack values
  // only merge from the same precise weight, never from a
  // rounded listing of a slightly different weight.
  let merged = candidate;
  const ensureClone = () => {
    if (merged === candidate) {
      merged = {
        ...candidate,
        claims: [...(candidate.claims || [])],
        nutrition_per_100g: { ...candidate.nutrition_per_100g },
        ...(candidate.nutrition_per_pack
          ? { nutrition_per_pack: { ...candidate.nutrition_per_pack } } : {}),
      };
    }
    return merged;
  };
  for (const item of list) {
    if (item === candidate) continue;
    const knownClaims = new Set((merged.claims || [])
      .flatMap(claim => canonicalClaim(claim).split(' + '))
      .map(claim => claim.trim()).filter(Boolean));
    for (const claim of item.claims || []) {
      const atomics = canonicalClaim(claim).split(' + ').map(part => part.trim()).filter(Boolean);
      if (atomics.some(atomic => !knownClaims.has(atomic))) {
        ensureClone().claims.push(claim);
        for (const atomic of atomics) knownClaims.add(atomic);
      }
    }
    if (!merged.variant && item.variant) ensureClone().variant = item.variant;
    if (!merged.serving_size_g && item.serving_size_g) {
      ensureClone().serving_size_g = item.serving_size_g;
    }
    if (merged.price_inr === undefined && item.price_inr !== undefined) {
      ensureClone().price_inr = item.price_inr;
    }
    for (const key of optionalKeys) {
      if (merged.nutrition_per_100g[key] === undefined
        && item.nutrition_per_100g?.[key] !== undefined) {
        ensureClone().nutrition_per_100g[key] = item.nutrition_per_100g[key];
      }
    }
    if (item.pack_weight_g === merged.pack_weight_g && item.nutrition_per_pack) {
      for (const [key, value] of Object.entries(item.nutrition_per_pack)) {
        if (merged.nutrition_per_pack?.[key] === undefined) {
          const target = ensureClone();
          target.nutrition_per_pack = target.nutrition_per_pack || {};
          target.nutrition_per_pack[key] = value;
        }
      }
    }
  }
  if (merged !== candidate) {
    // A merged optional set must still fit the core. Fiber
    // from one listing plus sugar from another can pass the
    // carbs together even when each fit alone. Impossible
    // merged optional values stay unknown, core stands.
    const nutrition = merged.nutrition_per_100g;
    const dropOptional = key => {
      delete nutrition[key];
      if (merged.nutrition_per_pack) delete merged.nutrition_per_pack[key];
    };
    for (const [key, limit] of [['fiber_g', nutrition.carbs_g], ['sugar_g', nutrition.carbs_g],
      ['saturated_fat_g', nutrition.fat_g], ['trans_fat_g', nutrition.fat_g],
      ['added_sugar_g', nutrition.sugar_g ?? nutrition.carbs_g]]) {
      if (nutrition[key] !== undefined && nutrition[key] > limit + 0.2) dropOptional(key);
    }
    if (nutrition.fiber_g !== undefined && nutrition.sugar_g !== undefined
      && nutrition.fiber_g + nutrition.sugar_g > nutrition.carbs_g + 0.2) {
      dropOptional('fiber_g');
      dropOptional('sugar_g');
    }
    if (nutrition.saturated_fat_g !== undefined && nutrition.trans_fat_g !== undefined
      && nutrition.saturated_fat_g + nutrition.trans_fat_g > nutrition.fat_g + 0.2) {
      dropOptional('saturated_fat_g');
      dropOptional('trans_fat_g');
    }
  }
  return { candidate: merged, conflict: false };
}
