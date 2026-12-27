export const validWaterMl = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value) && value >= 0;

export function waterIsFloor(entries: readonly { waterMl?: number }[]): boolean {
  return entries.some(entry => !validWaterMl(entry.waterMl));
}

/**
 * Known water evidence inside the given dates.
 * A valid zero is known and never reads as unknown.
 * Floor handling stays with weeklyWaterIsFloor.
 */
export function hasKnownWater(
  waterLogs: readonly { date: string; amountMl: number }[],
  entries: readonly { date: string; waterMl?: number }[],
  dates: readonly string[],
): boolean {
  return waterLogs.some(log => dates.includes(log.date) && validWaterMl(log.amountMl))
    || entries.some(entry => dates.includes(entry.date) && validWaterMl(entry.waterMl));
}

export function waterDayIsKnown(
  waterLogs: readonly { date: string; amountMl: number }[],
  entries: readonly { waterMl?: number }[],
  date: string,
): boolean {
  return waterLogs.some(log => log.date === date && validWaterMl(log.amountMl))
    || (entries.length > 0 && entries.every(entry => validWaterMl(entry.waterMl)));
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
  let withoutFood: Set<string> | undefined;
  for (const date of input.dates) {
    if (date > input.today) continue;
    const entries = input.entriesByDate.get(date) ?? [];
    if (waterIsFloor(entries)) return true;
    // Every food on this date has known water (including zero). Only
    // empty dates need an independent hydration record.
    if (!entries.length) (withoutFood ??= new Set()).add(date);
  }
  if (!withoutFood) return false;
  for (const log of input.waterLogs) {
    const date = log.date;
    if (withoutFood.has(date) && validWaterMl(log.amountMl)) {
      withoutFood.delete(date);
      if (!withoutFood.size) return false;
    }
  }
  return true;
}
