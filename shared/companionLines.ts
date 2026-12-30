import { EXTRA_FOOD_LINES, EXTRA_WATER_LINES } from './companionActionLines';

export type CompanionCategory =
  | 'home' | 'scan' | 'history' | 'profile' | 'foodLogged'
  | 'water' | 'weight' | 'onboarding' | 'encouragement';

function pool(beginnings: readonly string[], endings: readonly string[]): string[] {
  return beginnings.flatMap(beginning => endings.map(ending => `${beginning} ${ending}`));
}

export const COMPANION_LINES: Record<CompanionCategory, readonly string[]> = {
  home: pool([
    'Home sweet home.', 'Back to our cozy corner.', 'Today is a fresh little quest.',
    'Your diary missed you.', 'Let us peek at today together.', 'A calm day starts here.',
    'Your plan is right where you left it.', 'Small steps still count here.',
    'Ready when you are, friend.',
  ], [
    'No rush at all.', 'One kind choice at a time.', 'We can keep it simple.',
    'Progress loves patience.', 'Your future self says thanks.', 'Let us make today gentle.',
    'Every log helps the picture.', 'You are doing better than you think.',
  ]),
  scan: pool([
    'Ooh, what tasty thing is this?', 'Let the food detective begin.',
    'A plate full of clues.', 'Snap it and we will sort it.',
    'Your meal has a story.', 'Let us look at this plate together.',
    'Food first, judgement never.', 'This looks like a tasty mystery.',
    'Ready to scan something yummy?',
  ], [
    'Add a hint if oil or portion is tricky.', 'A clear photo helps a lot.',
    'You can review everything before saving.', 'Estimates are only a starting point.',
    'Hidden ghee can go in the hint.', 'Half eaten is useful to mention.',
    'No perfect photo needed.', 'We will keep it honest and simple.',
  ]),
  history: pool([
    'Look how far you have wandered.', 'Your story is growing page by page.',
    'Past days have useful clues.', 'A little look back can help.',
    'Your habits are leaving footprints.', 'Every week teaches something new.',
    'This is your progress garden.', 'Trends matter more than one day.',
  ], [
    'Be proud of showing up.', 'Patterns beat perfection.', 'One day never tells the whole story.',
    'Gentle consistency wins.', 'Your effort is visible here.', 'Learning is progress too.',
    'Keep watering the habit.', 'The long view is your friend.',
  ]),
  profile: pool([
    'Your cozy plan lives here.', 'This is your control room.',
    'Your goals can grow with you.', 'A plan should fit your real life.',
    'Your companion choices live here too.', 'Small settings, big comfort.',
    'Your journey, your pace.', 'Let us keep the plan kind.',
  ], [
    'Change it whenever life changes.', 'No need to chase perfection.',
    'A steady pace is a strong pace.', 'Your preferences matter.',
    'Comfort helps consistency.', 'The best plan is one you can live with.',
    'We can adjust gently.', 'You are in charge here.',
  ]),
  foodLogged: [...pool([
    'Nice logging!', 'Yum, that is in the diary.', 'Great catch, friend.',
    'Logged and lovely.', 'That meal is officially remembered.',
    'Nice one, that helps a lot.', 'Food noted, well done.',
    'Another honest log in the bag.', 'Tasty work logging that.',
    'Your diary just got smarter.', 'Well spotted and saved.',
    'That is a helpful little entry.',
  ], [
    'Every log makes the picture clearer.', 'No judgement, only useful information.',
    'Your consistency is showing.', 'That was a kind thing to do for future you.',
    'One meal at a time.', 'Keep enjoying your food.',
    'Awareness is a quiet superpower.', 'We learn from every plate.',
  ]), ...EXTRA_FOOD_LINES],
  water: [...pool([
    'Sip sip, nice.', 'Water logged, lovely.', 'Hydration hero moment.',
    'Your bottle says thanks.', 'A refreshing little win.', 'Glug glug, well done.',
    'That sip counts.', 'Water check complete.',
  ], [
    'Small sips add up.', 'Keep it easy and steady.', 'Your body appreciates the pause.',
    'No need to overdo it.', 'A calm sip is a good sip.', 'Hydration can be simple.',
  ]), ...EXTRA_WATER_LINES],
  weight: pool([
    'Weight noted, thank you.', 'One data point saved.', 'Trend time, not judgement time.',
    'The scale is only one clue.', 'Logged calmly and kindly.', 'That helps the long view.',
    'A number, not a verdict.', 'Useful information saved.',
  ], [
    'Daily wiggles are normal.', 'The trend matters most.', 'Be gentle with yourself.',
    'Your worth is not a number.', 'Patience makes patterns clear.', 'We will look at the whole picture.',
  ]),
  onboarding: pool([
    'Let us build your cozy plan.', 'One small answer at a time.',
    'No rush, friend.', 'Your plan should feel like yours.',
    'We are just getting to know you.', 'Simple answers are perfect.',
    'This part is only an estimate.', 'You can change things later.',
    'Almost there, keep going.',
  ], [
    'Kind plans last longer.', 'Steady beats extreme.', 'Your real life comes first.',
    'We will keep it flexible.', 'There is no perfect answer.', 'Comfort helps consistency.',
    'Small steps are real steps.', 'You are doing great.',
  ]),
  encouragement: pool([
    'You have got this.', 'Steady and kind wins.', 'One tiny step is enough.',
    'Progress can be quiet.', 'Your effort matters.', 'Keep going at your pace.',
    'A gentle restart is still a restart.', 'You are learning as you go.',
    'Today only needs one good choice.',
  ], [
    'No shame, only support.', 'Patience is part of the plan.',
    'Your future self is cheering.', 'Rest is allowed too.',
    'Consistency grows slowly.', 'Be proud of showing up.',
    'Every day is a new page.', 'You do not need to be perfect.',
  ]),
};

export const ALL_COMPANION_LINES = Object.values(COMPANION_LINES).flat();

/** Read the existing category:index history, keeping only valid and unique
 * indexes in their original order. No version bump or lost seen history. */
function validSeenIndexes(category: CompanionCategory, input: readonly unknown[]): number[] {
  const prefix = category + ':';
  const limit = COMPANION_LINES[category].length;
  const unique = new Set<number>();
  for (const id of input) {
    if (typeof id !== 'string' || !id.startsWith(prefix)) continue;
    const value = id.slice(prefix.length);
    if (!/^(0|[1-9]\d*)$/.test(value)) continue;
    const index = Number(value);
    if (Number.isSafeInteger(index) && index >= 0 && index < limit) unique.add(index);
    if (unique.size === limit) break;
  }
  return [...unique];
}

/** Ignore invalid categories without discarding valid histories. */
export function parseCompanionHistory(saved: string | null): Record<string, string[]> {
  if (!saved) return {};
  try {
    const value: unknown = JSON.parse(saved);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const entries: [string, string[]][] = [];
    for (const [key, input] of Object.entries(value)) {
      if (!Object.prototype.hasOwnProperty.call(COMPANION_LINES, key) || !Array.isArray(input)) continue;
      const category = key as CompanionCategory;
      entries.push([key, validSeenIndexes(category, input).map(index => category + ':' + index)]);
    }
    return Object.fromEntries(entries);
  } catch {
    return {};
  }
}

export interface CompanionPick {
  line: string;
  id: string;
  seen: string[];
}

function opener(line: string): string { return line.split(/[.!?]/, 1)[0] ?? line; }
// Lazily cache the stable opening text only for categories that use it.
// No added startup parsing, and repeated draws avoid hundreds of regex splits.
const openingCache = new Map<CompanionCategory, readonly string[]>();
function categoryOpeners(category: CompanionCategory): readonly string[] {
  let openings = openingCache.get(category);
  if (!openings) {
    openings = COMPANION_LINES[category].map(opener);
    openingCache.set(category, openings);
  }
  return openings;
}

/**
 * Draw uniformly from unused entries, preferring a different opening phrase
 * for food/water when possible. The pool is exhausted before any line repeats;
 * even the boundary between complete cycles avoids the preceding line.
 * Set membership keeps the enlarged pools linear, not quadratic.
 */
export function pickCompanionLine(
  category: CompanionCategory,
  seenInput: readonly string[],
  random: () => number = Math.random,
): CompanionPick {
  const lines = COMPANION_LINES[category];
  let seen = validSeenIndexes(category, seenInput);
  const last = seen[seen.length - 1];
  const used = new Set(seen);
  let available: number[] = [];
  for (let i = 0; i < lines.length; i++) if (!used.has(i)) available.push(i);
  if (!available.length) {
    seen = [];
    for (let i = 0; i < lines.length; i++) if (i !== last || lines.length === 1) available.push(i);
  }
  if ((category === 'foodLogged' || category === 'water') && last !== undefined && available.length > 1) {
    const openings = categoryOpeners(category);
    const previous = openings[last];
    const alternatives = available.filter(i => openings[i] !== previous);
    if (alternatives.length) available = alternatives;
  }
  const r = random();
  const index = Math.max(0, Math.min(available.length - 1, Math.floor((Number.isFinite(r) ? r : 0) * available.length)));
  const chosen = available[index]!;
  const id = category + ':' + chosen;
  return { line: lines[chosen]!, id, seen: [...seen.map(i => category + ':' + i), id] };
}
