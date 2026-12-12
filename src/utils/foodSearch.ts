import type { Food, FoodLog, IndianFood } from '../../shared/types';

export function normalizeFoodName(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Bounded edit distance keeps a few hundred local names inexpensive to search. */
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...next) > 2) return 3;
    row = next;
  }
  return row[b.length]!;
}
function relevance(name: string, query: string): number {
  if (name === query) return 120;
  if (name.startsWith(query)) return 100;
  if (name.includes(query)) return 85;
  const terms = query.split(' '), words = name.split(' ');
  let score = 70;
  for (const term of terms) {
    let best = 0;
    for (const word of words) {
      if (word === term) best = Math.max(best, 20);
      else if (word.startsWith(term)) best = Math.max(best, 16);
      else if (term.length >= 3) {
        const edits = distance(term, word);
        if (edits <= (term.length >= 6 ? 2 : 1)) best = Math.max(best, 12 - edits * 3);
      }
    }
    if (!best) return 0;
    score += best / terms.length;
  }
  return score;
}
export function indianFoodToFood(food: IndianFood): Food {
  return { id: food.id, foodId: food.id, name: food.name, source: 'search',
    serving: /\d\s*g\b/i.test(food.serving_label) ? food.serving_label : `${food.serving_label} (~${food.serving_grams} g)`,
    macros: { calories: food.calories, protein: food.protein_g, carbs: food.carbs_g, fat: food.fat_g } };
}

/** Relevance leads; bounded personal boosts never introduce unrelated foods. */
export function searchIndianFoods(query: string, foods: readonly IndianFood[], logs: readonly FoodLog[], limit = 20, now = Date.now()): Food[] {
  const normalized = normalizeFoodName(query).slice(0, 120);
  const history = new Map<string, { count: number; latest: number }>();
  for (const log of logs) {
    const key = log.foodId ?? normalizeFoodName(log.name);
    const entry = history.get(key) ?? { count: 0, latest: 0 };
    entry.count++; entry.latest = Math.max(entry.latest, Date.parse(log.createdAt) || 0); history.set(key, entry);
  }
  return foods.map(food => {
    const names = [food.name, ...food.local_names].map(normalizeFoodName);
    const match = normalized ? Math.max(...names.map(name => relevance(name, normalized))) : 1;
    const personal = history.get(food.id) ?? history.get(names[0]!);
    const age = personal ? Math.max(0, (now - personal.latest) / 86400000) : Infinity;
    const boost = personal ? Math.min(8, Math.log2(personal.count + 1) * 2) + 7 * Math.exp(-age / 14) : 0;
    return { food, score: match > 0 ? match + boost : 0 };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score || a.food.name.localeCompare(b.food.name)).slice(0, Math.max(0, Math.min(50, Math.trunc(limit)))).map(item => indianFoodToFood(item.food));
}
