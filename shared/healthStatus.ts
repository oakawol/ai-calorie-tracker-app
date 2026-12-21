export interface HealthPermissionState {
  /** True when some allowed part works and some part is missing. */
  partial: boolean;
  /** Plain English names of missing parts. */
  missing: string[];
  /** Plain English names of allowed parts. Android only. */
  allowed?: string[];
  message: string;
}

const listWords = (words: string[]): string =>
  words.length <= 1 ? words[0] ?? ''
    : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

/**
 * Android partial permission in plain words. Any allowed part
 * can sync on its own. Steps reading off does not block weight,
 * sleep, active calories or saving. Every missing part is named,
 * so Connected never hides a half allowed setup.
 */
export function healthConnectPermissionState(
  granted: readonly { accessType: string; recordType: string }[],
): HealthPermissionState {
  const has = (accessType: string, recordType: string) =>
    granted.some(item => item.accessType === accessType && item.recordType === recordType);
  const parts: [boolean, string][] = [
    [has('read', 'Steps'), 'steps reading'],
    [has('read', 'Distance'), 'distance reading'],
    [has('read', 'ExerciseSession'), 'exercise session reading'],
    [has('read', 'ActiveCaloriesBurned'), 'active calorie reading'],
    [has('read', 'Weight'), 'weight reading'],
    [has('read', 'SleepSession'), 'sleep reading'],
    [has('write', 'Nutrition'), 'meal saving'],
    [has('write', 'Weight'), 'weight saving'],
  ];
  const missing = parts.filter(([ok]) => !ok).map(([, label]) => label);
  const allowed = parts.filter(([ok]) => ok).map(([, label]) => label);
  if (!missing.length) {
    return {
      partial: false,
      missing,
      allowed,
      message: 'Health Connect is connected. Steps, distance, exercise sessions, active calories, weight and recovery sync automatically when the app opens or returns to the foreground.',
    };
  }
  return {
    partial: allowed.length > 0,
    missing,
    allowed,
    message: allowed.length
      ? `Health Connect is partly connected. Missing: ${listWords(missing)}. Allowed parts still sync. Open Manage permissions to allow the rest.`
      : 'Health Connect permissions are off. Open Manage permissions to allow steps, weight, sleep or saving.',
  };
}

/**
 * Apple Health partial write permission in plain words. Apple
 * hides read denials, so only write parts are named here and
 * the message says read access cannot be checked.
 */
export function appleHealthWriteState(
  missingLabels: readonly string[],
): HealthPermissionState {
  const missing = [...new Set(missingLabels)];
  if (!missing.length) {
    return {
      partial: false,
      missing,
      message: 'Apple Health sync is enabled. Meal and weight saving are allowed. Apple does not show read choices to the app, so missing readings can also mean read access was declined.',
    };
  }
  return {
    partial: true,
    missing,
    message: `Apple Health is partly connected. Missing: ${listWords(missing)}. Allowed parts still sync. Tap Review permissions to allow the rest. Apple does not show read choices to the app.`,
  };
}
