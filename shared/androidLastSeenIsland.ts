import type { HeaderStatusKind } from './presenceStatus';

/**
 * Android header space is tight, so the full last seen label can get cut.
 * On chat open it drops down once like a Dynamic Island, stays long enough
 * to read, then shrinks back into the header. iOS already shows the full
 * label in the pill, so it never gets the island.
 */
export const LAST_SEEN_ISLAND_EXPAND_MS = 360;
export const LAST_SEEN_ISLAND_HOLD_MS = 1900;
export const LAST_SEEN_ISLAND_SHRINK_MS = 300;

export function shouldShowAndroidLastSeenIsland(
  platform: string,
  kind: HeaderStatusKind | undefined,
): boolean {
  return platform === 'android' && kind === 'lastSeen';
}
