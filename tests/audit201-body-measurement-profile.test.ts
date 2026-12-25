import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { diaryValuesEqual } from '../shared/diaryMerge';
import { parseLocalDate } from '../shared/dates';
const source = readFileSync('src/store.tsx', 'utf8');
const begin = source.indexOf('async addBodyLog(log)');
const end = source.indexOf('async addBiomarker', begin);
const js = ts.transpileModule('const actions = {' + source.slice(begin, end) + '};', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
function setup(bodyFatPct = 20) {
  let current = { profile: { bodyFatPct }, goals: { calories: 1800 }, bodyLogs: [] as { id: string; date: string; bodyFatPct?: number; waistCm?: number }[] };
  let release!: () => void;
  const pause = new Promise<void>(resolve => { release = resolve; });
  const goalsForProfilePatch = vi.fn((_current, profile) => ({ calories: profile.bodyFatPct * 100 }));
  const mutate = vi.fn(async change => { current = change(current); await pause; });
  const actions = new Function('parseLocalDate', 'mutate', 'id', 'diaryValuesEqual', 'goalsForProfilePatch', js + ';return actions;')(
    parseLocalDate, mutate, () => 'id', diaryValuesEqual, goalsForProfilePatch,
  );
  return {
    actions, release, goalsForProfilePatch, mutate, get: () => current,
    editProfileLater: (value: number) => { current = { ...current, profile: { bodyFatPct: value }, goals: { calories: value * 100 } }; },
  };
}
describe('body measurement and active profile are one saved transaction', () => {
  it('updates goals immediately and never overwrites a newer setting after storage finishes', async () => {
    const state = setup();
    const save = state.actions.addBodyLog({ date: '2026-12-25', bodyFatPct: 18 });
    expect(state.get()).toMatchObject({ profile: { bodyFatPct: 18 }, goals: { calories: 1800 }, bodyLogs: [{ bodyFatPct: 18 }] });
    expect(state.goalsForProfilePatch).toHaveBeenCalledTimes(1);
    state.editProfileLater(17);
    state.release(); await save;
    expect(state.get().profile.bodyFatPct).toBe(17);
    expect(state.mutate).toHaveBeenCalledTimes(1);
    const screen = readFileSync('client/screens/ProgressScreen.tsx', 'utf8');
    expect(screen.slice(screen.indexOf('void d.addBodyLog(entry)'), screen.indexOf('const ProgressPhotosCard'))).not.toContain('d.updateProfile');
  });
  it('same-day measurements merge without erasing previous fields, with an identity-preserving repeat', async () => {
    const state = setup();
    state.release();
    await state.actions.addBodyLog({ date: '2026-12-25', bodyFatPct: 18 });
    await state.actions.addBodyLog({ date: '2026-12-25', waistCm: 80 });
    const merged = state.get();
    expect(merged.bodyLogs).toEqual([{ id: 'id', date: '2026-12-25', bodyFatPct: 18, waistCm: 80 }]);
    expect(merged.profile.bodyFatPct).toBe(18);
    await state.actions.addBodyLog({ date: '2026-12-25', waistCm: 80 });
    expect(state.get()).toBe(merged);
    expect(state.goalsForProfilePatch).toHaveBeenCalledTimes(1);
  });
  it('a matching body log still updates the active profile if changed since that measurement', async () => {
    const state = setup();
    state.release();
    await state.actions.addBodyLog({ date: '2026-12-25', bodyFatPct: 18 });
    const bodyLogs = state.get().bodyLogs;
    state.editProfileLater(17);
    await state.actions.addBodyLog({ date: '2026-12-25', bodyFatPct: 18 });
    expect(state.get().bodyLogs).toBe(bodyLogs);
    expect(state.get().profile.bodyFatPct).toBe(18);
  });
  it('a circumference-only log does not overwrite the active body-fat value', async () => {
    const state = setup(21);
    const save = state.actions.addBodyLog({ date: '2026-12-25', waistCm: 80 });
    state.release(); await save;
    expect(state.get()).toMatchObject({ profile: { bodyFatPct: 21 }, bodyLogs: [{ waistCm: 80 }] });
    expect(state.goalsForProfilePatch).not.toHaveBeenCalled();
  });
});
