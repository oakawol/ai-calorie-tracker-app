export const APP_OPEN_HAPTIC_SUPPRESS_KEY = '@oakawol/app-open-haptic-suppress/v1';
export const APP_OPEN_HAPTIC_SUPPRESS_WINDOW_MS = 120_000;

export function isAppOpenHapticSuppressed(value: string | null, now = Date.now()): boolean {
  if (!value) return false;
  const storedAt = Number(value);
  return Number.isFinite(storedAt) && now - storedAt >= 0 && now - storedAt <= APP_OPEN_HAPTIC_SUPPRESS_WINDOW_MS;
}

/**
 * Warm reopen means the app truly went to background and came back.
 * Inactive transitions from the keyboard or rotation never count.
 * The first active state after a cold start never counts either because
 * the splash logo pulse already covers that open.
 */
export function shouldFireWarmOpenHaptic(
  previous: string | null | undefined,
  next: string,
  hasBeenActive: boolean,
): boolean {
  return hasBeenActive && previous === 'background' && next === 'active';
}
