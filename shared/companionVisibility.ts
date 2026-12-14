export const COMPANION_SPEAK_MS = 5200;
export const COMPANION_PEEK_EDGE_GAP_PX = 8;
export function companionPeekSide(routeX: number): 'left' | 'right' {
  return routeX > 0.5 ? 'right' : 'left';
}
export function companionPeekOffset(_avatarSize = 52): number {
  return COMPANION_PEEK_EDGE_GAP_PX;
}
