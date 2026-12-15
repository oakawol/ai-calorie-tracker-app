export const CHAT_CHROME_ANIMATION = {
  durationMs: 1500,
  reducedDurationMs: 220,
  headerTranslateY: -72,
  navbarTranslateY: 120,
  navbarScale: 0.94,
  shardCount: 18,
} as const;

export interface NavbarShardMotion {
  dx: number;
  dy: number;
  rotate: number;
  start: number;
}

export function navbarShardMotion(i: number): NavbarShardMotion {
  return {
    dx: ((i % 7) - 3) * 13,
    dy: 72 + ((i * 23) % 90),
    rotate: ((i % 9) - 4) * 24,
    start: 0.3 + (i % 10) * 0.025,
  };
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
