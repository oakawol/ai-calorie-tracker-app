import type { CompanionCategory } from './companionLines';
import type { GreetingPose } from './homeGreetingPoses';

// Reuse existing compact illustrated assets. Generic food can use a few
// neutral meal poses; explicit drink/food names affect artwork only, never
// any logged data, nutrition calculation, or save/event semantics.
const GENERIC_MEAL = ['eating', 'lunchbox', 'cooking'] as const satisfies readonly GreetingPose[];
const FOOD_POSES: readonly [RegExp, readonly GreetingPose[]][] = [
  [/\b(?:water|paani|pani|nimbu pani)\b/i, ['drinking']],
  [/\b(?:chai|tea|coffee|cappuccino|espresso)\b/i, ['chai']],
  [/\b(?:milk|doodh)\b/i, ['pour-milk', 'drinking']],
  [/\b(?:juice|smoothie|shake|lassi|chaas|beverage|soda|drink)\b/i, ['smoothie', 'drinking']],
  [/\b(?:apple|seb)\b/i, ['apple', 'eating']],
  [/\b(?:banana|kela)\b/i, ['peel-banana', 'eating']],
  [/\b(?:sandwich|burger)\b/i, ['sandwich', 'eating']],
  [/\b(?:salad)\b/i, ['salad', 'eating']],
  [/\b(?:toast|bread)\b/i, ['toast', 'eating']],
  [/\b(?:pancakes?)\b/i, ['pancakes', 'eating']],
  [/\b(?:ice cream|ice-cream|kulfi)\b/i, ['ice-cream', 'eating']],
  [/\b(?:rasgulla|rasmalai|gulab jamun|mithai)\b/i, ['rasgulla', 'eating']],
];

export function pickCompanionActionPose(
  category: CompanionCategory,
  previous?: GreetingPose,
  foodName?: string,
  random: () => number = Math.random,
): GreetingPose {
  // Water must always look like water, not coffee/juice/milk.
  const pool: readonly GreetingPose[] = category === 'water' ? ['drinking']
    : category === 'foodLogged' ? FOOD_POSES.find(([re]) => foodName && re.test(foodName))?.[1] ?? GENERIC_MEAL
      : category === 'weight' ? ['waving', 'alert'] : ['waving'];
  const options = pool.length > 1 ? pool.filter(p => p !== previous) : pool;
  const r = random();
  const index = Math.max(0, Math.min(options.length - 1, Math.floor((Number.isFinite(r) ? r : 0) * options.length)));
  return options[index]!;
}
