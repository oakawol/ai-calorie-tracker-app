import { readFile } from 'node:fs/promises';
import { closeSync, openSync, writeSync } from 'node:fs';

// USDA FoodData Central data are public domain under CC0 1.0.
// This script uses DEMO_KEY only for a one time catalogue build.
// The key is never shipped in the app.
const queries = [
  'fruit raw', 'vegetables raw', 'vegetables cooked', 'beans lentils cooked',
  'rice cooked', 'pasta cooked', 'bread', 'breakfast cereal', 'oats',
  'milk yogurt cheese', 'egg cooked', 'chicken cooked', 'fish cooked',
  'nuts seeds', 'peanut butter', 'potato cooked', 'soup', 'salad',
  'pizza burger sandwich', 'cake cookie brownie', 'ice cream', 'juice drink',
  'coffee tea', 'oil butter ghee', 'sauce ketchup mayonnaise', 'snack chips popcorn',
  'tofu soy', 'mushroom corn peas', 'paneer cottage cheese', 'whey protein',
];
const nutrientIds = {
  calories: [1008], protein_g: [1003], carbs_g: [1005], fat_g: [1004],
  fiber_g: [1079], sugar_g: [2000, 1063], sodium_mg: [1093], saturated_fat_g: [1258],
  vitamin_a_mcg: [1106], vitamin_c_mg: [1162], vitamin_d_mcg: [1114],
  vitamin_e_mg: [1109], vitamin_k_mcg: [1185], vitamin_b1_mg: [1165],
  vitamin_b2_mg: [1166], vitamin_b3_mg: [1167], vitamin_b6_mg: [1175],
  vitamin_b12_mcg: [1178], folate_mcg: [1177, 1190], iron_mg: [1089],
  calcium_mg: [1087], potassium_mg: [1092], magnesium_mg: [1090], zinc_mg: [1095],
};
const microKeys = Object.keys(nutrientIds).filter(key => !['calories', 'protein_g', 'carbs_g', 'fat_g'].includes(key));
const round = (value, places = 1) => Math.round(value * 10 ** places) / 10 ** places;
const cleanName = value => value.replace(/\s+/g, ' ').trim();
const slug = value => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

const fd = openSync('data/usda-foods.json', 'w');
const existing = JSON.parse(await readFile(new URL('../data/indian-foods.json', import.meta.url), 'utf8'));
const existingNames = new Set(existing.map(food => food.name.toLowerCase()));
const byId = new Map();

for (const query of queries) {
  const params = new URLSearchParams({
    api_key: 'DEMO_KEY', query, pageSize: '200', dataType: 'Foundation,SR Legacy',
  });
  const response = await fetch(`https://api.nal.usda.gov/fdc/v1/foods/search?${params}`);
  if (!response.ok) { console.log(`Stop at ${query}: ${response.status}`); break; }
  const data = await response.json();
  for (const item of data.foods ?? []) {
    if (!item.fdcId || byId.has(item.fdcId)) continue;
    const name = cleanName(item.description ?? '');
    const lower = name.toLowerCase();
    if (!name || existingNames.has(lower)) continue;
    if (/babyfood|infant|formula|alcoholic|beer|wine|liquor/.test(lower)) continue;
    const nutrients = new Map((item.foodNutrients ?? []).map(n => [n.nutrientId, n.value]));
    const value = key => {
      for (const id of nutrientIds[key]) {
        const found = nutrients.get(id);
        if (typeof found === 'number' && Number.isFinite(found) && found >= 0) return found;
      }
      return null;
    };
    const calories = value('calories');
    const protein = value('protein_g');
    const carbs = value('carbs_g');
    const fat = value('fat_g');
    if ([calories, protein, carbs, fat].some(v => v === null)) continue;
    if (calories > 950 || protein > 100 || carbs > 100 || fat > 100) continue;
    const fiber = Math.min(value('fiber_g') ?? 0, carbs);
    const micronutrients = {};
    for (const key of microKeys) micronutrients[key] = round(value(key) ?? 0, key.endsWith('_mcg') || key === 'sodium_mg' || key === 'calcium_mg' || key === 'potassium_mg' || key === 'magnesium_mg' ? 0 : 2);
    micronutrients.fiber_g = round(fiber);
    byId.set(item.fdcId, {
      id: `usda-${item.fdcId}-${slug(name)}`,
      name,
      local_names: [name],
      category: item.foodCategory || 'Generic foods',
      serving_label: '100 g',
      serving_grams: 100,
      calories: round(calories, 0),
      protein_g: round(protein),
      carbs_g: round(carbs),
      fat_g: round(fat),
      fiber_g: round(fiber),
      micronutrients,
    });
  }
  console.log(query, byId.size);
}

const foods = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 1200);
writeSync(fd, '[');
foods.forEach((food, index) => writeSync(fd, `${index ? ',' : ''}${JSON.stringify(food)}`));
writeSync(fd, ']\n');
closeSync(fd);
console.log(`Wrote ${foods.length} USDA foods`);
