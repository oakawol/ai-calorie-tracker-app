export const COMPANION_SPEAK_MS = 4200;
export const COMPANION_PEEK_VISIBLE_PX = 26;
export const COMPANION_PEEK_WIDTH_PX = 58;
export const COMPANION_LANE_BOTTOM_PX = 178;
export const COMPANION_PLUS_CLEARANCE_PX = 100;
export function companionPeekSide(_routeX: number): 'left' {
  return 'left';
}
export function companionPeekOffset(_avatarSize = 52): number {
  return COMPANION_PEEK_VISIBLE_PX - COMPANION_PEEK_WIDTH_PX;
}
export function companionSpeechMaxWidth(screenWidth: number): number {
  return Math.max(180, Math.min(258, screenWidth - COMPANION_PLUS_CLEARANCE_PX));
}
