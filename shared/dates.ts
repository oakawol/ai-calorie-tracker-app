/** Calendar dates use device-local time, never a UTC ISO slice. */
export function localDate(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function parseLocalDate(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new RangeError('Expected a date in YYYY-MM-DD format.');
  const year = Number(match[1]); const month = Number(match[2]); const day = Number(match[3]);
  const result = new Date(year, month - 1, day, 12);
  if (result.getFullYear() !== year || result.getMonth() !== month - 1 || result.getDate() !== day) {
    throw new RangeError('Invalid calendar date.');
  }
  return result;
}
export function shiftDate(value: string, days: number): string {
  const date = parseLocalDate(value); date.setDate(date.getDate() + days); return localDate(date);
}
export function formatDate(value: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }): string {
  return parseLocalDate(value).toLocaleDateString('en-US', options);
}
export function weekDates(endDate: string = localDate()): string[] {
  return Array.from({ length: 7 }, (_, index) => shiftDate(endDate, index - 6));
}

// Chat day headings. Every message row used to build dates and run
// locale formatting again for the same calendar day. The label only
// depends on the local day, the style and which day is today, so that
// triple is the cache key. A new today makes a new key, so Today and
// Yesterday can never go stale across midnight.
export type ChatDayLabelStyle = 'plain' | 'weekday';
const DAY_LABEL_CACHE_MAX = 128;
const dayLabelCache = new Map<string, string>();

export function chatDayLabel(at: number, style: ChatDayLabelStyle = 'plain', now: Date = new Date()): string {
  if (!Number.isFinite(at)) return new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const dayKey = localDate(new Date(at));
  const todayKey = localDate(now);
  const key = `${style}|${todayKey}|${dayKey}`;
  const cached = dayLabelCache.get(key);
  if (cached !== undefined) {
    dayLabelCache.delete(key);
    dayLabelCache.set(key, cached);
    return cached;
  }
  let label: string;
  if (dayKey === todayKey) label = 'Today';
  else if (dayKey === shiftDate(todayKey, -1)) label = 'Yesterday';
  else if (style === 'weekday') {
    label = parseLocalDate(dayKey).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  } else {
    label = parseLocalDate(dayKey).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  }
  dayLabelCache.set(key, label);
  while (dayLabelCache.size > DAY_LABEL_CACHE_MAX) {
    const oldest = dayLabelCache.keys().next().value;
    if (oldest === undefined) break;
    dayLabelCache.delete(oldest);
  }
  return label;
}
