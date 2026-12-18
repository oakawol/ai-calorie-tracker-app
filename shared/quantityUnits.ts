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
  const servingText = `${food.serving || ''} ${food.quantity || ''}`;
  let grams = valid(food.servingGrams) ?? gramValue(servingText);
  if (!grams && food.ingredients?.length) {
    const ingredientGrams = food.ingredients
      .map(item => gramValue(item.quantity || ''))
      .filter((value): value is number => value !== null);
    const total = ingredientGrams.reduce((sum, value) => sum + value, 0);
    if (ingredientGrams.length >= 2 && total >= 20) grams = valid(Math.round(total * 10) / 10);
  }

  const countText = [food.serving, food.quantity, food.name, ...(food.ingredients ?? []).map(item => `${item.quantity} ${item.name}`)]
    .filter(Boolean).join(' ').toLowerCase();
  const pieceMatch = countText.match(/(\d+(?:\.\d+)?)\s*(?:pieces?|pcs?|momos?|rotis?|chapatis?|bananas?|eggs?|idlis?|dosas?|samosas?|pakoras?|biscuits?|cookies?|slices?)\b/);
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

export function quantityForMultiplier(unit: QuantityUnit, multiplier: number, base: QuantityBase): number {
  if (unit === 'gram' && base.grams) {
    if (multiplier === 1) return base.grams;
    const step = base.grams < 20 ? 1 : 5;
    return Math.max(step, Math.round(base.grams * multiplier / step) * step);
  }
  if (unit === 'piece' && base.pieces) return Math.max(1, Math.round(base.pieces * multiplier));
  return Math.max(0.25, Math.round(base.plates * multiplier * 4) / 4);
}

export function approxQuantityGrams(multiplier: number, base: QuantityBase): number | null {
  return base.grams ? Math.round(base.grams * multiplier) : null;
}
