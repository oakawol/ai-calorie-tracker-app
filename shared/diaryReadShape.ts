const objectRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const arraySections = [
  'logs', 'weights', 'foodHistory', 'savedFoods', 'waterLogs', 'coachCheckins',
  'sleepLogs', 'routines', 'milestones', 'bodyLogs', 'biomarkers', 'progressPhotos',
] as const;

/**
 * Protect both local restore and remote adoption from corrupted
 * container shapes before migration fills legacy missing collections.
 * A missing optional collection is supported; a present malformed
 * one must not silently become an empty array that later syncs as a
 * real deletion. The original raw diary is preserved by the caller.
 */
export function readableDiaryContainers(input: unknown): boolean {
  if (!objectRecord(input) || !objectRecord(input.profile) || !objectRecord(input.goals)) return false;
  if (!Array.isArray(input.logs) || !Array.isArray(input.weights)) return false;
  if (!['calories', 'protein', 'carbs', 'fat'].every(key => {
    const value = (input.goals as Record<string, unknown>)[key];
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
  })) return false;
  // Absent/null fields from older builds use migration defaults. An
  // explicitly present but unreadable settings/completion container is
  // different: defaulting it would turn corruption into a synced edit.
  if (input.appSettings != null && !objectRecord(input.appSettings)) return false;
  if (input.completedDays != null && !Array.isArray(input.completedDays)) return false;
  if (input.completedDayStates != null && !Array.isArray(input.completedDayStates)) return false;
  for (const section of arraySections) {
    const rows = input[section];
    // Older builds may omit a section entirely or serialize it as null.
    if (rows === undefined || rows === null) continue;
    if (!Array.isArray(rows) || !rows.every(objectRecord)) return false;
    if (section === 'savedFoods' && rows.some(routine => !Array.isArray(routine.foods) || !routine.foods.every(objectRecord))) return false;
    if (section === 'routines' && rows.some(routine => !Array.isArray(routine.doneDates))) return false;
    if (section === 'milestones' && rows.some(milestone => !Array.isArray(milestone.comments))) return false;
  }
  return true;
}
