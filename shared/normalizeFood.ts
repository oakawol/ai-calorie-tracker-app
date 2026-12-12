import type { Food } from './types';
type ProductRecord = Record<string, unknown>;
function record(value: unknown): ProductRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as ProductRecord : null;
}
function nutrient(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value); return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}
function text(value: unknown): string { return typeof value === 'string' ? value.trim() : ''; }
/** Normalizes an Open Food Facts product using a consistent serving basis.
 * Products missing energy or any macro are omitted rather than invented as zero. */
export function normalizeProduct(value: unknown): Food | null {
  const product = record(value); if (!product) return null;
  const name = text(product.product_name) || text(product.product_name_en) || text(product.generic_name);
  const nutrients = record(product.nutriments); if (!name || !nutrients) return null;
  const servingQuantity = nutrient(product.serving_quantity);
  const servingText = text(product.serving_size);
  const hasServingEnergy = ['energy-kcal_serving', 'energy-kj_serving', 'energy_serving'].some(key => nutrient(nutrients[key]) !== null);
  const hasServing = servingText.length > 0 && hasServingEnergy &&
    ['proteins_serving', 'carbohydrates_serving', 'fat_serving'].every(key => nutrient(nutrients[key]) !== null);
  const basis = hasServing ? 'serving' : '100g';
  let calories = nutrient(nutrients[`energy-kcal_${basis}`]);
  if (calories === null) {
    const kilojoules = nutrient(nutrients[`energy-kj_${basis}`]) ?? nutrient(nutrients[`energy_${basis}`]);
    if (kilojoules !== null) calories = kilojoules / 4.184;
  }
  const protein = nutrient(nutrients[`proteins_${basis}`]);
  const carbs = nutrient(nutrients[`carbohydrates_${basis}`]);
  const fat = nutrient(nutrients[`fat_${basis}`]);
  if (calories === null || protein === null || carbs === null || fat === null || calories > 3000 ||
      protein > 1000 || carbs > 1000 || fat > 1000) return null;
  const code = text(product.code) || text(product._id);
  const image = text(product.image_front_small_url) || text(product.image_front_url) || text(product.image_url);
  const brand = text(product.brands);
  return {
    id: code ? `off-${code}` : `off-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name,
    ...(brand ? { brand } : {}), ...(image ? { image } : {}), source: 'search',
    serving: hasServing ? servingText || `${servingQuantity} g` : '100 g',
    macros: { calories: Math.round(calories), protein: Math.round(protein * 10) / 10,
      carbs: Math.round(carbs * 10) / 10, fat: Math.round(fat * 10) / 10 },
  };
}
