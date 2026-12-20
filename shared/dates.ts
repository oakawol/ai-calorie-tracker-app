/** Calendar dates use device-local time, never a UTC ISO slice. */
export function localDate(date: Date = new Date()): string {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return `${date.getFullYear()}-${month < 10 ? '0' : ''}${month}-${day < 10 ? '0' : ''}${day}`;
}
export function parseLocalDate(value: string): Date {
  if (value.length !== 10 || value.charCodeAt(4) !== 45 || value.charCodeAt(7) !== 45) {
    throw new RangeError('Expected a date in YYYY-MM-DD format.');
  }
  let year = 0;
  let month = 0;
  let day = 0;
  for (let index = 0; index < 4; index += 1) {
    const digit = value.charCodeAt(index) - 48;
    if (digit < 0 || digit > 9) throw new RangeError('Expected a date in YYYY-MM-DD format.');
    year = year * 10 + digit;
  }
  for (let index = 5; index < 7; index += 1) {
    const digit = value.charCodeAt(index) - 48;
    if (digit < 0 || digit > 9) throw new RangeError('Expected a date in YYYY-MM-DD format.');
    month = month * 10 + digit;
  }
  for (let index = 8; index < 10; index += 1) {
    const digit = value.charCodeAt(index) - 48;
    if (digit < 0 || digit > 9) throw new RangeError('Expected a date in YYYY-MM-DD format.');
    day = day * 10 + digit;
  }
  const result = new Date(year, month - 1, day, 12);
  if (result.getFullYear() !== year || result.getMonth() !== month - 1 || result.getDate() !== day) {
    throw new RangeError('Invalid calendar date.');
  }
  return result;
}
export function shiftDate(value: string, days: number): string {
  const date = parseLocalDate(value); date.setDate(date.getDate() + days); return localDate(date);
}
export function calendarDayNumber(value: string): number {
  if (value.length !== 10 || value.charCodeAt(4) !== 45 || value.charCodeAt(7) !== 45) {
    throw new RangeError('Expected a date in YYYY-MM-DD format.');
  }
  let year = 0;
  let month = 0;
  let day = 0;
  for (let index = 0; index < 4; index += 1) {
    const digit = value.charCodeAt(index) - 48;
    if (digit < 0 || digit > 9) throw new RangeError('Expected a date in YYYY-MM-DD format.');
    year = year * 10 + digit;
  }
  for (let index = 5; index < 7; index += 1) {
    const digit = value.charCodeAt(index) - 48;
    if (digit < 0 || digit > 9) throw new RangeError('Expected a date in YYYY-MM-DD format.');
    month = month * 10 + digit;
  }
  for (let index = 8; index < 10; index += 1) {
    const digit = value.charCodeAt(index) - 48;
    if (digit < 0 || digit > 9) throw new RangeError('Expected a date in YYYY-MM-DD format.');
    day = day * 10 + digit;
  }
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = month === 2 ? (leap ? 29 : 28)
    : month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
  if (year < 100 || month < 1 || month > 12 || day < 1 || day > daysInMonth) {
    throw new RangeError('Invalid calendar date.');
  }
  const shiftedYear = month <= 2 ? year - 1 : year;
  const era = Math.floor(shiftedYear / 400);
  const yearOfEra = shiftedYear - era * 400;
  const monthPrime = (month + 9) % 12;
  const dayOfYear = Math.floor((153 * monthPrime + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}
export function formatDate(value: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }): string {
  return parseLocalDate(value).toLocaleDateString('en-US', options);
}
export function weekDates(endDate: string = localDate()): string[] {
  const base = parseLocalDate(endDate);
  const baseDay = base.getDate();
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(base);
    date.setDate(baseDay + index - 6);
    return localDate(date);
  });
}

let lastTodayYear = Number.NaN;
let lastTodayMonth = Number.NaN;
let lastTodayDay = Number.NaN;
let lastTodayKey = '';

function todayKeyFor(now: Date): string {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  if (year === lastTodayYear && month === lastTodayMonth && day === lastTodayDay) return lastTodayKey;
  const key = localDate(now);
  if (Number.isFinite(year)) {
    lastTodayYear = year;
    lastTodayMonth = month;
    lastTodayDay = day;
    lastTodayKey = key;
  }
  return key;
}

// Chat day headings. Every message row used to build dates and run
// locale formatting again for the same calendar day. The label only
// depends on the local day, the style and which day is today, so that
// triple is the cache key. A new today makes a new key, so Today and
// Yesterday can never go stale across midnight.
export type ChatDayLabelStyle = 'plain' | 'weekday';
const DAY_LABEL_CACHE_MAX = 128;
const dayLabelCache = new Map<string, string>();

type LabelFormatKind = 'day' | 'weekday' | 'shortDay' | 'clock';
const LABEL_FORMAT_OPTIONS: Record<LabelFormatKind, Intl.DateTimeFormatOptions> = {
  day: { day: 'numeric', month: 'short', year: 'numeric' },
  weekday: { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' },
  shortDay: { day: 'numeric', month: 'short' },
  clock: { hour: 'numeric', minute: '2-digit' },
};
const labelFormatters = new Map<LabelFormatKind, Intl.DateTimeFormat | null>();

function formatLabel(kind: LabelFormatKind, date: Date): string {
  let formatter = labelFormatters.get(kind);
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat([], LABEL_FORMAT_OPTIONS[kind]);
    } catch {
      formatter = null;
    }
    labelFormatters.set(kind, formatter);
  }
  if (formatter) return formatter.format(date);
  return kind === 'clock'
    ? date.toLocaleTimeString([], LABEL_FORMAT_OPTIONS[kind])
    : date.toLocaleDateString([], LABEL_FORMAT_OPTIONS[kind]);
}

let yesterdayForKey = '';
let yesterdayKey = '';

function yesterdayKeyFor(todayKey: string): string {
  if (todayKey !== yesterdayForKey) {
    yesterdayForKey = todayKey;
    yesterdayKey = shiftDate(todayKey, -1);
  }
  return yesterdayKey;
}

export function chatDayLabel(at: number, style: ChatDayLabelStyle = 'plain', now: Date = new Date()): string {
  if (!Number.isFinite(at)) return new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const dayKey = localDate(new Date(at));
  const todayKey = todayKeyFor(now);
  const key = `${style}|${todayKey}|${dayKey}`;
  const cached = dayLabelCache.get(key);
  if (cached !== undefined) return cached;
  let label: string;
  if (dayKey === todayKey) label = 'Today';
  else if (dayKey === yesterdayKeyFor(todayKey)) label = 'Yesterday';
  else if (style === 'weekday') {
    label = formatLabel('weekday', parseLocalDate(dayKey));
  } else {
    label = formatLabel('day', parseLocalDate(dayKey));
  }
  dayLabelCache.set(key, label);
  while (dayLabelCache.size > DAY_LABEL_CACHE_MAX) {
    const oldest = dayLabelCache.keys().next().value;
    if (oldest === undefined) break;
    dayLabelCache.delete(oldest);
  }
  return label;
}

const TIME_LABEL_CACHE_MAX = 512;
interface TimeLabelEntry {
  todayKey: string;
  label: string;
}
const timeLabelCache = new Map<number, TimeLabelEntry>();

function timeLabelKey(at: number, date: Date, listLabel: boolean): number {
  return Math.floor(at / 60000) * 8192 + (date.getTimezoneOffset() + 2048) * 2 + (listLabel ? 1 : 0);
}

function rememberTimeLabel(key: number, todayKey: string, label: string): string {
  timeLabelCache.delete(key);
  timeLabelCache.set(key, { todayKey, label });
  while (timeLabelCache.size > TIME_LABEL_CACHE_MAX) {
    const oldest = timeLabelCache.keys().next().value;
    if (oldest === undefined) break;
    timeLabelCache.delete(oldest);
  }
  return label;
}

export function chatClockLabel(at: number): string {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const key = timeLabelKey(at, date, false);
  const cached = timeLabelCache.get(key);
  if (cached) return cached.label;
  return rememberTimeLabel(key, '', formatLabel('clock', date));
}

export function chatTimeLabel(at: number, now: Date = new Date()): string {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime()) || !Number.isFinite(now.getTime())) {
    return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
  }
  const todayKey = todayKeyFor(now);
  const key = timeLabelKey(at, date, true);
  const cached = timeLabelCache.get(key);
  if (cached && cached.todayKey === todayKey) return cached.label;
  const dayKey = localDate(date);
  let label: string;
  if (dayKey === todayKey) label = formatLabel('clock', date);
  else if (dayKey === yesterdayKeyFor(todayKey)) label = 'Yesterday';
  else label = formatLabel('shortDay', date);
  return rememberTimeLabel(key, todayKey, label);
}
