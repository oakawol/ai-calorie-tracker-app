import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { transpileModule, ScriptTarget } from 'typescript';
import { createActivationFlight, createActivationTracker } from '../shared/resumeWork';

const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
const store = readFileSync('src/store.tsx', 'utf8');
describe('foreground activation work', () => {
  it('runs only once for duplicate active signals but keeps real background and inactive permission returns', () => {
    const tracker = createActivationTracker('active');
    const signals = ['active', 'active', 'inactive', 'active', 'active', 'background', 'inactive', 'active', 'active'];
    expect(signals.filter(state => state === 'active')).toHaveLength(6);
    expect(signals.filter(state => tracker.observe(state))).toHaveLength(2);
    expect(tracker.epoch()).toBe(2);
    expect(createActivationTracker(null).observe('active')).toBe(true);
    expect(bridge).toContain('if (activation.observe(state))');
    expect(store).toContain('if (activation.observe(state)) { rollDate(); setForegroundTick');
    expect(bridge).toContain('if (capturedOwner) void flushRoomOfflineQueue(capturedOwner)');
    expect(bridge).toContain('void registerChatNotifications({ ask: false })');
  });
  it('joins equivalent overlapping reconnect work but allows a newer activation and retry after failure', async () => {
    const resolve: ((value: string) => void)[] = [];
    const reject: ((reason: Error) => void)[] = [];
    const query = vi.fn(() => new Promise<string>((done, fail) => { resolve.push(done); reject.push(fail); }));
    const run = createActivationFlight(query);
    const first = run(0);
    for (let i = 0; i < 20; i++) expect(run(0)).toBe(first);
    expect(query).toHaveBeenCalledTimes(1);
    const next = run(1);
    expect(query).toHaveBeenCalledTimes(2);
    resolve[0]!('old');
    expect(await first).toBe('old');
    expect(run(1)).toBe(next); // old settle cannot erase newer flight
    reject[1]!(new Error('offline'));
    await expect(next).rejects.toThrow('offline');
    const retry = run(1);
    expect(query).toHaveBeenCalledTimes(3);
    resolve[2]!('recovered');
    expect(await retry).toBe('recovered');
    const newAccountRun = createActivationFlight(query);
    const other = newAccountRun(1);
    expect(query).toHaveBeenCalledTimes(4);
    resolve[3]!('other account');
    expect(await other).toBe('other account');
  });
});
describe('widget resume snapshot', () => {
  it('scans a 10k-record diary once per dependency update, not per active event, and retries writes', () => {
    const component = readFileSync('client/WidgetSync.tsx', 'utf8');
    const snippet = component.slice(component.indexOf('  useEffect(() => {'), component.indexOf('\n\n  return null;'));
    const js = transpileModule(snippet, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;
    const ownerRef = { current: 'account-a' };
    const readyRef = { current: true };
    let localDiaryDate = '2026-12-24';
    const diaryDateFor = () => localDiaryDate;
    let visits = 0;
    const date = '2026-12-24';
    let n = { ready: true, profile: { onboardingCompleted: true }, todayDate: date, goals: {}, baseGoals: {}, appSettings: { dayCutoffHour: 0 }, logs: Array.from({ length: 10000 }, (_, i) => ({ id: i, get date() { visits++; return i % 100 === 0 ? date : '2026-12-23'; } })) };
    const microSummary = vi.fn(() => ({ fiberG: 1, rows: [] }));
    const build = vi.fn((input: unknown) => ({ input }));
    const nativeSync = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const clear = vi.fn();
    let listener: ((state: string) => void) | undefined;
    let cleanup: (() => void) | undefined;
    const AppState = { addEventListener: (_name: string, next: typeof listener) => { listener = next; return { remove: () => { listener = undefined; } }; } };
    const useEffect = (fn: () => (() => void) | undefined) => { cleanup?.(); cleanup = fn(); };
    const render = new Function('useEffect', 'n', 'mode', 'catalogueReady', 'microSummary', 'buildWidgetSnapshot', 'syncWidgetSnapshot', 'clearWidgetSnapshot', 'AppState', 'ownerRef', 'readyRef', 'currentOwner', 'diaryDateFor', js);
    render(useEffect, n, 'dark', false, microSummary, build, nativeSync, clear, AppState, ownerRef, readyRef, 'account-a', diaryDateFor);
    const visitsAfterInitial = visits;
    for (let i = 0; i < 20; i++) listener?.('active');
    expect(microSummary).toHaveBeenCalledTimes(1); // before: 21
    expect(build).toHaveBeenCalledTimes(1); // before: 21
    expect(visits).toBe(visitsAfterInitial); // before: 200k extra diary scan visits
    expect(nativeSync).toHaveBeenCalledTimes(21); // failed write/clear recovery still available
    expect(nativeSync.mock.calls[0]![0]).toBe(nativeSync.mock.calls[20]![0]);
    localDiaryDate = '2026-12-25';
    listener?.('active');
    expect(nativeSync).toHaveBeenCalledTimes(21); // date rolls before React commit: do not publish yesterday
    ownerRef.current = 'account-b';
    localDiaryDate = date;
    listener?.('active');
    expect(nativeSync).toHaveBeenCalledTimes(21); // stale owner listener cannot publish
    localDiaryDate = '2026-12-25';
    ownerRef.current = 'account-a';
    n = { ...n, todayDate: '2026-12-25' };
    render(useEffect, n, 'light', true, microSummary, build, nativeSync, clear, AppState, ownerRef, readyRef, 'account-a', diaryDateFor);
    expect(build).toHaveBeenCalledTimes(2);
    expect(nativeSync.mock.calls[21]![0]).not.toBe(nativeSync.mock.calls[20]![0]);
    expect(build.mock.calls[1]![0]).toMatchObject({ date: '2026-12-25', theme: 'light' });
    cleanup?.();
    expect(listener).toBeUndefined();
  });
});
