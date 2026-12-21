export type OnboardingMode = 'new' | 'review';

/**
 * Only the explicit new journey entry may reset the journey start.
 * Reviewing setup and every unknown entry keep the saved journey safe.
 */
export function onboardingMode(
  param: string | string[] | undefined,
): OnboardingMode {
  const value = Array.isArray(param) ? param[0] : param;
  return value === 'new' ? 'new' : 'review';
}

export function shouldResetJourneyStart(
  mode: OnboardingMode,
  onboardingCompleted: boolean,
): boolean {
  return mode === 'new' || !onboardingCompleted;
}
