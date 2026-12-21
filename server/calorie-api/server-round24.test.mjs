import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWeeklyReport } from './report.mjs';

const range = { start: '2026-12-07', end: '2026-12-13' };
const reportWith = logs => buildWeeklyReport({
  profile: { displayName: 'Test', age: 30, sex: 'male', weight: 70, height: 175 },
  goals: { calories: 2000, protein: 100 },
  logs,
}, range);
const log = patch => ({
  date: '2026-12-08',
  name: 'Whole Milk',
  serving: '2 pieces whole milk',
  macros: { calories: 100, protein: 5, carbs: 10, fat: 3 },
  ...patch,
});
const row = (report, key) => report.microRows.find(item => item.key === key);

test('weekly unknown piece weight stays unknown with empty coverage', () => {
  // No known piece weight for milk, so the weekly report must not
  // fall back to a full catalogue serving of whole milk.
  const report = reportWith([log({})]);
  assert.equal(report.microMatched, 0);
  assert.equal(row(report, 'calcium_mg').known, false);
  assert.equal(row(report, 'calcium_mg').coveragePct, 0);
  assert.equal(row(report, 'fiber_g').known, false);
  assert.equal(report.microCoveragePct, 0);

  // Number word quantities read the same way.
  const words = reportWith([log({ serving: 'two pieces whole milk' })]);
  assert.equal(words.microMatched, 0);
  assert.equal(row(words, 'calcium_mg').coveragePct, 0);

  // Stored exact values still count. Only the invented part is gone.
  const stored = reportWith([log({ fiber: 5 })]);
  assert.equal(row(stored, 'fiber_g').known, true);
  assert.equal(row(stored, 'fiber_g').coveragePct, 100);
  assert.equal(row(stored, 'calcium_mg').known, false);
});

test('weekly known part with an unknown weight part is a floor, never full coverage', () => {
  const mixed = reportWith([log({
    name: 'Banana and milk',
    serving: '100 g banana, 2 pieces milk',
  })]);
  assert.equal(mixed.microMatched, 1);
  assert.equal(row(mixed, 'fiber_g').known, true);
  assert.ok(row(mixed, 'fiber_g').coveragePct < 100, 'partial coverage stays partial');
  assert.ok(row(mixed, 'fiber_g').value > 0);

  const knownOnly = reportWith([log({
    name: 'Banana',
    serving: '100 g banana',
  })]);
  assert.equal(row(knownOnly, 'fiber_g').coveragePct, 100);

  // A serving phrase keeps the catalogue serving, like the app.
  const serving = reportWith([log({ serving: '1 serving whole milk' })]);
  assert.equal(serving.microMatched, 1);
  assert.equal(row(serving, 'calcium_mg').known, true);
});
