// Round 24 server helpers. Pure functions so the rules can be
// tested without booting the server. server.mjs wires them in.
import { normalizeGroupedNumbersInText } from './packet-search.mjs';

// ------------------------------------------------------------------
// Chat daily budget day in IST. The user day starts at midnight in
// India, not at 5:30 in the morning when the UTC date flips.
const istDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});
export function istChatDay(date = new Date()) {
  const parts = istDayFormatter.formatToParts(date);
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
  'one-half': 0.5, 'one half': 0.5,
  dedh: 1.5, dhai: 2.5, paune: 0.75, paun: 0.75, sawa: 1.25, tihai: 1 / 3,
};
const PACK_CONTAINER = '(?:packs?|packets?|bars?|pouch(?:es)?|bottles?|cans?|sachets?|box(?:es)?|tubs?|jars?|cartons?)';
// A fraction pack is a fraction, never its denominator: 1/2
// pack is half a pack, not two packs. Half a pack, a half
// pack, quarter pack and one and a half packs read the same.
// Two and a half packs is two and a half, never the half
// alone, and 2 1/2 packs and 2½ packs read the same way.
// A price figure names the pack and never counts packs.
// Rs 20 pack is one pack and do Rs 20 pack is two packs.
// The price words blank out with their length kept so every
// count span still points at the spoken amount words.
function blankPricePhrases(text) {
  const blank = match => ' '.repeat(match.length);
  return String(text || '')
    .replace(/\b(?:rs\.?|inr|mrp|₹)\s*\d+(?:\.\d+)?\s*(?:wala|wali|ka|ki|ke)?\b/g, blank)
    .replace(/\b\d+(?:\.\d+)?\s*(?:rs\.?|rupees?|rupaye|rupya|inr|₹)\s*(?:wala|wali|ka|ki|ke)?\b/g, blank)
    .replace(/\b\d+(?:\.\d+)?\s+(?:wala|wali)\b/g, blank)
    .replace(/\b(?:bees|pachaas|pachas|das|pandrah|tees|chaalis|chalis|sau)\s+(?:rupaye|rupya|rupees?)\s*(?:wala|wali|ka|ki|ke)?\b/g, blank);
}

function packCountsFromText(rawText) {
  const text = blankPricePhrases(rawText);
  // A pack weight may sit between the count and the container:
  // aadha 56 gram pack, half of a 56 g pack, do 56 gram pack.
  // That weight names the pack, the count names the amount.
  // Every count form is an occurrence, percent and pack ka
  // aadha included: 50% pack, pack ka 50 percent, pachas
  // percent pack and pack ka aadha are half a pack. Two
  // occurrences in one clause are two amounts, never the
  // first count alone.
  const descriptor = '(?:\\s+(?:of\\s+)?(?:a\\s+|the\\s+)?(?:\\d+(?:\\.\\d+)?\\s*(?:kg|grams?|gms?|gm|g|ml)\\s+)?(?:whole\\s+)?)?';
  const wholeWord = '(\\d+|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|chhah|six|saat|seven|aath|eight|nau|nine|das|ten)';
  const percentWords = { pachchis: 25, pachas: 50, pachaas: 50, pachattar: 75, sau: 100 };
  const percentValue = token => percentWords[token] ?? Number(token);
  const patterns = [
    // Hindi fraction words are exact amounts. Paune do is
    // one and three quarters. Sawa do is two and a quarter.
    // Teen chauthai is three quarters. Do tihai is two
    // thirds. The whole word beside the fraction is part
    // of the amount and never stands alone.
    [new RegExp(`\\b(?:paune|paun)\\s+${wholeWord}${descriptor}${PACK_CONTAINER}\\b`, 'g'),
      m => (PACK_COUNT_WORDS[m[1]] ?? Number(m[1])) - 0.25],
    [new RegExp(`\\bsawa\\s+${wholeWord}${descriptor}${PACK_CONTAINER}\\b`, 'g'),
      m => (PACK_COUNT_WORDS[m[1]] ?? Number(m[1])) + 0.25],
    [new RegExp(`\\b${wholeWord}\\s+chauthai${descriptor}${PACK_CONTAINER}\\b`, 'g'),
      m => (PACK_COUNT_WORDS[m[1]] ?? Number(m[1])) / 4],
    [new RegExp(`\\b${wholeWord}\\s+tihai${descriptor}${PACK_CONTAINER}\\b`, 'g'),
      m => (PACK_COUNT_WORDS[m[1]] ?? Number(m[1])) / 3],
    [new RegExp(`\\b${PACK_CONTAINER}\\s+(?:ka|ki|of)\\s+${wholeWord}\\s+(chauthai|tihai)\\b`, 'g'),
      m => (PACK_COUNT_WORDS[m[1]] ?? Number(m[1])) / (m[2] === 'chauthai' ? 4 : 3)],
    [new RegExp(`\\b${wholeWord}[\\s-]+and[\\s-]+(?:a[\\s-]+)?half${descriptor}${PACK_CONTAINER}\\b`, 'g'),
      m => (PACK_COUNT_WORDS[m[1]] ?? Number(m[1])) + 0.5],
    [new RegExp(`\\b(\\d+)\\s+(\\d+)\\s*\\/\\s*(\\d+)${descriptor}${PACK_CONTAINER}\\b`, 'g'),
      m => Number(m[1]) + Number(m[2]) / Number(m[3])],
    [new RegExp(`\\b(\\d+)\\s*([½¼¾⅓⅔])${descriptor}${PACK_CONTAINER}\\b`, 'g'),
      m => Number(m[1]) + { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 }[m[2]]],
    [new RegExp(`\\b(\\d+)\\s*\\/\\s*(\\d+)${descriptor}${PACK_CONTAINER}\\b`, 'g'),
      m => Number(m[1]) / Number(m[2])],
    [new RegExp(`([½¼¾⅓⅔])${descriptor}${PACK_CONTAINER}\\b`, 'g'),
      m => ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 })[m[1]]],
    [new RegExp(`\\b${PACK_CONTAINER}\\s+(?:ka|ki|of)\\s+(aadha|aadhi|half|quarter|chauthai|tihai|paune|paun)\\b`, 'g'),
      m => PACK_COUNT_WORDS[m[1]]],
    [new RegExp(`\\b${PACK_CONTAINER}\\s+(?:ka|ki|of)\\s+(\\d+)\\s*\\/\\s*(\\d+)\\b`, 'g'),
      m => Number(m[1]) / Number(m[2])],
    [new RegExp(`\\b${PACK_CONTAINER}\\s+(?:ka|ki|of)\\s+([½¼¾⅓⅔])`, 'g'),
      m => ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 })[m[1]]],
    [new RegExp(`\\b${PACK_CONTAINER}\\s+(?:ka|ki|of)\\s+(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)(?![a-z])`, 'g'),
      m => percentValue(m[1]) / 100],
    [new RegExp(`\\b(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)${descriptor}${PACK_CONTAINER}\\b`, 'g'),
      m => percentValue(m[1]) / 100],
    [new RegExp(`\\b(?:a\\s+)?(three quarters|one quarter|one third|two thirds|one-half|one half|\\d+(?:\\.\\d+)?|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|chhah|six|saat|seven|aath|eight|nau|nine|das|ten|aadha|aadhi|half|quarter|chauthai|tihai|paune|paun|sawa|dedh|dhai)${descriptor}${PACK_CONTAINER}\\b`, 'g'),
      m => PACK_COUNT_WORDS[m[1]] ?? Number(m[1])],
    // A bare fraction beside an eaten word names the share
    // of the pack eaten. The pack word itself may be absent
    // in typed and voice words. A percent claim away from
    // the eaten word never becomes an amount here.
    [new RegExp(`\\b(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)(?![a-z])\\s+(?:(?:mera|meri|mere|my)\\s+)?(?:khaya|khaye|khayi|ate|eaten|had|finished|khatam|piya|piye|drank|consumed|hissa|hisse|share)\\b`, 'g'),
      m => percentValue(m[1]) / 100],
    [new RegExp(`\\b(?:khaya|khaye|khayi|ate|eaten|had|finished|khatam|piya|piye|drank|consumed|hissa|hisse|share)\\b[^;]{0,16}?\\b(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)(?![a-z])`, 'g'),
      m => percentValue(m[1]) / 100],
    [new RegExp(`\\b(\\d+)\\s*\\/\\s*(\\d+)\\s+(?:khaya|khaye|khayi|ate|eaten|had|finished|khatam|piya|piye|drank|consumed|hissa|hisse|share)\\b`, 'g'),
      m => Number(m[1]) / Number(m[2])],
    [new RegExp(`\\b(?:khaya|khaye|khayi|ate|eaten|had|finished|khatam|piya|piye|drank|consumed|hissa|hisse|share)\\b[^;]{0,16}?\\b(\\d+)\\s*\\/\\s*(\\d+)\\b`, 'g'),
      m => Number(m[1]) / Number(m[2])],
    [new RegExp(`([½¼¾⅓⅔])\\s*(?:khaya|khaye|khayi|ate|eaten|had|finished|khatam|piya|piye|drank|consumed|hissa|hisse|share)\\b`, 'g'),
      m => ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 })[m[1]]],
    [new RegExp(`\\b(?:khaya|khaye|khayi|ate|eaten|had|finished|khatam|piya|piye|drank|consumed|hissa|hisse|share)\\b[^;]{0,16}?([½¼¾⅓⅔])`, 'g'),
      m => ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 })[m[1]]],
    [new RegExp(`\\b(three quarters|two thirds|one quarter|one third|one-half|one half|aadha|aadhi|half|quarter|chauthai|tihai|dedh|dhai|paune|paun|sawa)\\s+(?:(?:mera|meri|mere|my)\\s+)?(?:khaya|khaye|khayi|ate|eaten|had|finished|khatam|piya|piye|drank|consumed|hissa|hisse|share)\\b`, 'g'),
      m => PACK_COUNT_WORDS[m[1]]],
    [new RegExp(`\\b(?:khaya|khaye|khayi|ate|eaten|had|finished|khatam|piya|piye|drank|consumed|hissa|hisse|share)\\s+(?:a\\s+)?(three quarters|two thirds|one quarter|one third|one-half|one half|aadha|aadhi|half|quarter|chauthai|tihai|dedh|dhai|paune|paun|sawa)\\b`, 'g'),
      m => PACK_COUNT_WORDS[m[1]]],
    [new RegExp(`\\b(?:mera|meri|mere|apna|apni|my)\\s+(?:hissa|hisse|share)\\b[^;]{0,16}?\\b(three quarters|two thirds|one quarter|one third|one-half|one half|aadha|aadhi|half|quarter|chauthai|tihai|dedh|dhai|paune|paun|sawa)\\b`, 'g'),
      m => PACK_COUNT_WORDS[m[1]]],
    // An amount standing alone as its own clause is the
    // amount eaten after the eaten word before it.
    [new RegExp(`^\\s*(three quarters|two thirds|one quarter|one third|one-half|one half|aadha|aadhi|half|quarter|chauthai|tihai|dedh|dhai|paune|paun|sawa)\\s*$`, 'g'),
      m => PACK_COUNT_WORDS[m[1]]],
    [new RegExp(`^\\s*(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)\\s*$`, 'g'),
      m => percentValue(m[1]) / 100],
    [new RegExp(`^\\s*(\\d+)\\s*\\/\\s*(\\d+)\\s*$`, 'g'),
      m => Number(m[1]) / Number(m[2])],
    [new RegExp(`^\\s*([½¼¾⅓⅔])\\s*$`, 'g'),
      m => ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 })[m[1]]],
    // A pack with no count word is one pack.
    [new RegExp(`\\b(?:a|an)\\s+${PACK_CONTAINER}\\b`, 'g'), () => 1],
  ];
  const occurrences = [];
  for (const [pattern, countOf] of patterns) {
    for (const match of text.matchAll(pattern)) {
      const count = countOf(match);
      occurrences.push({
        index: match.index, end: match.index + match[0].length,
        count: Number.isFinite(count) && count > 0 && count <= 20 ? count : null,
      });
    }
  }
  occurrences.sort((a, b) => a.index - b.index || b.end - a.end);
  const kept = [];
  for (const occurrence of occurrences) {
    if (kept.some(other => occurrence.index < other.end && other.index < occurrence.end)) continue;
    kept.push(occurrence);
  }
  return kept;
}

function packCountFromText(text) {
  const counts = packCountsFromText(text);
  return counts.length === 1 ? counts[0].count : null;
}

const EATEN_MARKER = /\b(?:khaya|khaye|khayi|khana|ate|eaten|eat|had|finished|khatam|piya|piye|drank|drink)\b/;
const NOT_EATEN_MARKER = /\b(?:liya|liye|bought|buy|bacha|bache|bachi|remaining|left|diya|diye|gave|rakha|stored|ordered|order kiya)\b/;

function amountClauses(text) {
  // Do pack liye ek pack khaya is two clauses with no comma:
  // a new count after an eaten or bought marker starts its
  // own clause, so the eaten count still wins.
  const parts = text.split(/\s*[,;]\s*|\s+\baur\b\s+|\s+\band\b\s+(?!(?:a\s+)?half\b)|(?<=\b(?:khaya|khaye|khayi|ate|eaten|had|finished|khatam|piya|piye|drank|liya|liye|bought|bacha|bache|bachi|remaining|left|diya|diye|gave)\b)\s+(?=(?:\d|ek|one|do|two|teen|three|char|chaar|four|aadha|aadhi|half|quarter|chauthai|tihai|paune|paun|sawa|dedh|dhai|pachas|pachaas)\b|[½¼¾⅓⅔])/)
    .map(clause => clause.trim()).filter(Boolean);
  // An amount segment with no marker of its own belongs to
  // the eaten word before it. Ate half Kurkure is one
  // amount and never a whole pack by default.
  const mergedParts = [];
  for (const part of parts) {
    const previous = mergedParts[mergedParts.length - 1];
    if (previous
      && /\b(?:khaya|khaye|khayi|ate|eaten|had|finished|khatam|piya|piye|drank|liya|liye|bought|bacha|bache|bachi|remaining|left|diya|diye|gave)$/.test(previous)
      && !EATEN_MARKER.test(part) && !NOT_EATEN_MARKER.test(part)) {
      mergedParts[mergedParts.length - 1] = `${previous} ${part}`;
    } else {
      mergedParts.push(part);
    }
  }
  return mergedParts
    .map(clause => ({
      text: clause,
      kind: EATEN_MARKER.test(clause) && !NOT_EATEN_MARKER.test(clause) ? 'eaten'
        : NOT_EATEN_MARKER.test(clause) && !EATEN_MARKER.test(clause) ? 'not_eaten'
          : 'neutral',
    }));
}

function clauseEatenGrams(clause) {
  const grams = [];
  const gramPattern = /(\d+(?:\.\d+)?)\s*(kg|kilograms?|kilo|grams?|gms?|g|ml|litres?|liters?|l|ounces?|oz|lbs?|pounds?)\b/g;
  for (const match of clause.matchAll(gramPattern)) {
    const unit = match[2];
    const value = Number(match[1]) * (unit.startsWith('k') || unit.startsWith('l') && unit !== 'lb' && unit !== 'lbs' ? 1000
      : unit === 'oz' || unit.startsWith('ounce') ? 28.349523125
        : unit.startsWith('lb') || unit.startsWith('pound') ? 453.59237 : 1);
    if (!Number.isFinite(value) || value <= 0 || value > 5000) continue;
    const before = clause.slice(Math.max(0, match.index - 28), match.index);
    const after = clause.slice(match.index + match[0].length, match.index + match[0].length + 28);
    // Nutrient grams name nutrition, never the amount
    // eaten: aadha pack khaya protein 2 gram tha, 20 gram
    // protein wala aadha pack and protein 20 gram wala pack
    // are half a pack, not 2 or 20 grams eaten.
    if (/\b(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt|calories|energy)\s*[:\-]?\s*$/.test(before)) continue;
    if (/^\s*(?:of\s+)?(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt)\b/.test(after)) continue;
    // Pack identity grams: 56 gram pack, 56 gram wala pack,
    // 56 gram ke pack ka aadha, pack 56 gram ka tha, net
    // weight 56 gram.
    if (/^\s*(?:wala|wali|ka|ki|ke|of)?\s*(?:packs?|packets?|bars?|pouch(?:es)?|bottles?|cans?|sachets?|box(?:es)?|tubs?|jars?|cartons?)\b/.test(after)) continue;
    if (/\b(?:pack|packet|net weight|pack weight|weight)\s*(?:of\s*)?$/.test(before)) continue;
    // Serving size grams name the serving, never the amount
    // eaten beside a serving count: serving size 28 gram,
    // 2 servings khaye is two servings, not 28 grams eaten.
    if (/\b(?:serving|serve|portion|scoop|cup)\s+(?:size|weight)\s*[:\-=]?\s*$/.test(before)) continue;
    if (/\b(?:1|one|each)\s+(?:scoop|cup)\s*(?:is\s+|of\s+|=\s*|\(\s*)?$/.test(before)) continue;
    grams.push(Math.round(value * 10) / 10);
  }
  return [...new Set(grams)];
}

function amountIsApproximate(clause) {
  // An approx or range amount is not exact: lagbhag aadha
  // pack, 30-40 gram khaya, ek ya do pack khaye. An approx
  // price far from the amount does not block the amount.
  if (/\d\s*(?:-|–|—|to)\s*\d+\s*(?:kg|grams?|gms?|g|ml|packs?|packets?|bars?|bottles?|cans?|sachets?|box(?:es)?|tubs?|jars?|cartons?)\b/.test(clause)) return true;
  if (/\b(?:ek|one|do|two|teen|three|char|four|\d+)\s+(?:ya|or)\s+(?:ek|one|do|two|teen|three|char|four|\d+)\s+(?:packs?|packets?|bars?|pouch(?:es)?|bottles?|cans?|sachets?|box(?:es)?|tubs?|jars?|cartons?)\b/.test(clause)) return true;
  if (/\b(?:ek|one|do|two|teen|three|char|four|\d+)\s+(?:packs?|packets?|bars?|pouch(?:es)?|bottles?|cans?|sachets?|box(?:es)?|tubs?|jars?|cartons?)\s+(?:ya|or)\s+(?:ek|one|do|two|teen|three|char|four|\d+)\b/.test(clause)) return true;
  const approx = /\b(?:lagbhag|approx\.?|approximately|about|around|karib|takreeban)\b|~/.exec(clause);
  if (!approx) return false;
  const amountAt = clause.search(/\b(?:aadha|aadhi|half|quarter|packs?|packets?|bars?|bottles?|cans?|sachets?|box(?:es)?|tubs?|jars?|cartons?|servings?|serves?|portions?|scoops?|cups?)\b|\d+\s*(?:kg|grams?|gms?|g|ml)\b/);
  return amountAt >= 0 && Math.abs(amountAt - approx.index) <= 28;
}


// A Hindi fraction word with no exact amount covering it
// stays unknown. It never falls back to one whole pack.
function hindiFractionUncovered(clause) {
  const spans = [...(clause.occurrences || []), ...(clause.servingOccurrences || [])];
  for (const match of clause.text.matchAll(/\b(?:paune|paun|sawa|chauthai|tihai)\b/g)) {
    if (!spans.some(span => match.index >= span.index && match.index < span.end)) return true;
  }
  return false;
}

// Sharing a pack does not name the share eaten. An own
// share amount is exact. A share above the whole pack is
// out of bound and stays unknown. A separate eaten amount
// after sharing still names the amount eaten.
function shareAmountAmbiguous(clauses) {
  const ownShare = /\b(?:mera|meri|mere|apna|apni|my)\s+(?:hissa|hisse|share)\b|\b(?:hissa|share)\s+(?:mera|meri|my)\b/;
  const shareVerb = /\b(?:share|shared|sharing|baanta|baant|bantwara|split|divided|divide)\b/;
  const shareWord = /\b(?:share|shared|sharing|hissa|hisse|baanta|baant|bantwara)\b/;
  const hasAmount = clause => Boolean(
    clause.occurrences?.some(item => item.count !== null)
    || clause.servingOccurrences?.some(item => item.count !== null)
    || clause.grams?.length,
  );
  const live = clauses.filter(clause => clause.kind !== 'not_eaten');
  const ownShareAmount = live.some(clause => ownShare.test(clause.text) && hasAmount(clause));
  for (const clause of live) {
    if (!shareWord.test(clause.text)) continue;
    // A percent or fraction share above one whole is out
    // of bound. It is never scaled as packs eaten.
    for (const match of clause.text.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent|per cent)(?![a-z])/g)) {
      const value = Number(match[1]);
      if (!(value > 0 && value <= 100)) return true;
    }
    for (const match of clause.text.matchAll(/\b(\d+)\s*\/\s*(\d+)\b/g)) {
      if (Number(match[2]) > 0 && Number(match[1]) / Number(match[2]) > 1
        && /\b(?:share|hissa|hisse)\b/.test(clause.text)) return true;
    }
    if (/\b(?:packs?|packets?|bars?|bottles?|cans?|sachets?|box(?:es)?|tubs?|jars?|cartons?)\s+(?:ka|ki|of)\b/.test(clause.text)
      && clause.occurrences?.some(item => item.count !== null && item.count > 1)) return true;
    if (ownShare.test(clause.text)) {
      if (!hasAmount(clause) && !live.some(other => other !== clause && other.kind === 'eaten' && hasAmount(other))) return true;
      continue;
    }
    if (ownShareAmount) continue;
    if (shareVerb.test(clause.text)) {
      const separateEaten = live.some(other => other !== clause
        && other.kind === 'eaten' && hasAmount(other));
      if (separateEaten && clause.kind !== 'eaten') continue;
      return true;
    }
    if (!hasAmount(clause)) return true;
  }
  return false;
}

// The same eaten amount stated in separate eaten clauses
// counts with multiplicity. Two halves eaten make one
// whole. Different eaten amounts stay ambiguous as before.
function repeatedSameTotal(values) {
  if (values.length < 2) return null;
  if (!values.every(value => value === values[0])) return null;
  return values.reduce((sum, value) => sum + value, 0);
}

// A serving share amount is one serving amount only. The
// bare share word inside it never also counts as a pack.
function packOccurrencesOutsideServing(text) {
  const serving = servingCountsFromText(text);
  return packCountsFromText(text).filter(item =>
    !serving.some(serve => item.index < serve.end && serve.index < item.end));
}

export function voicePackCountFromTranscript(transcript) {
  const text = normalizeGroupedNumbersInText(String(transcript || '')).toLowerCase();
  const clauses = amountClauses(text).map(clause => ({
    ...clause,
    occurrences: packOccurrencesOutsideServing(clause.text),
    servingOccurrences: servingCountsFromText(clause.text),
    grams: clauseEatenGrams(clause.text),
  }));
  if (clauses.some(clause => clause.kind !== 'not_eaten'
    && (hindiFractionUncovered(clause)
      || clause.occurrences.some(item => item.count === null)))) return null;
  if (shareAmountAmbiguous(clauses)) return null;
  const valuesOf = kind => clauses.filter(clause => clause.kind === kind)
    .flatMap(clause => clause.occurrences.map(item => item.count))
    .filter(count => count !== null);
  const eatenValues = valuesOf('eaten');
  const eaten = [...new Set(eatenValues)];
  if (eaten.length === 1) {
    const total = repeatedSameTotal(eatenValues) ?? eaten[0];
    return total > 0 && total <= 20 ? total : null;
  }
  if (eaten.length > 1) return null;
  const neutral = [...new Set(valuesOf('neutral'))];
  if (neutral.length === 1) return neutral[0];
  if (neutral.length > 1) return null;
  return packCountFromText(text) ?? 1;
}

// How much of the searched pack the user actually ate, from
// the transcript or typed text only. Stated eaten grams scale
// the pack, a fraction pack scales the pack, and a pack count
// scales the pack. Grams naming the pack itself, 56 gram
// pack, are identity, never an eaten amount beside a fraction.
// The eaten count wins over a bought or remaining count: do
// pack liye, ek pack khaya is one pack eaten. Two different
// eaten amounts, a range or an approx amount is ambiguous
// and never exact, so the caller gates it to unknown instead
// of scaling exact nutrition by a guessed amount.
function servingCountsFromText(text) {
  const servingWord = '(?:servings?|serves?|portions?|scoops?|cups?|tablespoons?|tbsp|teaspoons?|tsp)';
  const wholeWord = '(\\d+|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|chhah|six|saat|seven|aath|eight|nau|nine|das|ten)';
  const patterns = [
    [new RegExp(`\\b(?:paune|paun)\\s+${wholeWord}[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => (PACK_COUNT_WORDS[m[1]] ?? Number(m[1])) - 0.25],
    [new RegExp(`\\bsawa\\s+${wholeWord}[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => (PACK_COUNT_WORDS[m[1]] ?? Number(m[1])) + 0.25],
    [new RegExp(`\\b${wholeWord}\\s+chauthai[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => (PACK_COUNT_WORDS[m[1]] ?? Number(m[1])) / 4],
    [new RegExp(`\\b${wholeWord}\\s+tihai[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => (PACK_COUNT_WORDS[m[1]] ?? Number(m[1])) / 3],
    [new RegExp(`\\b(\\d+)\\s+(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => Number(m[1]) + Number(m[2]) / Number(m[3])],
    [new RegExp(`\\b(\\d+)\\s*([½¼¾⅓⅔])[\\s-]*(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => Number(m[1]) + { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 }[m[2]]],
    [new RegExp(`\\b(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => Number(m[1]) / Number(m[2])],
    [new RegExp(`([½¼¾⅓⅔])[\\s-]*(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 })[m[1]]],
    [new RegExp(`\\b(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => ({ pachchis: 25, pachas: 50, pachaas: 50, pachattar: 75, sau: 100 })[m[1]] !== undefined
        ? ({ pachchis: 25, pachas: 50, pachaas: 50, pachattar: 75, sau: 100 })[m[1]] / 100
        : Number(m[1]) / 100],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+(three quarters|two thirds|one quarter|one third|one-half|one half|aadha|aadhi|half|quarter|chauthai|tihai|paune|paun)\\b`, 'g'),
      m => PACK_COUNT_WORDS[m[1]]],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+(\\d+)\\s*\\/\\s*(\\d+)\\b`, 'g'),
      m => Number(m[1]) / Number(m[2])],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+([½¼¾⅓⅔])`, 'g'),
      m => ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 })[m[1]]],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)(?![a-z])`, 'g'),
      m => ({ pachchis: 25, pachas: 50, pachaas: 50, pachattar: 75, sau: 100 })[m[1]] !== undefined
        ? ({ pachchis: 25, pachas: 50, pachaas: 50, pachattar: 75, sau: 100 })[m[1]] / 100
        : Number(m[1]) / 100],
    [new RegExp(`\\b(?:a\\s+)?(three quarters|one quarter|one third|two thirds|one-half|one half|\\d+(?:\\.\\d+)?|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|chhah|six|saat|seven|aath|eight|nau|nine|das|ten|aadha|aadhi|half|quarter|chauthai|tihai|paune|paun|sawa|dedh|dhai)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      m => PACK_COUNT_WORDS[m[1]] ?? Number(m[1])],
    // A serving with no count word is one serving.
    [new RegExp(`\\b(?:a|an|one|ek)\\s+${servingWord}\\b`, 'g'), () => 1],
  ];
  const occurrences = [];
  for (const [pattern, countOf] of patterns) {
    for (const match of text.matchAll(pattern)) {
      const count = countOf(match);
      occurrences.push({
        index: match.index, end: match.index + match[0].length,
        count: Number.isFinite(count) && count > 0 && count <= 20 ? count : null,
      });
    }
  }
  occurrences.sort((a, b) => a.index - b.index || b.end - a.end);
  const kept = [];
  for (const occurrence of occurrences) {
    if (kept.some(other => occurrence.index < other.end && other.index < occurrence.end)) continue;
    kept.push(occurrence);
  }
  return kept;
}

export function voicePackAmountFromTranscript(transcript, packWeightGrams, servingGrams = null) {
  const text = normalizeGroupedNumbersInText(String(transcript || '').slice(0, 2000)).toLowerCase();
  const packWeight = Number(packWeightGrams);
  const clauses = amountClauses(text).map(clause => {
    const occurrences = packOccurrencesOutsideServing(clause.text);
    return {
      ...clause,
      occurrences,
      servingOccurrences: servingCountsFromText(clause.text),
      count: occurrences.length === 1 ? occurrences[0].count : null,
      grams: clauseEatenGrams(clause.text),
      approximate: amountIsApproximate(clause.text),
    };
  });
  const ambiguous = { ambiguous: true, scale: 1, grams: null, count: null, description: 'unknown amount' };
  if (clauses.some(clause => clause.kind !== 'not_eaten' && hindiFractionUncovered(clause))) return ambiguous;
  if (shareAmountAmbiguous(clauses)) return ambiguous;
  const distinct = values => [...new Set(values)];
  const countsOf = kind => distinct(clauses.filter(clause => clause.kind === kind)
    .flatMap(clause => clause.occurrences.map(item => item.count))
    .filter(count => count !== null));
  const eatenCounts = countsOf('eaten');
  // A shared total in its own clause is not a second eaten
  // amount beside the stated eaten share after it.
  const sharedTotalClause = clause => clause.kind === 'neutral'
    && /\b(?:share|shared|sharing|baanta|baant|bantwara|split|divided|divide)\b/.test(clause.text)
    && clauses.some(other => other.kind === 'eaten'
      && (other.occurrences.length || other.servingOccurrences.length || other.grams.length));
  const neutralCounts = [...new Set(clauses
    .filter(clause => clause.kind === 'neutral' && !sharedTotalClause(clause))
    .flatMap(clause => clause.occurrences.map(item => item.count))
    .filter(count => count !== null))];
  const notEatenCounts = countsOf('not_eaten');
  // A count form with no valid count, 0% pack, and two count
  // occurrences in one eaten clause, ek pack do pack khaya,
  // are ambiguous amounts, never a default whole pack.
  if (clauses.some(clause => clause.kind !== 'not_eaten'
    && clause.occurrences.some(item => item.count === null))) return ambiguous;
  if (clauses.some(clause => clause.kind === 'eaten' && clause.occurrences.length > 1)) return ambiguous;
  const eatenGrams = distinct(clauses.filter(clause => clause.kind === 'eaten')
    .flatMap(clause => clause.grams));
  const neutralGrams = distinct(clauses
    .filter(clause => clause.kind === 'neutral' && !sharedTotalClause(clause))
    .flatMap(clause => clause.grams));
  const notEatenGrams = distinct(clauses.filter(clause => clause.kind === 'not_eaten')
    .flatMap(clause => clause.grams));
  const hasEatenClause = clauses.some(clause => clause.kind === 'eaten');
  if (eatenCounts.length > 1 || eatenGrams.length > 1) return ambiguous;
  const eatenCountValues = clauses.filter(clause => clause.kind === 'eaten')
    .flatMap(clause => clause.occurrences.map(item => item.count))
    .filter(count => count !== null);
  const eatenCountTotal = repeatedSameTotal(eatenCountValues);
  if (eatenCountTotal !== null && eatenCountTotal > 20) return ambiguous;
  const eatenGramValues = clauses.filter(clause => clause.kind === 'eaten')
    .flatMap(clause => clause.grams);
  const eatenGramTotal = repeatedSameTotal(eatenGramValues);
  if (eatenGramTotal !== null && eatenGramTotal > 5000) return ambiguous;
  // A serving amount typed or spoken, 2 servings khaye or
  // ek serving khaya, scales by the label serving grams.
  // With no known serving grams it is ambiguous, never a
  // default whole pack. Serving grams stated in the text
  // itself, serving size 28 gram, name that serving. A pack
  // count or gram amount beside it must agree in grams.
  const servingCountsOf = kind => distinct(clauses.filter(clause => clause.kind === kind)
    .flatMap(clause => clause.servingOccurrences.map(item => item.count))
    .filter(count => count !== null));
  const eatenServings = servingCountsOf('eaten');
  const neutralServings = distinct(clauses
    .filter(clause => clause.kind === 'neutral' && !sharedTotalClause(clause))
    .flatMap(clause => clause.servingOccurrences.map(item => item.count))
    .filter(count => count !== null));
  const notEatenServings = servingCountsOf('not_eaten');
  if (clauses.some(clause => clause.kind !== 'not_eaten'
    && clause.servingOccurrences.some(item => item.count === null))) return ambiguous;
  const chosenServings = eatenServings.length ? eatenServings
    : neutralServings.length ? neutralServings
      : notEatenServings.length && hasEatenClause ? notEatenServings : [];
  if (chosenServings.length > 1) return ambiguous;
  if (eatenServings.length && neutralServings.some(count => !eatenServings.includes(count))) {
    return ambiguous;
  }
  const eatenServingValues = clauses.filter(clause => clause.kind === 'eaten')
    .flatMap(clause => clause.servingOccurrences.map(item => item.count))
    .filter(count => count !== null);
  const eatenServingTotal = repeatedSameTotal(eatenServingValues);
  if (eatenServingTotal !== null && eatenServingTotal > 20) return ambiguous;
  if (chosenServings.length === 1) {
    const servingCount = eatenServingTotal ?? chosenServings[0];
    const statedServingGrams = distinct([...text.matchAll(
      /\b(?:serving|serve|portion|scoop|cup)\s+(?:size|weight)\s*[:\-=]?\s*(\d+(?:\.\d+)?)\s*(kg|grams?|gms?|g|ml|ounces?|oz)\b|\b(?:1|one|each)\s+(?:scoop|cup)\s*(?:is\s+|of\s+|=\s*|\(\s*)(\d+(?:\.\d+)?)\s*(kg|grams?|gms?|g|ml|ounces?|oz)\b/g,
    )].map(match => Math.round(Number(match[1] || match[3])
      * ((match[2] || match[4]) === 'kg' ? 1000 : (match[2] || match[4]) === 'oz' || (match[2] || match[4]).startsWith('ounce') ? 28.349523125 : 1) * 10) / 10));
    if (statedServingGrams.length > 1) return ambiguous;
    const knownServingGrams = Number(servingGrams) > 0
      ? Number(servingGrams) : statedServingGrams[0] || null;
    const statedGrams = eatenGramTotal !== null ? [eatenGramTotal, ...neutralGrams] : [...eatenGrams, ...neutralGrams];
    if (!knownServingGrams) {
      // A stated total gram amount still names the amount
      // eaten beside the serving count.
      if (statedGrams.length !== 1 || eatenCounts.length || neutralCounts.length) {
        return ambiguous;
      }
    } else {
      const totalGrams = Math.round(servingCount * knownServingGrams * 10) / 10;
      const packCounts = eatenCountTotal !== null ? [eatenCountTotal] : [...eatenCounts, ...neutralCounts];
      if (packCounts.length && Number.isFinite(packWeight) && packWeight > 0
        && Math.abs(packCounts[0] * packWeight - totalGrams)
          > Math.max(0.6, totalGrams * 0.02)) return ambiguous;
      if (statedGrams.some(grams => Math.abs(grams - totalGrams)
        > Math.max(0.6, totalGrams * 0.02))) return ambiguous;
      const chosenClauses = clauses.filter(clause =>
        clause.servingOccurrences.some(item => item.count === servingCount
          || (eatenServingTotal !== null && clause.kind === 'eaten' && item.count === eatenServings[0]))
        && clause.kind !== 'not_eaten');
      if (chosenClauses.some(clause => clause.approximate)) return ambiguous;
      if (!(Number.isFinite(packWeight) && packWeight > 0)) return ambiguous;
      const scale = totalGrams / packWeight;
      if (!(scale > 0 && scale <= 20)) return ambiguous;
      return {
        scale, grams: totalGrams, count: null, servingCount,
        description: `${Math.round(servingCount * 100) / 100} ${servingCount === 1 ? 'serving' : 'servings'}`,
      };
    }
  }
  // A neutral count or gram amount beside a different eaten
  // amount is part of the amount or a second amount: ek
  // pack, aadha pack khaya never scales by the half alone.
  // Bought and remaining amounts stay not_eaten and lose.
  if (eatenCounts.length && neutralCounts.some(count => !eatenCounts.includes(count) && count !== eatenCountTotal)) return ambiguous;
  if (eatenGrams.length && neutralGrams.some(grams => !eatenGrams.includes(grams) && grams !== eatenGramTotal)) return ambiguous;
  if (!eatenCounts.length && !eatenGrams.length
    && (neutralCounts.length > 1 || neutralGrams.length > 1)) return ambiguous;
  if (!eatenGrams.length && neutralGrams.length > 1) return ambiguous;
  let count = eatenCountTotal ?? eatenCounts[0] ?? null;
  let grams = eatenGramTotal ?? eatenGrams[0] ?? null;
  if (count === null && grams === null) {
    count = neutralCounts[0] ?? null;
    grams = neutralGrams[0] ?? null;
  } else if (grams === null && count !== null && neutralGrams.length === 1
    && !eatenCounts.length) {
    grams = neutralGrams[0];
  } else if (count === null && grams !== null && neutralCounts.length === 1
    && !eatenGrams.length) {
    count = neutralCounts[0];
  }
  if (count === null && grams === null) {
    // Bought or remaining packs with no eaten amount named
    // how much was eaten only when an eaten clause follows:
    // ek pack liya aur khaya is that one pack. Do pack liye
    // alone never scales exact nutrition by two.
    const stated = [...notEatenCounts, ...notEatenGrams];
    if (stated.length && !hasEatenClause) return ambiguous;
    if (notEatenCounts.length === 1 && hasEatenClause) count = notEatenCounts[0];
    else if (notEatenGrams.length === 1 && hasEatenClause) grams = notEatenGrams[0];
  }
  const clauseHasCount = clause => count !== null
    && clause.occurrences.some(item => item.count === count
      || (eatenCountTotal !== null && clause.kind === 'eaten' && item.count === eatenCounts[0]));
  const chosenClauses = clauses.filter(clause =>
    (clauseHasCount(clause) && clause.kind !== 'not_eaten')
    || (grams !== null && clause.kind !== 'not_eaten'
      && (clause.grams.includes(grams)
        || (eatenGramTotal !== null && clause.kind === 'eaten' && clause.grams.includes(eatenGrams[0]))))
    || (clauseHasCount(clause) && hasEatenClause));
  if ((count !== null || grams !== null) && chosenClauses.some(clause => clause.approximate)) {
    return ambiguous;
  }
  if (grams !== null && Number.isFinite(packWeight) && packWeight > 0) {
    const scale = grams / packWeight;
    const countGrams = count === null ? null : count * packWeight;
    const agreesWithCount = countGrams !== null
      && Math.abs(grams - countGrams) <= Math.max(0.6, countGrams * 0.02);
    if (!agreesWithCount && scale > 0 && scale <= 20) {
      return { scale, grams, count: null, description: `${grams} g` };
    }
    if (scale > 20) return ambiguous;
  }
  if (count !== null) {
    const countGrams = Number.isFinite(packWeight) && packWeight > 0
      ? Math.round(count * packWeight * 10) / 10 : null;
    const description = count === 0.5 ? 'half pack'
      : count === 0.25 ? 'quarter pack'
        : count === 0.75 ? 'three quarters pack'
          : `${Math.round(count * 100) / 100} ${count === 1 ? 'pack' : 'packs'}`;
    return { scale: count, grams: countGrams, count, description };
  }
  if (grams !== null) return ambiguous;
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
  const raw = normalizeGroupedNumbersInText(String(text || '')).toLowerCase();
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
