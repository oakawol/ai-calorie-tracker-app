import { validWaterMl } from './water';

interface WrappedLog {
  date: string;
  name: string;
  macros: { protein: number };
  waterMl?: number;
}

interface WaterLog { date: string; amountMl: number }
interface Weight { date: string; weight: number }

/** Weekly Wrapped is an on-demand story, not an above-fold dashboard task.
 * Its seven days are already known and the weights arrive date-sorted.
 * Preserve per-day water rounding, known zero and incomplete-day semantics. */
export function progressWrappedSummary(
  weekLogs: readonly WrappedLog[],
  waterLogs: readonly WaterLog[],
  sortedWeights: readonly Weight[],
  dates: readonly string[],
  today: string,
  loggedDays: number,
) {
  const byDate = new Map(dates.map(date => [date, { food: 0, logged: 0, hasFood: false, unknownFood: false, known: false }]));
  // A null-prototype map also correctly counts legitimate names such as
  // "constructor". Keep Object.keys order for the prior tie-break rule,
  // but don't allocate and sort entries for a single winner.
  const counts: Record<string, number> = Object.create(null);
  let totalProtein = 0;
  for (const log of weekLogs) {
    const name = log.name;
    counts[name] = (counts[name] ?? 0) + 1;
    totalProtein += log.macros.protein;
    const date = log.date;
    const day = byDate.get(date);
    if (!day || date > today) continue;
    day.hasFood = true;
    const amount = log.waterMl;
    if (validWaterMl(amount)) {
      day.food += amount;
      day.known = true;
    } else day.unknownFood = true;
  }
  for (const log of waterLogs) {
    const date = log.date;
    const day = byDate.get(date);
    if (!day || date > today) continue;
    const amount = log.amountMl;
    if (validWaterMl(amount)) {
      day.logged += amount;
      day.known = true;
    }
  }
  let topFood: string | undefined;
  let bestCount = 0;
  for (const name of Object.keys(counts)) {
    const count = counts[name]!;
    if (count > bestCount) { bestCount = count; topFood = name; }
  }
  let waterMl = 0;
  let hasKnown = false;
  let waterIsFloor = false;
  for (const date of dates) {
    const day = byDate.get(date)!;
    waterMl += Math.round(day.food + day.logged);
    hasKnown ||= day.known;
    if (date <= today && (day.unknownFood || (!day.hasFood && !day.known))) waterIsFloor = true;
  }
  let weightDeltaKg: number | null = null;
  const last = sortedWeights.at(-1);
  const weekStart = dates[0];
  if (last && weekStart && last.date >= weekStart) {
    // Only visit the recent dates, not all historic weight entries.
    let first = last;
    for (let i = sortedWeights.length - 2; i >= 0; i--) {
      const weight = sortedWeights[i]!;
      if (weight.date < weekStart) break;
      first = weight;
    }
    if (first.date !== last.date) weightDeltaKg = last.weight - first.weight;
  }
  return {
    avgProteinG: loggedDays ? totalProtein / loggedDays : null,
    weightDeltaKg,
    topFood,
    waterLitres: hasKnown ? waterMl / 1000 : null,
    waterIsFloor,
  };
}
