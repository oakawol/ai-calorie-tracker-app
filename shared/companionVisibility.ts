export const COMPANION_SPEAK_MS = 5200;
export const COMPANION_PEEK_VISIBLE_PX = 20;
export function companionPeekSide(routeX: number): 'left' | 'right' {
  return routeX > 0.5 ? 'right' : 'left';
}
export function companionPeekOffset(avatarSize = 52): number {
  return COMPANION_PEEK_VISIBLE_PX - (avatarSize + 6);
}
