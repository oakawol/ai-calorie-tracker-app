import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync('src/store.tsx', 'utf8');
const refresh = source.slice(source.indexOf('async function refreshDataInternal'), source.indexOf('async function syncHealthInternal'));
const js = ts.transpileModule(refresh, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
function setup() {
  let resolve!: (value: unknown) => void;
  const remote = new Promise(done => { resolve = done; });
  const diary = { profile: { weight: 75 }, appSettings: { dayCutoffHour: 0 } };
  const input = {
    diaryDateFor: () => '2026-12-21', todayRef: { current: '2026-12-21' }, dataRef: { current: diary },
    setSelectedDate: vi.fn(), setToday: vi.fn(), userRef: { current: { id: 'a' } }, revision: { current: 1 },
    authKind: { current: 'oracle' }, diaryBaseKnownRef: { current: true }, diaryUpdatedAtRef: { current: 10 },
    diaryRemoteExistsRef: { current: true }, diaryAncestorRef: { current: diary },
    accountSessionRef: { current: { owner: 'a', token: 'token' } },
    AsyncStorage: { getItem: vi.fn(async () => 'dirty') }, dirtyKey: () => 'dirty',
    oracleLoadDiary: vi.fn(() => remote), normalizeDiaryData: vi.fn(),
    mergeAndAdoptDiary: vi.fn(), adoptRemoteDiary: vi.fn(),
    setSyncStatus: vi.fn(), setError: vi.fn(), scheduleOracleSync: vi.fn(), syncHealthInternal: vi.fn(async () => {}),
  };
  const run = new Function(...Object.keys(input), js + ';return refreshDataInternal;')(...Object.values(input)) as () => Promise<void>;
  return { input, run, resolve, diary };
}

describe('refresh started before another diary save completes', () => {
  it.each([
    { updatedAt: 10, data: { profile: { weight: 70 } } },
    { updatedAt: null, data: null },
  ])('ignores stale cloud response %o, preserving newly saved record', async response => {
    const { input, run, resolve, diary } = setup();
    const pending = run();
    await vi.waitFor(() => expect(input.oracleLoadDiary).toHaveBeenCalled());
    input.diaryUpdatedAtRef.current = 20;
    input.diaryAncestorRef.current = diary;
    resolve(response);
    await pending;
    expect(input.diaryUpdatedAtRef.current).toBe(20);
    expect(input.diaryAncestorRef.current).toBe(diary);
    expect(input.dataRef.current).toBe(diary);
    expect(input.normalizeDiaryData).not.toHaveBeenCalled();
    expect(input.mergeAndAdoptDiary).not.toHaveBeenCalled();
    expect(input.adoptRemoteDiary).not.toHaveBeenCalled();
    expect(input.scheduleOracleSync).toHaveBeenCalledWith(diary, 0);
    expect(input.syncHealthInternal).toHaveBeenCalledWith(false);
  });
});
