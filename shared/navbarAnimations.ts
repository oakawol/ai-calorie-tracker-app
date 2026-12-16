export const CHAT_CHROME_ANIMATION = {
  durationMs: 450,
  reducedDurationMs: 0,
  exitDurationMs: 0,
  headerTranslateY: -72,
  navbarTranslateY: 120,
} as const;

/**
 * Entering chat slides only the top header up and the navbar down.
 * Leaving chat is instant. Back never plays the animation in reverse.
 */
export function chatChromeDurationMs(entering: boolean, reducedMotion: boolean): number {
  if (!entering) return CHAT_CHROME_ANIMATION.exitDurationMs;
  return reducedMotion ? CHAT_CHROME_ANIMATION.reducedDurationMs : CHAT_CHROME_ANIMATION.durationMs;
}

export interface ChatContainerMotion {
  transform: 'none';
  translateX: 0;
  translateY: 0;
  scale: 1;
  rotate: 0;
  opacity: 1;
}

export function chatContainerMotion(): ChatContainerMotion {
  return { transform: 'none', translateX: 0, translateY: 0, scale: 1, rotate: 0, opacity: 1 };
}
