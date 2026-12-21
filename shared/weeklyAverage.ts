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
