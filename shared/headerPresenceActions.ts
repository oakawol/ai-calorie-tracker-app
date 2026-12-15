export const HEADER_PRESENCE_ACTION_ANIMATION_MS = 260;

export function shouldHideHeaderPresenceActions(recorderCount: number, typerCount: number): boolean {
  return recorderCount > 0 || typerCount > 0;
}
