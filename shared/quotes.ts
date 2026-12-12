import { parseLocalDate } from './dates';

const BEGINNINGS = [
  'Small steps still move you forward.',
  'Progress can be quiet and still be real.',
  'A kind pace is a strong pace.',
  'Today only needs one good choice.',
  'Consistency grows one day at a time.',
  'Your effort counts even on slow days.',
  'A gentle restart is still a restart.',
  'You are learning your way forward.',
] as const;

const ENDINGS = [
  'Keep going at your pace.',
  'Be proud of showing up.',
  'Patience is part of the plan.',
  'No perfection needed here.',
  'Your future self is cheering.',
  'Rest is allowed too.',
  'Every day is a new page.',
  'Steady and kind wins.',
] as const;

export const DAILY_QUOTES: readonly string[] = BEGINNINGS.flatMap(beginning =>
  ENDINGS.map(ending => `${beginning} ${ending}`),
);

/** Same quote all day. It cycles through every quote before repeating. */
export function dailyQuote(date: string): string {
  parseLocalDate(date);
  const [year, month, day] = date.split('-').map(Number);
  const dayNumber = Date.UTC(year!, month! - 1, day!) / 86400000;
  const index = ((dayNumber % DAILY_QUOTES.length) + DAILY_QUOTES.length) % DAILY_QUOTES.length;
  return DAILY_QUOTES[index]!;
}
