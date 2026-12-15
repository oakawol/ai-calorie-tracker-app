// Short companion scenes for app open.
export const COMPANION_INTRO_SCENES = [
  'sleepWake',
  'sleepStay',
  'laptop',
  'gaming',
  'eating',
  'stretching',
  'waving',
  'reading',
  'watering',
  'fishing',
  'cooking',
  'drinking',
  'brushing',
  'bathing',
  'yoga',
  'running',
  'cycling',
  'dumbbell',
  'painting',
  'singing',
  'dancing',
  'football',
  'basketball',
  'skateboarding',
  'knitting',
  'baking',
  'dishes',
  'sweeping',
  'guitar',
  'photography',
] as const;

export type CompanionIntroScene = (typeof COMPANION_INTRO_SCENES)[number];

export const COMPANION_INTRO_MS = 5000;
export const COMPANION_INTRO_REDUCED_MS = 5000;

export type CompanionIntroSessionGate = {
  claim: () => boolean;
  hasClaimed: () => boolean;
};

// One gate lives for one JavaScript app session. Tab navigation and screen
// remounts reuse it. A cold start creates a fresh gate and may play again.
export function createCompanionIntroSessionGate(): CompanionIntroSessionGate {
  let claimed = false;
  return {
    claim: () => {
      if (claimed) return false;
      claimed = true;
      return true;
    },
    hasClaimed: () => claimed,
  };
}

export function isCompanionIntroScene(value: string | null | undefined): value is CompanionIntroScene {
  return value !== null && value !== undefined
    && (COMPANION_INTRO_SCENES as readonly string[]).includes(value);
}

// The previous scene is removed before picking so it never repeats at once.
export function pickCompanionIntroScene(
  previous: CompanionIntroScene | null,
  random: () => number = Math.random,
): CompanionIntroScene {
  const pool = COMPANION_INTRO_SCENES.filter(scene => scene !== previous);
  const roll = Math.min(0.999999, Math.max(0, random()));
  return pool[Math.floor(roll * pool.length)] ?? pool[0] ?? 'waving';
}

export function companionIntroDurationMs(reducedMotion: boolean): number {
  return reducedMotion ? COMPANION_INTRO_REDUCED_MS : COMPANION_INTRO_MS;
}

export type CompanionReturnLinePeriod = 'any' | 'morning' | 'afternoon' | 'evening' | 'night';

export type CompanionReturnLine = {
  text: string;
  period: CompanionReturnLinePeriod;
};

// Thirty friendly return lines. Time lines join the general pool at the
// matching part of the day so the greeting still feels fresh.
export const COMPANION_RETURN_LINES: readonly CompanionReturnLine[] = [
  { text: 'Oh {name} you are back!!!!', period: 'any' },
  { text: 'Wait you are really back!!!!', period: 'any' },
  { text: 'There you are {name}!!!!', period: 'any' },
  { text: 'I knew you would return!!!!', period: 'any' },
  { text: 'Yay you came back!!!!', period: 'any' },
  { text: 'Look who is back!!!!', period: 'any' },
  { text: 'My favourite human is back!!!!', period: 'any' },
  { text: 'You returned just in time!!!!', period: 'any' },
  { text: 'I missed you so much!!!!', period: 'any' },
  { text: 'Finally you are here {name}!!!!', period: 'any' },
  { text: 'Hey hey welcome back!!!!', period: 'any' },
  { text: 'The legend returns!!!!', period: 'any' },
  { text: 'I was waiting for you!!!!', period: 'any' },
  { text: 'You are back at last!!!!', period: 'any' },
  { text: 'What a lovely surprise!!!!', period: 'any' },
  { text: 'I saved your spot {name}!!!!', period: 'any' },
  { text: 'Ready when you are!!!!', period: 'any' },
  { text: 'Let us make today count!!!!', period: 'any' },
  { text: 'Good morning superstar!!!!', period: 'morning' },
  { text: 'Morning energy unlocked!!!!', period: 'morning' },
  { text: 'Rise and shine champion!!!!', period: 'morning' },
  { text: 'Breakfast squad assemble!!!!', period: 'morning' },
  { text: 'Afternoon check in time!!!!', period: 'afternoon' },
  { text: 'Lunch hero has arrived!!!!', period: 'afternoon' },
  { text: 'Evening star is back!!!!', period: 'evening' },
  { text: 'Dinner time is near!!!!', period: 'evening' },
  { text: 'What a perfect evening return!!!!', period: 'evening' },
  { text: 'Still awake night owl!!!!', period: 'night' },
  { text: 'Midnight mission begins!!!!', period: 'night' },
  { text: 'The stars brought you back {name}!!!!', period: 'night' },
] as const;

export function companionReturnLinePeriod(hour: number): Exclude<CompanionReturnLinePeriod, 'any'> {
  const safeHour = Number.isFinite(hour) ? ((Math.floor(hour) % 24) + 24) % 24 : 12;
  if (safeHour >= 5 && safeHour < 12) return 'morning';
  if (safeHour >= 12 && safeHour < 17) return 'afternoon';
  if (safeHour >= 17 && safeHour < 22) return 'evening';
  return 'night';
}

export function isCompanionReturnLine(value: string | null | undefined): value is string {
  return value !== null && value !== undefined
    && COMPANION_RETURN_LINES.some(line => line.text === value);
}

// The previous line is removed before picking so it never repeats at once.
export function pickCompanionReturnLine(
  previous: string | null,
  hour: number,
  random: () => number = Math.random,
): string {
  const period = companionReturnLinePeriod(hour);
  const pool = COMPANION_RETURN_LINES.filter(line => (
    (line.period === 'any' || line.period === period) && line.text !== previous
  ));
  const roll = Math.min(0.999999, Math.max(0, random()));
  return pool[Math.floor(roll * pool.length)]?.text ?? COMPANION_RETURN_LINES[0]!.text;
}

export function formatCompanionReturnLine(template: string, firstName: string): string {
  const name = firstName.trim().length >= 2 ? firstName.trim() : 'dost';
  return template.replace('{name}', name);
}
