import type { FoodLog, IndianFood, Micronutrients } from './types';

export interface MicroTarget { key: keyof Micronutrients; label: string; unit: string; rda: number; group: 'vitamins' | 'minerals' | 'other' }

export const MICRO_TARGETS: MicroTarget[] = [
  { key: 'vitamin_a_mcg', label: 'Vitamin A', unit: 'mcg', rda: 900, group: 'vitamins' },
  { key: 'vitamin_c_mg', label: 'Vitamin C', unit: 'mg', rda: 90, group: 'vitamins' },
  { key: 'vitamin_d_mcg', label: 'Vitamin D', unit: 'mcg', rda: 15, group: 'vitamins' },
  { key: 'vitamin_e_mg', label: 'Vitamin E', unit: 'mg', rda: 15, group: 'vitamins' },
  { key: 'vitamin_k_mcg', label: 'Vitamin K', unit: 'mcg', rda: 120, group: 'vitamins' },
  { key: 'vitamin_b1_mg', label: 'Vitamin B1', unit: 'mg', rda: 1.2, group: 'vitamins' },
  { key: 'vitamin_b2_mg', label: 'Vitamin B2', unit: 'mg', rda: 1.3, group: 'vitamins' },
  { key: 'vitamin_b3_mg', label: 'Vitamin B3', unit: 'mg', rda: 16, group: 'vitamins' },
  { key: 'vitamin_b6_mg', label: 'Vitamin B6', unit: 'mg', rda: 1.3, group: 'vitamins' },
  { key: 'vitamin_b12_mcg', label: 'Vitamin B12', unit: 'mcg', rda: 2.4, group: 'vitamins' },
  { key: 'folate_mcg', label: 'Folate', unit: 'mcg', rda: 400, group: 'vitamins' },
  { key: 'iron_mg', label: 'Iron', unit: 'mg', rda: 18, group: 'minerals' },
  { key: 'calcium_mg', label: 'Calcium', unit: 'mg', rda: 1000, group: 'minerals' },
  { key: 'potassium_mg', label: 'Potassium', unit: 'mg', rda: 3500, group: 'minerals' },
  { key: 'magnesium_mg', label: 'Magnesium', unit: 'mg', rda: 400, group: 'minerals' },
  { key: 'zinc_mg', label: 'Zinc', unit: 'mg', rda: 11, group: 'minerals' },
  { key: 'fiber_g', label: 'Fiber', unit: 'g', rda: 30, group: 'other' },
  { key: 'sugar_g', label: 'Sugar', unit: 'g', rda: 50, group: 'other' },
  { key: 'sodium_mg', label: 'Sodium', unit: 'mg', rda: 2300, group: 'other' },
  { key: 'saturated_fat_g', label: 'Saturated fat', unit: 'g', rda: 20, group: 'other' },
];

export interface MicroRow extends MicroTarget { value: number; pct: number }
export interface MicroSummary {
  rows: MicroRow[];
  vitaminsPct: number;
  mineralsPct: number;
  low: MicroRow[];
  fiberG: number;
  sugarG: number;
  matched: number;
}

function servingMultiplier(entry: FoodLog): number {
  const match = entry.serving.match(/^\s*([\d.]+)\s*[×x]/i);
  const value = match ? Number(match[1]) : 1;
  return Number.isFinite(value) && value > 0 && value <= 100 ? value : 1;
}

function valid(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value >= 0;
}

function per100Value(entry: FoodLog, key: 'fiber' | 'sugar' | 'sodiumMg' | 'saturatedFat'): number | undefined {
  const value = entry.nutritionPer100g?.[key];
  const grams = entry.servingGrams;
  return valid(value) && valid(grams) && grams > 0 ? value * grams / 100 : undefined;
}

export function microSummary(entries: readonly FoodLog[], catalogue: readonly IndianFood[] = []): MicroSummary {
  const byId = new Map(catalogue.map(food => [food.id, food]));
  const byName = new Map(catalogue.map(food => [food.name.toLowerCase(), food]));
  const totals = new Map<keyof Micronutrients, number>();
  let matched = 0;
  for (const entry of entries) {
    const food = (entry.foodId ? byId.get(entry.foodId) : undefined) ?? byName.get(entry.name.toLowerCase());
    const micros = food?.micronutrients;
    const scale = servingMultiplier(entry);
    let entryMatched = false;
    if (micros) {
      entryMatched = true;
      for (const target of MICRO_TARGETS) {
        totals.set(target.key, (totals.get(target.key) ?? 0) + (micros[target.key] ?? 0) * scale);
      }
    }
    // Diary values are already scaled to the logged portion. They are the
    // source of truth and must replace catalogue estimates for the same
    // nutrient. Legacy entries may only carry the per 100 g value.
    const direct: [keyof Micronutrients, number | undefined][] = [
      ['fiber_g', valid(entry.fiber) ? entry.fiber : per100Value(entry, 'fiber')],
      ['sugar_g', valid(entry.sugar) ? entry.sugar : per100Value(entry, 'sugar')],
      ['sodium_mg', valid(entry.sodiumMg) ? entry.sodiumMg : per100Value(entry, 'sodiumMg')],
      ['saturated_fat_g', valid(entry.saturatedFat) ? entry.saturatedFat : per100Value(entry, 'saturatedFat')],
    ];
    for (const [key, value] of direct) {
      if (!valid(value)) continue;
      entryMatched = true;
      const catalogueValue = micros ? (micros[key] ?? 0) * scale : 0;
      totals.set(key, (totals.get(key) ?? 0) - catalogueValue + value);
    }
    if (entryMatched) matched += 1;
  }
  const rows = MICRO_TARGETS.map(target => {
    const value = Math.round(Math.max(0, totals.get(target.key) ?? 0) * 10) / 10;
    return { ...target, value, pct: Math.min(100, Math.round(value / target.rda * 100)) };
  });
  const groupPct = (group: MicroTarget['group']) => {
    const groupRows = rows.filter(row => row.group === group);
    return groupRows.length ? Math.round(groupRows.reduce((sum, row) => sum + row.pct, 0) / groupRows.length) : 0;
  };
  const low = rows.filter(row => row.group !== 'other').sort((a, b) => a.pct - b.pct).slice(0, 4);
  return {
    rows,
    vitaminsPct: groupPct('vitamins'),
    mineralsPct: groupPct('minerals'),
    low,
    fiberG: rows.find(row => row.key === 'fiber_g')?.value ?? 0,
    sugarG: rows.find(row => row.key === 'sugar_g')?.value ?? 0,
    matched,
  };
}
