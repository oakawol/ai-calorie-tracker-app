import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { localDate } from '../shared/dates';
import { diaryDateFor } from '../shared/appSettingsLogic';

const source = readFileSync('src/store.tsx', 'utf8');
const date = '2026-12-21';
const previousDate = '2026-12-20';
function executeDateUpdate(snippet: string, selected: string) {
  const updates: ((current: string) => string)[] = [];
  const todayRef = { current: previousDate };
  let displayed = previousDate;
  new Function('todayRef', 'setSelectedDate', 'setToday', 'next', 'diaryToday', snippet)(
    todayRef,
    (fn: (current: string) => string) => updates.push(fn), // React transition batches updater
    (value: string) => { displayed = value; },
    date, date,
  );
  expect(todayRef.current).toBe(date);
  expect(displayed).toBe(date);
  return updates.reduce((value, update) => update(value), selected);
}
function block(start: number) {
  const end = source.indexOf('setToday(', start);
  return source.slice(start, source.indexOf('}', end) + 1);
}
describe('diary date rollover with batched React state updates', () => {
  it.each([
    ['timer/foreground', block(source.indexOf('if (next !== todayRef.current)', source.indexOf('const rollDate =')))],
    ['cutoff change', block(source.indexOf('if (next !== todayRef.current)', source.indexOf('setSoundSettings(data.appSettings.soundEffects')))],
    ['manual refresh', (() => {
      const start = source.indexOf('const previousToday = todayRef.current', source.indexOf('async function refreshDataInternal'));
      return block(start);
    })()],
  ])('%s follows yesterday only when the user had selected today', (_name, body) => {
    expect(executeDateUpdate(body!, previousDate)).toBe(date);
    expect(executeDateUpdate(body!, '2026-12-18')).toBe('2026-12-18');
  });
  it('uses a diary day rather than the calendar day before the configured cutoff', () => {
    const beforeCutoff = new Date(2026, 11, 21, 3, 59);
    expect(localDate(beforeCutoff)).toBe(date);
    expect(diaryDateFor(beforeCutoff, 4)).toBe(previousDate);
  });
});
