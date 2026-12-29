import { GREETING_PACKS, type GreetingPair } from './homeGreetingPacks';

export type GreetingGender = 'male' | 'female' | 'neutral';
export type GreetingPeriod = keyof typeof GREETING_PACKS.male;
export type GreetingPose = 'laptop' | 'phone' | 'waving' | 'stretching' | 'eating' | 'drinking' | 'reading' | 'watering' | 'cooking' | 'gaming' | 'sleeping' | 'yoga';

const PERIODS = ['morning', 'afternoon', 'evening', 'bedtime', 'late_night'] as const;
const GENDERS = ['male', 'female', 'neutral'] as const;
const POSES: Record<GreetingPeriod, readonly GreetingPose[]> = {
  morning: ['stretching', 'waving', 'drinking', 'eating', 'laptop', 'phone'],
  afternoon: ['eating', 'drinking', 'reading', 'watering', 'laptop', 'phone'],
  evening: ['waving', 'reading', 'cooking', 'gaming', 'laptop', 'phone'],
  bedtime: ['reading', 'sleeping', 'yoga', 'laptop', 'phone'],
  late_night: ['sleeping', 'reading', 'laptop', 'phone'],
};
const ALL_POSES = new Set<string>(PERIODS.flatMap(period => POSES[period]));
const SIZE = 30;
type DeckKey = `${GreetingGender}:${GreetingPeriod}`;
interface Deck { remaining: number[]; last?: number; }
export interface HomeGreetingState { version: 1; decks: Partial<Record<DeckKey, Deck>>; poseDecks?: Partial<Record<GreetingPeriod, GreetingPose[]>>; lastPose?: GreetingPose }
export interface HomeGreetingDraw { pair: GreetingPair; pose: GreetingPose; index: number; state: HomeGreetingState }

export function homeGreetingPeriod(hour: number): GreetingPeriod {
  if (!Number.isFinite(hour) || hour < 0 || hour >= 24) return 'morning';
  if (hour >= 23 || hour < 5) return 'late_night';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  if (hour < 22) return 'evening';
  return 'bedtime';
}
export function homeGreetingGender(sex: unknown): GreetingGender {
  return sex === 'male' || sex === 'female' ? sex : 'neutral';
}

export function emptyHomeGreetingState(): HomeGreetingState { return { version: 1, decks: {} }; }

function validIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < SIZE;
}

// Storage is only a small local shuffle cursor. Validate each known deck
// separately so one malformed old entry never poisons other periods.
export function parseHomeGreetingState(raw: string | null): HomeGreetingState {
  if (!raw || raw.length > 16_384) return emptyHomeGreetingState();
  try {
    const value = JSON.parse(raw) as { version?: unknown; decks?: Record<string, unknown>; poseDecks?: Record<string, unknown>; lastPose?: unknown };
    if (!value || value.version !== 1 || !value.decks || typeof value.decks !== 'object') return emptyHomeGreetingState();
    const decks: HomeGreetingState['decks'] = {};
    for (const gender of GENDERS) for (const period of PERIODS) {
      const key: DeckKey = `${gender}:${period}`;
      const item = value.decks[key] as Partial<Deck> | null | undefined;
      if (!item || !Array.isArray(item.remaining) || item.remaining.length > SIZE
        || !item.remaining.every(validIndex) || new Set(item.remaining).size !== item.remaining.length) continue;
      const last = validIndex(item.last) ? item.last : undefined;
      if (last !== undefined && item.remaining.includes(last)) continue;
      decks[key] = { remaining: [...item.remaining], last };
    }
    const poseDecks: NonNullable<HomeGreetingState['poseDecks']> = {};
    for (const period of PERIODS) {
      const remaining = value.poseDecks?.[period];
      if (Array.isArray(remaining) && remaining.length <= POSES[period].length && new Set(remaining).size === remaining.length
        && remaining.every(pose => POSES[period].includes(pose))) poseDecks[period] = [...remaining];
    }
    return { version: 1, decks, poseDecks, lastPose: typeof value.lastPose === 'string' && ALL_POSES.has(value.lastPose) ? value.lastPose as GreetingPose : undefined };
  } catch { return emptyHomeGreetingState(); }
}

function randomIndex(length: number, random: () => number): number {
  const v = random();
  return Math.max(0, Math.min(length - 1, Math.floor((Number.isFinite(v) ? v : 0) * length)));
}
function shuffle(length: number, random: () => number): number[] {
  const order = Array.from({ length }, (_, index) => index);
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1, random);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

// Unspecified/other genders get the same friendly content without
// a king/handsome address or gendered verb. The selected gender is
// the only input; never derive a gender from a contact or name.
const NEUTRAL_ADDRESSES = ['sunshine', 'champ', 'superstar', 'friend', 'cutie', 'little star'];
function neutralize(pair: GreetingPair, index: number): GreetingPair {
  const address = NEUTRAL_ADDRESSES[index % NEUTRAL_ADDRESSES.length]!;
  const neutral = (text: string) => text
    .replace(/\b(?:handsome ji|king ji|Mr\. Sunshine|Mr\. Cool|handsome|king|champion|champ|hero|boss|superstar|legend)\b/gi, address)
    .replace(/\but[h]? gaye\?/gi, 'Neend achhi hui?')
    .replace(/Aap uth gaye,/gi, 'Subah ka hello,')
    .replace(/\but[h]? gaye\b/gi, 'subah ho gayi')
    .replace(/ghar pohonch gaye\?/gi, 'ghar pohonchna hua?')
    .replace(/\bThak gaye na\b/gi, 'Thakaan ho rahi hai')
    .replace(/\bbusy the\?/gi, 'busy din tha?')
    .replace(/\bjaag rahe\b/gi, 'neend nahi aayi')
    .replace(/\bKaise ho\b/gi, 'Kya haal hai');
  const title = neutral(pair[0]);
  return [title.slice(0, 1).toUpperCase() + title.slice(1), neutral(pair[1])];
}

/** A complete pool is exhausted before drawing any greeting again. */
export function drawHomeGreeting(
  current: HomeGreetingState, gender: GreetingGender, period: GreetingPeriod, random: () => number = Math.random,
): HomeGreetingDraw {
  const key: DeckKey = `${gender}:${period}`;
  const previous = current.decks[key];
  const remaining = previous?.remaining.length ? [...previous.remaining] : shuffle(SIZE, random);
  // Replenishing a deck must never repeat the most recent line.
  if (remaining.length > 1 && remaining[0] === previous?.last) {
    [remaining[0], remaining[1]] = [remaining[1]!, remaining[0]!];
  }
  const index = remaining.shift()!;
  const pool = GREETING_PACKS[gender === 'female' ? 'female' : 'male'][period];
  const original = pool[index]!;
  const pair = gender === 'neutral' ? neutralize(original, index) : original;
  const savedPoses = current.poseDecks?.[period];
  const freshPoses = () => shuffle(POSES[period].length, random).map(i => POSES[period][i]!);
  let poses = savedPoses?.length ? [...savedPoses] : freshPoses();
  // Keep a fresh mascot on every entrance, including across time buckets.
  // When a time band's final remaining pose just appeared in another band,
  // replenish rather than show the same image again.
  if (poses.length === 1 && poses[0] === current.lastPose) poses = freshPoses();
  if (poses[0] === current.lastPose && poses.length > 1) [poses[0], poses[1]] = [poses[1]!, poses[0]!];
  const pose = poses.shift()!;
  return { pair, pose, index, state: { version: 1, decks: { ...current.decks, [key]: { remaining, last: index } }, poseDecks: { ...current.poseDecks, [period]: poses }, lastPose: pose } };
}

export function neutralGreetingFallback(period: GreetingPeriod): GreetingPair {
  if (period === 'morning') return ['Good morning!', 'Naya din, nayi energy.'];
  if (period === 'afternoon') return ['Good afternoon!', 'Khana hua? Paani pi lena.'];
  if (period === 'evening') return ['Good evening!', 'Aaj ka din kaisa gaya?'];
  if (period === 'bedtime') return ['Good night!', 'Aaram se, kal fresh start.'];
  return ['Still awake?', 'Thoda rest kar lo, sweet dreams.'];
}
