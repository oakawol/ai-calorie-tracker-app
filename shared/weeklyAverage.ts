/**
 * A weekly average with no logged days is unknown. Unknown stays
 * unknown in the report, in advice and in shared text. It is never
 * shown as zero.
 */
export function weeklyAverage(total: number, loggedDays: number): number | null {
  if (!Number.isFinite(total) || !Number.isFinite(loggedDays) || loggedDays <= 0) {
    return null;
  }
  return Math.round(total / loggedDays);
}

export function weeklyAverageLabel(value: number | null, unit: string): string {
  return value === null ? 'Unknown' : `${value.toLocaleString()} ${unit}`;
}

export function weeklyProteinAction(
  averageProtein: number | null,
  goalProtein: number,
): string {
  if (averageProtein === null) {
    return 'Add a protein food you enjoy with one meal while logging builds the picture.';
  }
  return averageProtein < goalProtein
    ? `Add about ${Math.max(10, goalProtein - averageProtein)} g protein a day with curd, paneer, eggs, dal or whey.`
    : 'Hold protein steady and push fiber toward goal with fruit, salad or beans.';
}

export function weeklyShareAverageLines(input: {
  averageCalories: number | null;
  goalCalories: number;
  averageProtein: number | null;
  goalProtein: number;
}): string[] {
  return [
    `Average calories ${weeklyAverageLabel(input.averageCalories, 'kcal')} vs goal ${input.goalCalories} kcal`,
    `Average protein ${weeklyAverageLabel(input.averageProtein, 'g')} vs goal ${input.goalProtein} g`,
  ];
}

/**
 * Shared weekly steps wording. A partial week only proves a floor.
 * The total stays exact only when every day was measured.
 */
export function weeklyShareStepsLine(input: {
  averageSteps: number | null;
  weeklySteps: number;
  measuredDays: number;
  totalDays: number;
  providerName: string;
}): string {
  if (input.averageSteps === null || input.measuredDays <= 0) {
    return `Steps unavailable without ${input.providerName}`;
  }
  const dayWord = input.measuredDays === 1 ? 'day' : 'days';
  const average = input.averageSteps.toLocaleString();
  const total = input.weeklySteps.toLocaleString();
  if (input.measuredDays < input.totalDays) {
    return `Average steps ${average} on measured days. Weekly steps at least ${total} across ${input.measuredDays} measured ${dayWord}.`;
  }
  return `Average steps ${average}. Weekly steps ${total} across ${input.measuredDays} measured ${dayWord}.`;
}

export type WeeklyTrendTone = 'green' | 'yellow' | 'coral';

export function weeklyTrendTone(ratio: number | null, atLeast = false): WeeklyTrendTone | null {
  if (ratio === null || !Number.isFinite(ratio) || ratio < 0) return null;
  if (atLeast) return ratio >= 0.85 ? 'green' : ratio >= 0.6 ? 'yellow' : 'coral';
  if (ratio >= 0.85 && ratio <= 1.15) return 'green';
  if (ratio >= 0.6 && ratio <= 1.35) return 'yellow';
  return 'coral';
}
