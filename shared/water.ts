const validWaterMl = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value) && value >= 0;

export function waterIsFloor(entries: readonly { waterMl?: number }[]): boolean {
  return entries.some(entry => !validWaterMl(entry.waterMl));
}

/**
 * Weekly water is a floor when any day up to today has no known water
 * evidence, or any logged food has unknown water. A day with no water
 * log and no food is unknown, not a true zero. Future days are ignored.
 */
export function weeklyWaterIsFloor(input: {
  dates: readonly string[];
  today: string;
  waterLogs: readonly { date: string; amountMl: number }[];
  entriesByDate: ReadonlyMap<string, readonly { waterMl?: number }[]>;
}): boolean {
  for (const date of input.dates) {
    if (date > input.today) continue;
    const entries = input.entriesByDate.get(date) ?? [];
    if (waterIsFloor(entries)) return true;
    const hasWaterLog = input.waterLogs.some(
      log => log.date === date && validWaterMl(log.amountMl),
    );
    const hasKnownFoodWater = entries.length > 0
      && entries.every(entry => validWaterMl(entry.waterMl));
    if (!hasWaterLog && !hasKnownFoodWater) return true;
  }
  return false;
}
