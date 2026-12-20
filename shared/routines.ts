import type { Routine } from './types';

export interface RoutineWeekScore {
  done: number;
  possible: number;
  perRoutine: { id: string; done: number; possible: number }[];
}

function validDate(value: string | undefined): value is string {
  return value !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function routineWeekScore(routines: readonly Routine[], days: readonly string[]): RoutineWeekScore {
  const sortedDays = [...new Set(days)].sort();
  const firstDay = sortedDays[0];
  const lastDay = sortedDays.at(-1);
  const perRoutine = routines.map(routine => {
    if (!firstDay || !lastDay) return { id: routine.id, done: 0, possible: 0 };
    const start = validDate(routine.createdDate) && routine.createdDate > firstDay ? routine.createdDate : firstDay;
    const eligible = sortedDays.filter(date => date >= start && date <= lastDay);
    const eligibleSet = new Set(eligible);
    const done = new Set(routine.doneDates.filter(date => eligibleSet.has(date))).size;
    return { id: routine.id, done, possible: eligible.length };
  });
  return {
    done: perRoutine.reduce((sum, item) => sum + item.done, 0),
    possible: perRoutine.reduce((sum, item) => sum + item.possible, 0),
    perRoutine,
  };
}
