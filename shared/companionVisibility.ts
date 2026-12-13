export const COMPANION_SPEAK_MS = 5200;
export const COMPANION_PEEK_VISIBLE_PX = 15;
export function companionPeekSide(routeX: number): 'left' | 'right' {
  return routeX > 0.5 ? 'right' : 'left';
}
export function companionPeekOffset(avatarSize = 52): number {
  return -(avatarSize - COMPANION_PEEK_VISIBLE_PX);
}
