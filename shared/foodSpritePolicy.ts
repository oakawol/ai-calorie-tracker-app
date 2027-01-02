import type { Food } from './types';

const MILK_NAME = /\b(?:milk|doodh|dudh)\b|दूध/i;
const NOT_PLAIN_MILK = /\b(?:with milk|with doodh|with dudh|milk\s+(?:tea|coffee|chocolate|cake|bread|biscuit|cookie|ice[ -]?cream|powder|shake)|butter\s*milk|milk\s+(?:and|plus)\b|chai|coffee|tea|curd|yogurt|yoghurt|lassi|paneer|rice|oats|cereal|kheer|halwa|dessert)\b/i;

export function isMilkDrinkName(name: string): boolean {
  return MILK_NAME.test(name) && !NOT_PLAIN_MILK.test(name);
}

/**
 * Branded or packaged entries should never display a guessed AI label.
 * A recognizable milk drink can also use the built-in glass even when
 * a text scan has not provided brand/packet metadata.
 * This is a generated-image policy only; real image/photoId stays preferred.
 */
export function preferLocalFoodSprite(food: Pick<Food, 'name' | 'brand' | 'barcode' | 'category' | 'scanFoodType'>): boolean {
  return Boolean(food.brand?.trim() || food.barcode?.trim()
    || food.scanFoodType === 'packet' || food.scanFoodType === 'back_label'
    || /\b(?:packaged|packet)\b/i.test(food.category ?? '')
    || (food.scanFoodType !== 'mixed' && isMilkDrinkName(food.name)));
}
