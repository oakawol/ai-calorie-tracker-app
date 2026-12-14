// The companion speaks then leaves fully. Nothing stays on screen after.
export const COMPANION_SPEAK_MS = 4200;
export const COMPANION_ENTER_MS = 380;
export const COMPANION_EXIT_MS = 460;
export const COMPANION_LANE_BOTTOM_PX = 178;
export const COMPANION_PLUS_CLEARANCE_PX = 100;

export const COMPANION_ELIGIBLE_ROUTES = [
  '/',
  '/log',
  '/progress',
  '/profile',
  '/settings',
  '/weekly-report',
] as const;

export type CompanionVisibility = 'hidden' | 'speaking' | 'leaving';
export type CompanionVisibilityEvent = 'speak' | 'speechFinished' | 'exitFinished';

export function nextCompanionVisibility(
  current: CompanionVisibility,
  event: CompanionVisibilityEvent,
): CompanionVisibility {
  if (event === 'speak') return 'speaking';
  if (event === 'speechFinished') return current === 'speaking' ? 'leaving' : current;
  return current === 'leaving' ? 'hidden' : current;
}

export function isCompanionEligibleRoute(pathname: string): boolean {
  return (COMPANION_ELIGIBLE_ROUTES as readonly string[]).includes(pathname);
}

export function companionSpeechMaxWidth(screenWidth: number): number {
  return Math.max(180, Math.min(258, screenWidth - COMPANION_PLUS_CLEARANCE_PX));
}

// The exit target sits fully past the left edge with room to spare.
export function companionHiddenOffset(speechWidth: number): number {
  return -(speechWidth + 32);
}
