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

export function quantityBase(food: Food): QuantityBase {
  // Macros belong to the serving. Pack quantity (food.quantity) is the whole
  // pack size and must never become the gram base for per-serve macros.
  const servingText = food.serving || '';
  let grams = valid(food.servingGrams) ?? gramValue(servingText);
  if (!grams && food.ingredients?.length) {
    const ingredientGrams = food.ingredients
      .map(item => gramValue(item.quantity || ''))
      .filter((value): value is number => value !== null);
    const total = ingredientGrams.reduce((sum, value) => sum + value, 0);
    if (ingredientGrams.length >= 2 && total >= 20) grams = valid(Math.round(total * 10) / 10);
  }

  // Piece count must describe this serving, not the pack, the product name,
  // or one ingredient inside a larger meal.
  const pieceWords = '(?:pieces?|pcs?|momos?|rotis?|chapatis?|bananas?|eggs?|idlis?|dosas?|samosas?|pakoras?|biscuits?|cookies?|slices?)';
  let pieceMatch = servingText.toLowerCase().match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${pieceWords}\\b`));
  if (!pieceMatch && food.ingredients?.length === 1) {
    const item = food.ingredients[0]!;
    pieceMatch = `${item.quantity} ${item.name}`.toLowerCase()
      .match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${pieceWords}\\b`));
  }
  const pieces = pieceMatch ? valid(Number(pieceMatch[1]), 200) : null;
  const plateMatch = servingText.toLowerCase().match(/(\d+(?:\.\d+)?)\s*(?:plates?|katoris?|bowls?)\b/);
  const plates = plateMatch ? valid(Number(plateMatch[1]), 20) ?? 1 : 1;
  return {
    grams,
    pieces,
    plates,
    plateLabel: /katori/i.test(servingText) ? 'Katori' : 'Plate',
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
