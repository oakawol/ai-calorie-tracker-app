// Short companion scenes for app open and long foreground returns.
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
] as const;

export type CompanionIntroScene = (typeof COMPANION_INTRO_SCENES)[number];

export const COMPANION_INTRO_MS = 5000;
export const COMPANION_INTRO_REDUCED_MS = 5000;
export const COMPANION_FOREGROUND_GAP_MS = 5 * 60 * 1000;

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

// Only a long time away earns another scene. Quick app switches stay quiet.
export function shouldReplayCompanionIntro(
  backgroundedAt: number | null,
  now: number,
): boolean {
  return backgroundedAt !== null && now - backgroundedAt >= COMPANION_FOREGROUND_GAP_MS;
}
