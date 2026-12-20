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

function gramValue(text: string): number | null {
  const match = text.toLowerCase().match(/(\d+(?:\.\d+)?)\s*(kg|kilograms?|g|gm|gms|grams?|ml|litres?|liters?|l)\b/);
  if (!match) return null;
  const value = Number(match[1]);
  const unit = match[2]!;
  return valid(unit === 'kg' || unit.startsWith('kilogram') || unit === 'l' || unit.startsWith('lit') ? value * 1000 : value);
}

const PIECE_WORDS = '(?:pieces?|pcs?|momos?|rotis?|chapatis?|bananas?|eggs?|idlis?|dosas?|samosas?|pakoras?|biscuits?|cookies?|slices?)';

function pieceValue(text: string): number | null {
  const match = text.toLowerCase().match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${PIECE_WORDS}\\b`));
  return match ? valid(Number(match[1]), 200) : null;
}

function plateValue(text: string): number | null {
  const match = text.toLowerCase().match(/(\d+(?:\.\d+)?)\s*(?:plates?|katoris?|bowls?)\b/);
  return match ? valid(Number(match[1]), 20) : null;
}

export function quantityBase(food: Food): QuantityBase {
  const servingText = food.serving || '';
  const trailing = servingText.match(/\(([^()]*)\)\s*$/);
  const inner = trailing?.[1] ?? '';
  const head = trailing ? servingText.slice(0, trailing.index).trim() : servingText;
  const scaled = head.match(/^(\d+(?:\.\d+)?)\s*[\u00d7x]\s*(.+)$/i);
  const scale = scaled ? valid(Number(scaled[1]), 100) : null;
  const outer = scaled && scale ? scaled[2]! : head;
  const scaledOuter = (value: number | null, max: number): number | null =>
    value !== null && scale !== null ? valid(Math.round(value * scale * 100) / 100, max) : value;

  let grams = valid(food.servingGrams) ?? gramValue(inner);
  if (!grams) grams = scaledOuter(gramValue(outer), 5000);
  if (!grams && food.ingredients?.length) {
    const ingredientGrams = food.ingredients.map(item => gramValue(item.quantity || ''));
    if (ingredientGrams.length >= 2 && ingredientGrams.every(value => value !== null)) {
      const total = (ingredientGrams as number[]).reduce((sum, value) => sum + value, 0);
      if (total >= 20) grams = valid(Math.round(total * 10) / 10);
    }
  }

  let pieces = pieceValue(inner);
  if (!pieces) pieces = scaledOuter(pieceValue(outer), 200);
  if (!pieces && !scaled && food.ingredients?.length === 1) {
    const item = food.ingredients[0]!;
    pieces = pieceValue(`${item.quantity} ${item.name}`);
  }

  let plates = plateValue(inner);
  if (!plates) plates = scaledOuter(plateValue(outer), 20);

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

/** Unit switches preserve the multiplier; step rounding changed macros. */
export function quantityForMultiplier(unit: QuantityUnit, multiplier: number, base: QuantityBase): number {
  if (unit === 'gram' && base.grams) {
    if (multiplier === 1) return base.grams;
    return Math.max(0.1, Math.round(base.grams * multiplier * 10) / 10);
  }
  if (unit === 'piece' && base.pieces) return Math.max(0.01, Math.round(base.pieces * multiplier * 100) / 100);
  return Math.max(0.01, Math.round(base.plates * multiplier * 100) / 100);
}

export function approxQuantityGrams(multiplier: number, base: QuantityBase): number | null {
  return base.grams ? Math.round(base.grams * multiplier * 10) / 10 : null;
}
