import type { Food } from './types';

export type QuantityUnit = 'gram' | 'piece' | 'plate';

export interface QuantityBase {
  grams: number | null;
  pieces: number | null;
  plates: number;
  plateLabel: 'Plate' | 'Katori';
}

function valid(value: number | null | undefined, max = 5000): number | null {
  return value !== undefined && value !== null && Number.isFinite(value) && value > 0 && value <= max ? value : null;
}

const VULGAR_FRACTIONS: Record<string, number> = {
  '¼': 1 / 4, '½': 1 / 2, '¾': 3 / 4, '⅐': 1 / 7, '⅑': 1 / 9, '⅒': 1 / 10,
  '⅓': 1 / 3, '⅔': 2 / 3, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5,
  '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8,
};
const VULGAR = Object.keys(VULGAR_FRACTIONS).join('');
/**
 * One quantity token: decimal, fraction, mixed fraction, or a vulgar
 * fraction alone or after a whole number. Fraction forms come first so
 * "1/2 plate" reads as a half, never as the denominator 2.
 */
const QUANTITY = `(?:\\d+\\s+\\d+(?:\\.\\d+)?\\s*\\/\\s*\\d+(?:\\.\\d+)?|\\d+\\s*[${VULGAR}]|\\d+(?:\\.\\d+)?\\s*\\/\\s*\\d+(?:\\.\\d+)?|[${VULGAR}]|\\d+(?:\\.\\d+)?|\\.\\d+)`;

function quantityValue(token: string): number | null {
  const text = token.trim();
  const vulgar = VULGAR_FRACTIONS[text[text.length - 1]!];
  if (vulgar !== undefined) {
    const whole = text.slice(0, -1).trim();
    const value = (whole ? Number(whole) : 0) + vulgar;
    return Number.isFinite(value) ? value : null;
  }
  const mixed = text.match(/^(\d+)\s+(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (mixed) {
    const denominator = Number(mixed[3]);
    return denominator > 0 ? Number(mixed[1]) + Number(mixed[2]) / denominator : null;
  }
  const fraction = text.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (fraction) {
    const denominator = Number(fraction[2]);
    return denominator > 0 ? Number(fraction[1]) / denominator : null;
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

const WEIGHT_UNIT = '(kg|kilogrammes?|kilograms?|g|gm|gms|grammes?|grams?|ml|millilitres?|milliliters?|cl|centilitres?|centiliters?|litres?|liters?|l|fluid\\s+ounces?|fl\\s*oz|ounces?|oz|lbs?|pounds?)';

function weightGrams(value: number, unit: string): number {
  const key = unit.replace(/\s+/g, ' ');
  return key === 'kg' || key.startsWith('kilogram') || key === 'l' || key.startsWith('lit')
    ? value * 1000
    : key === 'cl' || key.startsWith('centilit') ? value * 10
      : key.startsWith('fluid') || key.startsWith('fl') ? value * 29.5735295625
        : key === 'oz' || key.startsWith('ounce') ? value * 28.349523125
          : key.startsWith('lb') || key.startsWith('pound') ? value * 453.59237 : value;
}

function gramValue(text: string): number | null {
  const match = text.toLowerCase().match(new RegExp(`(${QUANTITY})\\s*${WEIGHT_UNIT}\\b`));
  if (!match) return null;
  const value = quantityValue(match[1]!);
  return value === null ? null : valid(weightGrams(value, match[2]!));
}

const PIECE_WORDS = '(?:pieces?|pcs?|units?|items?|bars?|sachets?|pouches|pouch|cans?|bottles?|packs?|momos?|rotis?|chapatis?|bananas?|eggs?|idlis?|dosas?|samosas?|pakoras?|biscuits?|cookies?|slices?)';

const RANGE = '(?:-|–|—|to|se)';
const CONTAINER_WORDS = '(?:packs?|packets?|boxes|box|cartons?|sets?|trays?|bags?)';
const PORTION_WORDS = '(?:servings?|portions?)';
const VOLUME_COUNT_WORDS = '(?:cups?|bowls?|plates?|katoris?)';
const RANGE_WORDS = `(?:${PIECE_WORDS}|${CONTAINER_WORDS}|${PORTION_WORDS}|${VOLUME_COUNT_WORDS})`;
const COUNT_RANGE = new RegExp(`[\\d${VULGAR}]\\s*(?:(?:${RANGE_WORDS})\\s*)?${RANGE}\\s*${QUANTITY}\\s*(?:(?:${RANGE_WORDS}|[- ]pack)\\b|[x×*])`, 'i');
const REVERSE_MULTIPLIER_RANGE = new RegExp(`${WEIGHT_UNIT}\\b\\s*[x×*]\\s*${QUANTITY}\\s*${RANGE}\\s*${QUANTITY}`);
const WEIGHT_RANGE = new RegExp(`[\\d${VULGAR}]\\s*(?:${WEIGHT_UNIT}\\s*)?${RANGE}\\s*${QUANTITY}\\s*${WEIGHT_UNIT}\\b`);

function groupedPieces(text: string): number | null {
  const lower = text.toLowerCase();
  // Packs and boxes of pieces multiply.
  // Two packs of six pieces name twelve pieces.
  // Three boxes with four pieces each name twelve too.
  const container = '(?:packs?|packets?|boxes|box|cartons?|sets?|trays?|bags?)';
  const grouped = lower.match(new RegExp(`(${QUANTITY})\\s*${container}\\s+of\\s+(${QUANTITY})\\s*${PIECE_WORDS}\\b`))
    ?? lower.match(new RegExp(`(${QUANTITY})\\s*${container}\\b[^0-9]{0,24}(${QUANTITY})\\s*${PIECE_WORDS}\\s+(?:each|per\\s+${container})\\b`))
    ?? lower.match(new RegExp(`(${QUANTITY})\\s*${PIECE_WORDS}\\s+(?:per|in\\s+each|in\\s+a|in\\s+one)\\s+${container}\\b[^0-9]{0,24}(${QUANTITY})\\s*${container}\\b`))
    ?? lower.match(new RegExp(`(${QUANTITY})\\s*${container}\\s+of\\s+(${QUANTITY})(?=\\s*(?:\\(|,|$))`));
  if (grouped) {
    const first = quantityValue(grouped[1]!);
    const second = quantityValue(grouped[2]!);
    if (first !== null && second !== null) {
      return valid(Math.round(first * second * 100) / 100, 200);
    }
  }
  return null;
}

function pieceValue(text: string): number | null {
  if (COUNT_RANGE.test(text)) return null;
  const grouped = groupedPieces(text);
  if (grouped !== null) return grouped;
  const lower = text.toLowerCase();
  const match = lower.match(new RegExp(`(${QUANTITY})\\s*${PIECE_WORDS}\\b`))
    // A pack of 6 and a 6-pack both name six pieces.
    ?? lower.match(new RegExp(`\\b(?:pack|box|set) of\\s*(${QUANTITY})\\b`))
    ?? lower.match(new RegExp(`(${QUANTITY})\\s*[- ]pack\\b`));
  return match ? valid(quantityValue(match[1]!), 200) : null;
}

const COUNT_UNIT = new RegExp(`^(?:${PIECE_WORDS}|each|servings?)$`, 'i');

export function isServingCountUnit(unit: string): boolean {
  return COUNT_UNIT.test(unit.replace(/[^a-z]/gi, ''));
}

const PER_SERVING = /(?:\bper\s+|\/\s*|\beach\s+)(serving|portion|cup|bowl|plate|katori)\b/;
const PER_PIECE_AFTER = new RegExp(`^\\s*(?:each\\b|(?:/\\s*|per\\s+)${PIECE_WORDS}\\b)`);
const PER_PIECE_BEFORE = new RegExp(`\\b(?:each|per\\s+${PIECE_WORDS})\\b[^0-9]{0,16}$`);

/**
 * The weight of one piece when the text says so: 15 g each,
 * 15 g per cookie, 15 g/piece, each cookie 15 g. A plain
 * total weight is not a per piece weight.
 */
export function perPieceGrams(text: string): number | null {
  const lower = ` ${String(text || '').toLowerCase()} `;
  if (ambiguousWeight(lower) || PER_SERVING.test(lower)) return null;
  const pattern = new RegExp(`(${QUANTITY})\\s*${WEIGHT_UNIT}\\b`, 'g');
  for (const match of lower.matchAll(pattern)) {
    const value = quantityValue(match[1]!);
    if (value === null) continue;
    const after = lower.slice(match.index + match[0].length, match.index + match[0].length + 24);
    const before = lower.slice(Math.max(0, match.index - 28), match.index);
    if (PER_PIECE_AFTER.test(after) || PER_PIECE_BEFORE.test(before)) return valid(weightGrams(value, match[2]!));
  }
  return null;
}

export interface MultipackGrams {
  count: number;
  perGrams: number;
  totalGrams: number;
}

/**
 * An explicit multipack names its own total: 6 x 50 g,
 * 50 g x 6, 6 packs of 50 g, pack of 6 at 50 g each.
 * A count alone or a per unit weight alone stays unknown.
 */
export function multipackGrams(text: string): MultipackGrams | null {
  const lower = String(text || '').toLowerCase();
  if (ambiguousWeight(lower) || COUNT_RANGE.test(lower) || PER_SERVING.test(lower)) return null;
  // Boxes and packs around a multipack multiply too.
  // Two boxes of six bars at fifteen grams name twelve bars.
  const container = '(?:packs?|packets?|boxes|box|cartons?|sets?|trays?|bags?)';
  const groupedForms = [
    new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${container}\\s+of\\s+(\\d+(?:\\.\\d+)?)\\s*[x\\u00d7*]\\s*(\\d+(?:\\.\\d+)?)\\s*${WEIGHT_UNIT}\\b`),
    new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${container}\\s+of\\s+(\\d+(?:\\.\\d+)?)\\s*${PIECE_WORDS}\\s+of\\s+(\\d+(?:\\.\\d+)?)\\s*${WEIGHT_UNIT}\\b`),
  ];
  for (const pattern of groupedForms) {
    const match = lower.match(pattern);
    if (!match) continue;
    const count = Number(match[1]) * Number(match[2]);
    const per = weightGrams(Number(match[3]), match[4]!);
    if (!Number.isInteger(count) || count < 2 || count > 200 || !(per > 0)) continue;
    const totalGrams = Math.round(count * per * 10) / 10;
    if (totalGrams > 50000) continue;
    return { count, perGrams: Math.round(per * 10) / 10, totalGrams };
  }
  const forms: [RegExp, boolean][] = [
    [new RegExp(`(\\d+(?:\\.\\d+)?)\\s*[x\\u00d7*]\\s*(\\d+(?:\\.\\d+)?)\\s*${WEIGHT_UNIT}\\b`), true],
    [new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${WEIGHT_UNIT}\\b\\s*[x\\u00d7*]\\s*(\\d+(?:\\.\\d+)?)\\b`), false],
    [new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${PIECE_WORDS}\\s+of\\s+(\\d+(?:\\.\\d+)?)\\s*${WEIGHT_UNIT}\\b`), true],
    [new RegExp(`\\b(?:pack|box|set) of\\s*(\\d+(?:\\.\\d+)?)\\b[^0-9]{0,24}(\\d+(?:\\.\\d+)?)\\s*${WEIGHT_UNIT}\\b\\s*(?:each|per\\b)`), true],
    [new RegExp(`(\\d+(?:\\.\\d+)?)\\s*[- ]pack\\b[^0-9]{0,24}(\\d+(?:\\.\\d+)?)\\s*${WEIGHT_UNIT}\\b\\s*(?:each|per\\b)`), true],
  ];
  for (const [pattern, countFirst] of forms) {
    const match = lower.match(pattern);
    if (!match) continue;
    const count = Number(countFirst ? match[1] : match[3]);
    const per = weightGrams(Number(countFirst ? match[2] : match[1]), countFirst ? match[3]! : match[2]!);
    if (!Number.isInteger(count) || count < 2 || count > 200 || !(per > 0)) continue;
    const totalGrams = Math.round(count * per * 10) / 10;
    if (totalGrams > 50000) continue;
    return { count, perGrams: Math.round(per * 10) / 10, totalGrams };
  }
  return null;
}

function ambiguousWeight(lower: string): boolean {
  if (/(?:~|\u2248|\u00b1|\bapprox\.?\b|\bapproximately\b|\babout\b|\baround\b|\broughly\b|\bdrained\b|\bat least\b|\bat most\b|\bmore than\b|\bless than\b|\bup to\b|\bkam se kam\b|\bzyada se zyada\b|\bse zyada\b|\bse kam\b|\blagbhag\b|\baas\s*paas\b)/.test(lower)) return true;
  if (WEIGHT_RANGE.test(lower) || REVERSE_MULTIPLIER_RANGE.test(lower)) return true;
  if (new RegExp(`\\d+(?:\\.\\d+)?\\s*${WEIGHT_UNIT}\\s+(?:tak|or more|or less)\\b`).test(lower)) return true;
  return false;
}

/**
 * Total serving grams named in serving text. A per piece
 * weight counts only with its piece count: 2 cookies at
 * 15 g each is a 30 g serving, and 15 g each with no count
 * is unknown, never a guessed 15 g serving. Ranges and
 * approximate weights stay unknown too.
 */
export function servingTextGrams(text: string): number | null {
  const lower = String(text || '').toLowerCase();
  if (!lower.trim()) return null;
  if (ambiguousWeight(lower)) return null;
  // "2 cookies, 30 g per serving" describes one serving. Only an
  // explicit serving count can multiply this weight.
  const perServing = lower.match(PER_SERVING);
  if (perServing) {
    const unit = /^(serving|portion)$/.test(perServing[1]!) ? PORTION_WORDS : perServing[1]! + 's?';
    const count = lower.match(new RegExp(`((?:${QUANTITY}\\s*[x×*]\\s*)*)(${QUANTITY})\\s*${unit}\\b`));
    const grams = gramValue(lower);
    if (COUNT_RANGE.test(lower)) return null;
    if (!count || !grams) return /^(serving|portion)$/.test(perServing[1]!) ? grams : null;
    const factors = count[1]!.split(/[x×*]/).filter(part => part.trim()).map(quantityValue);
    const amount = quantityValue(count[2]!);
    if (amount === null || factors.some(factor => factor === null || factor <= 0)) return null;
    return valid(Math.round((factors as number[]).reduce((total, factor) => total * factor, amount * grams) * 100) / 100);
  }
  // Explicit multiplication supports decimal and fractional counts in
  // either direction; never fall through to the first weight for zero
  // or otherwise invalid counts.
  const forward = lower.match(new RegExp(`^\\s*((?:${QUANTITY}\\s*[x×*]\\s*)+)(${QUANTITY})\\s*${WEIGHT_UNIT}\\b(?:\\s*each)?\\s*$`));
  if (forward) {
    const factors = forward[1]!.split(/[x×*]/).filter(part => part.trim()).map(quantityValue);
    const weight = quantityValue(forward[2]!);
    return weight !== null && factors.every(factor => factor !== null && factor > 0)
      ? valid((factors as number[]).reduce((total, factor) => total * factor, weightGrams(weight, forward[3]!)))
      : null;
  }
  const reverse = lower.match(new RegExp(`^\\s*(${QUANTITY})\\s*${WEIGHT_UNIT}\\b\\s*[x×*]\\s*(${QUANTITY})\\s*$`));
  if (reverse) {
    const weight = quantityValue(reverse[1]!);
    const count = quantityValue(reverse[3]!);
    return weight !== null && count !== null && count > 0 ? valid(weightGrams(weight, reverse[2]!) * count) : null;
  }
  const metric = lower.match(new RegExp(`^\\s*(${QUANTITY})\\s*(?:kg|kilograms?)\\s+(?:and\\s+)?(${QUANTITY})\\s*(?:g|gm|grams?)\\s*$`));
  if (metric) {
    const kilos = quantityValue(metric[1]!);
    const grams = quantityValue(metric[2]!);
    if (kilos !== null && grams !== null) return valid(kilos * 1000 + grams);
  }
  // Pounds and ounces in a single compound measure are additive.
  const compound = lower.match(new RegExp(`(${QUANTITY})\\s*(?:lbs?|pounds?)\\s+(${QUANTITY})\\s*(?:oz|ounces?)\\b`));
  if (compound) {
    const pounds = quantityValue(compound[1]!);
    const ounces = quantityValue(compound[2]!);
    if (pounds !== null && ounces !== null) return valid(pounds * 453.59237 + ounces * 28.349523125);
  }
  // A range of pieces can still have a precise total weight. A range
  // of multipliers, on the other hand, has no single total.
  if (COUNT_RANGE.test(lower) && /[x×*]\s*\d/.test(lower)) return null;
  const perContainer = lower.match(new RegExp(`(${QUANTITY})\\s*${WEIGHT_UNIT}\\s*(?:per\\s+|/\\s*)(box|packet|pack|carton|tray|bag|set)\\b`));
  if (perContainer) {
    if (COUNT_RANGE.test(lower)) return null;
    const unit = perContainer[3] === 'box' ? '(?:box|boxes)' : perContainer[3]! + 's?';
    const count = lower.match(new RegExp(`(${QUANTITY})\\s*${unit}\\b`));
    const grams = gramValue(lower);
    return count && grams ? valid((quantityValue(count[1]!) ?? 0) * grams) : null;
  }
  const multipack = multipackGrams(lower);
  if (multipack) return valid(multipack.totalGrams);
  const perPiece = perPieceGrams(lower);
  if (perPiece !== null) {
    const containers = COUNT_RANGE.test(lower) ? null : lower.match(new RegExp(`(${QUANTITY})\\s*${CONTAINER_WORDS}\\b`));
    const pieces = pieceValue(lower) ?? (containers ? valid(quantityValue(containers[1]!), 200) : null);
    return pieces ? valid(Math.round(perPiece * pieces * 100) / 100) : null;
  }
  return gramValue(lower);
}

function plateValue(text: string): number | null {
  const match = text.toLowerCase().match(new RegExp(`(${QUANTITY})\\s*(?:plates?|katoris?|bowls?)\\b`));
  return match ? valid(quantityValue(match[1]!), 20) : null;
}

export function quantityBase(food: Food): QuantityBase {
  const servingText = food.serving || '';
  const trailing = servingText.match(/\(([^()]*)\)\s*$/);
  const inner = trailing?.[1] ?? '';
  const head = trailing ? servingText.slice(0, trailing.index).trim() : servingText;
  const scaled = head.match(new RegExp(`^(${QUANTITY})\\s*[\\u00d7x]\\s*(.+)$`, 'i'));
  const scale = scaled ? valid(quantityValue(scaled[1]!), 100) : null;
  const outer = scaled && scale ? scaled[2]! : head;
  const scaledOuter = (value: number | null, max: number): number | null =>
    value !== null && scale !== null ? valid(Math.round(value * scale * 100) / 100, max) : value;

  // A known servingGrams wins. Otherwise the serving text
  // decides: 2 cookies at 15 g each is 30 g, never 15 g, and
  // a multipack serving names its total. A scaled serving
  // keeps a plain inner weight as the already scaled result.
  let grams = valid(food.servingGrams);
  if (!grams && scaled && !inner) {
    grams = servingTextGrams(servingText);
  } else if (!grams && scaled && scale !== null) {
    const innerGrams = servingTextGrams(inner);
    if (innerGrams) grams = innerGrams;
    else {
      const base = servingTextGrams(`${outer} ${inner}`);
      grams = base ? valid(Math.round(base * scale * 100) / 100) : null;
    }
  } else if (!grams) {
    grams = servingTextGrams(servingText);
  }
  if (!grams && food.ingredients?.length) {
    const ingredientGrams = food.ingredients.map(item => servingTextGrams(item.quantity || ''));
    if (ingredientGrams.length >= 2 && ingredientGrams.every(value => value !== null)) {
      const total = (ingredientGrams as number[]).reduce((sum, value) => sum + value, 0);
      if (total >= 20) grams = valid(Math.round(total * 10) / 10);
    }
  }

  // An explicit "each" can link a parenthesized count to outer packs.
  const countRange = COUNT_RANGE.test(servingText);
  let pieces = countRange ? null : (inner && !scaled ? groupedPieces(servingText) : null) ?? pieceValue(inner);
  if (!pieces && !countRange) pieces = scaledOuter(pieceValue(outer), 200);
  if (!pieces && !countRange && !scaled && food.ingredients?.length === 1) {
    const item = food.ingredients[0]!;
    pieces = pieceValue(`${item.quantity} ${item.name}`);
  }

  let plates = countRange ? null : plateValue(inner);
  if (!plates && !countRange) plates = scaledOuter(plateValue(outer), 20);

  return {
    grams,
    pieces,
    plates: plates ?? 1,
    plateLabel: /katori/i.test(inner) || /katori/i.test(outer) ? 'Katori' : 'Plate',
  };
}

export function quantityMultiplier(unit: QuantityUnit, qty: number, base: QuantityBase): number {
  if (unit === 'gram' && base.grams) return qty / base.grams;
  if (unit === 'piece' && base.pieces) return qty / base.pieces;
  return qty / base.plates;
}

/**
 * Unit switches preserve the exact multiplier. Rounding the shown
 * quantity to a step changed macros and a switch back did not return
 * the typed amount, so only floating point noise is cleaned here.
 */
export function quantityForMultiplier(unit: QuantityUnit, multiplier: number, base: QuantityBase): number {
  const exact = (value: number) => Math.max(0.000001, Math.round(value * 1000000000000) / 1000000000000);
  if (unit === 'gram' && base.grams) {
    if (multiplier === 1) return base.grams;
    return exact(base.grams * multiplier);
  }
  if (unit === 'piece' && base.pieces) return exact(base.pieces * multiplier);
  return exact(base.plates * multiplier);
}

export function approxQuantityGrams(multiplier: number, base: QuantityBase): number | null {
  return base.grams ? Math.round(base.grams * multiplier * 10) / 10 : null;
}
