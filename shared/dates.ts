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
