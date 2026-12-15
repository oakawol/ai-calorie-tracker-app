import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const catalogueUrl = new URL('../data/indian-foods.json', import.meta.url);
const numericFields = ['serving_grams', 'calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g'];
const microFields = [
  'fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g',
  'vitamin_a_mcg', 'vitamin_c_mg', 'vitamin_d_mcg', 'vitamin_e_mg', 'vitamin_k_mcg',
  'vitamin_b1_mg', 'vitamin_b2_mg', 'vitamin_b3_mg', 'vitamin_b6_mg', 'vitamin_b12_mcg', 'folate_mcg',
  'iron_mg', 'calcium_mg', 'potassium_mg', 'magnesium_mg', 'zinc_mg',
];
const columns = ['id', 'name', 'local_names', 'category', 'serving_label', ...numericFields, 'micronutrients'];

/** Fail if a catalogue edit would corrupt search or portions. */
export function validateFoods(foods) {
  if (!Array.isArray(foods) || foods.length < 2000) {
    throw new Error('The Indian catalogue must contain at least 2000 distinct foods.');
  }
  const ids = new Set();
  const names = new Set();
  for (const food of foods) {
    const fail = message => { throw new Error(`${food?.name ?? 'Unknown food'}: ${message}`); };
    if (!food || typeof food !== 'object') fail('expected a food object');
    if (Object.keys(food).some(key => !columns.includes(key)) || columns.some(key => !(key in food))) {
      fail('fields must match the IndianFood contract');
    }
    if (!/^indian-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(food.id)) fail('invalid stable ID');
    if (ids.has(food.id)) fail('duplicate ID');
    ids.add(food.id);
    for (const field of ['name', 'category', 'serving_label']) {
      if (typeof food[field] !== 'string' || !food[field].trim() || food[field] !== food[field].trim()) {
        fail(`${field} must be a nonempty trimmed string`);
      }
    }
    const normalizedName = food.name.normalize('NFKC').toLocaleLowerCase('en-IN');
    if (names.has(normalizedName)) fail('duplicate name');
    names.add(normalizedName);
    if (!Array.isArray(food.local_names) || !food.local_names.length ||
        food.local_names.some(name => typeof name !== 'string' || !name.trim() || name !== name.trim()) ||
        new Set(food.local_names.map(name => name.toLocaleLowerCase('en-IN'))).size !== food.local_names.length) {
      fail('aliases must be unique nonempty strings');
    }
    if (!food.local_names.includes(food.name)) fail('aliases must include the canonical name');
    if (numericFields.some(field => typeof food[field] !== 'number' || !Number.isFinite(food[field]) || food[field] < 0)) {
      fail('nutrition and serving values must be finite nonnegative numbers');
    }
    if (food.serving_grams <= 0 || food.serving_grams > 3000) fail('serving mass must be 0–3000 g');
    if (food.fiber_g > food.carbs_g) fail('fiber cannot exceed total carbohydrate');
    const macroMass = food.protein_g + food.carbs_g + food.fat_g;
    if (macroMass > food.serving_grams * 1.05) fail('macronutrient mass exceeds portion mass');
    const macroEnergy = food.protein_g * 4 + food.carbs_g * 4 + food.fat_g * 9;
    // Reference fruit energy uses specific Atwater factors: fibre and fruit
    // acids yield less than 4 kcal/g, so USDA-style fruit calories sit below
    // gross 4/4/9. Accept that range, reject calories outside it.
    const fiberAdjustedEnergy = macroEnergy - food.fiber_g * 2;
    if (food.calories > macroEnergy * 1.08 + 3 || food.calories < fiberAdjustedEnergy * 0.7 - 3) {
      fail('calories do not agree with approximate macro energy');
    }
    if (food.calories > food.serving_grams * 9.1 || food.calories > 10000) fail('implausible energy density');
    if (!food.micronutrients || typeof food.micronutrients !== 'object') fail('micronutrients must be an object');
    for (const mf of microFields) {
      const val = food.micronutrients[mf];
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) fail(`invalid micronutrient ${mf}`);
    }
  }
  return { foods: foods.length, categories: new Set(foods.map(food => food.category)).size,
    aliases: foods.reduce((total, food) => total + food.local_names.length, 0) };
}

export async function main() {
  const foods = JSON.parse(await readFile(catalogueUrl, 'utf8'));
  const stats = validateFoods(foods);
  console.log(`Verified ${stats.foods} foods, ${stats.categories} categories, ${stats.aliases} searchable names.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
