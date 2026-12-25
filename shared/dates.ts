/** Calendar dates use device-local time, never a UTC ISO slice. */
export function localDate(date: Date = new Date()): string {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return `${date.getFullYear()}-${month < 10 ? '0' : ''}${month}-${day < 10 ? '0' : ''}${day}`;
}
/** A fresh formatter is needed here: cached Intl instances retain the
 * previous timezone. Call only on the existing calendar rollover/activation.
 * Some native runtimes do not expose a canonical IANA name. */
export function deviceCalendarTimeZone(): string {
  try { return new Intl.DateTimeFormat().resolvedOptions().timeZone || ''; }
  catch { return ''; }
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
  if (!Number.isInteger(days) || days > 3650000 || days < -3650000) {
    const date = parseLocalDate(value); date.setDate(date.getDate() + days); return localDate(date);
  }
  return formatDayNumber(calendarDayNumber(value) + days);
}
function formatDayNumber(dayNumber: number): string {
  const shifted = dayNumber + 719468;
  const era = Math.floor(shifted / 146097);
  const dayOfEra = shifted - era * 146097;
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365,
  );
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const monthPrime = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * monthPrime + 2) / 5) + 1;
  const month = monthPrime + (monthPrime < 10 ? 3 : -9);
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  return `${year}-${month < 10 ? '0' : ''}${month}-${day < 10 ? '0' : ''}${day}`;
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
// Intl captures the device timezone when a formatter is constructed.
// Format calendar-only labels using the date's local fields encoded as
// UTC, so a later timezone change cannot move an already chosen day.
export function localCalendarDateForIntl(date: Date): Date {
  const result = new Date(0);
  result.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
  result.setUTCHours(12, 0, 0, 0);
  return result;
}
const FORMAT_DATE_DEFAULT: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
const FORMAT_DATE_DEFAULT_UTC: Intl.DateTimeFormatOptions = { ...FORMAT_DATE_DEFAULT, timeZone: 'UTC' };
let formatDateFormatter: Intl.DateTimeFormat | null | undefined;
export function formatDate(value: string, options: Intl.DateTimeFormatOptions = FORMAT_DATE_DEFAULT): string {
  const date = parseLocalDate(value);
  if (options !== FORMAT_DATE_DEFAULT) return date.toLocaleDateString('en-US', options);
  if (formatDateFormatter === undefined) {
    try {
      formatDateFormatter = new Intl.DateTimeFormat('en-US', FORMAT_DATE_DEFAULT_UTC);
    } catch {
      formatDateFormatter = null;
    }
  }
  const calendar = localCalendarDateForIntl(date);
  return formatDateFormatter ? formatDateFormatter.format(calendar) : calendar.toLocaleDateString('en-US', FORMAT_DATE_DEFAULT_UTC);
}
export function weekDates(endDate: string = localDate()): string[] {
  const shifted = calendarDayNumber(endDate) - 6 + 719468;
  const era = Math.floor(shifted / 146097);
  const dayOfEra = shifted - era * 146097;
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365,
  );
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const monthPrime = Math.floor((5 * dayOfYear + 2) / 153);
  let day = dayOfYear - Math.floor((153 * monthPrime + 2) / 5) + 1;
  let month = monthPrime + (monthPrime < 10 ? 3 : -9);
  let year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  const dates = new Array<string>(7);
  for (let index = 0; index < 7; index += 1) {
    dates[index] = `${year}-${month < 10 ? '0' : ''}${month}-${day < 10 ? '0' : ''}${day}`;
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const daysInMonth = month === 2 ? (leap ? 29 : 28)
      : month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
    day += 1;
    if (day > daysInMonth) {
      day = 1;
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
  }
  return dates;
}

export type ChatDayLabelStyle = 'plain' | 'weekday';
const DAY_LABEL_CACHE_MAX = 128;
const dayLabelCache = new Map<number, string>();
const clockLabels = new Array<string | undefined>(1440);
const shortDayLabels = new Array<string | undefined>(372);

type LabelFormatKind = 'day' | 'weekday' | 'shortDay' | 'clock';
const LABEL_FORMAT_OPTIONS: Record<LabelFormatKind, Intl.DateTimeFormatOptions> = {
  day: { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' },
  weekday: { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' },
  shortDay: { day: 'numeric', month: 'short', timeZone: 'UTC' },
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
  const calendar = kind === 'clock' ? date : localCalendarDateForIntl(date);
  if (formatter) return formatter.format(calendar);
  return kind === 'clock'
    ? date.toLocaleTimeString([], LABEL_FORMAT_OPTIONS[kind])
    : calendar.toLocaleDateString([], LABEL_FORMAT_OPTIONS[kind]);
}

function clockLabel(date: Date): string {
  const minute = date.getHours() * 60 + date.getMinutes();
  let label = clockLabels[minute];
  if (label === undefined) {
    const hour = date.getHours();
    label = `${hour % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${hour >= 12 ? 'pm' : 'am'}`;
    clockLabels[minute] = label;
  }
  return label;
}

let cachedTodayInt = Number.NaN;
let cachedYesterdayInt = Number.NaN;

function todayAndYesterday(now: Date): number {
  const todayInt = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
  if (todayInt !== cachedTodayInt) {
    cachedTodayInt = todayInt;
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    cachedYesterdayInt = yesterday.getFullYear() * 10000 + (yesterday.getMonth() + 1) * 100 + yesterday.getDate();
  }
  return todayInt;
}

let lastDayInt = Number.NaN;
let lastDayStyle: ChatDayLabelStyle = 'plain';
let lastDayTodayInt = Number.NaN;
let lastDayLabel = '';

function absoluteDayLabel(date: Date, dateInt: number, style: ChatDayLabelStyle): string {
  const key = dateInt * 2 + (style === 'weekday' ? 1 : 0);
  const cached = dayLabelCache.get(key);
  if (cached !== undefined) return cached;
  const label = formatLabel(style === 'weekday' ? 'weekday' : 'day', date);
  dayLabelCache.set(key, label);
  while (dayLabelCache.size > DAY_LABEL_CACHE_MAX) {
    const oldest = dayLabelCache.keys().next().value;
    if (oldest === undefined) break;
    dayLabelCache.delete(oldest);
  }
  return label;
}

/** Full local calendar label (never Today/Yesterday), for a multi-day group. */
export function chatCalendarDateLabel(at: number, style: ChatDayLabelStyle = 'plain'): string {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const dateInt = date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
  return absoluteDayLabel(date, dateInt, style);
}

export function chatDayLabel(at: number, style: ChatDayLabelStyle = 'plain', now: Date = new Date()): string {
  if (!Number.isFinite(at)) return new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) {
    if (!Number.isFinite(now.getTime())) return 'Today';
    throw new RangeError('Expected a date in YYYY-MM-DD format.');
  }
  if (!Number.isFinite(now.getTime())) throw new RangeError('Expected a date in YYYY-MM-DD format.');
  const dateInt = date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
  const todayInt = todayAndYesterday(now);
  if (dateInt === lastDayInt && style === lastDayStyle && todayInt === lastDayTodayInt) return lastDayLabel;
  let label: string;
  if (dateInt === todayInt) label = 'Today';
  else if (dateInt === cachedYesterdayInt) label = 'Yesterday';
  else label = absoluteDayLabel(date, dateInt, style);
  lastDayInt = dateInt;
  lastDayStyle = style;
  lastDayTodayInt = todayInt;
  lastDayLabel = label;
  return label;
}

/** Time separators are chronological, independent of who sent the message. */
export function sameChatTimestampMinute(previous: number | null, next: number): boolean {
  return previous !== null && Number.isFinite(previous) && Number.isFinite(next)
    && Math.floor(previous / 60_000) === Math.floor(next / 60_000);
}

export function chatClockLabel(at: number): string {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  return clockLabel(date);
}

export function chatTimeLabel(at: number, now: Date = new Date()): string {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime()) || !Number.isFinite(now.getTime())) {
    return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
  }
  const month = date.getMonth();
  const day = date.getDate();
  const dateInt = date.getFullYear() * 10000 + (month + 1) * 100 + day;
  const todayInt = todayAndYesterday(now);
  if (dateInt === todayInt) return clockLabel(date);
  if (dateInt === cachedYesterdayInt) return 'Yesterday';
  const index = month * 31 + day - 1;
  let label = shortDayLabels[index];
  if (label === undefined) {
    label = formatLabel('shortDay', date);
    shortDayLabels[index] = label;
  }
  return label;
}
