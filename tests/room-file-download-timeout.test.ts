import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Result = { status: number; headers?: Record<string, string> } | null;
const state = vi.hoisted(() => {
  const files = new Map<string, Uint8Array>();
  const tasks: { uri: string; resolve: (value: Result) => void; reject: (error: Error) => void; cancel: ReturnType<typeof vi.fn> }[] = [];
  const createDownloadResumable = vi.fn((_url: string, uri: string) => {
    let resolve!: (value: Result) => void;
    let reject!: (error: Error) => void;
    const job = new Promise<Result>((ok, bad) => { resolve = ok; reject = bad; });
    const cancel = vi.fn(async () => undefined);
    tasks.push({ uri, resolve, reject, cancel });
    return { downloadAsync: () => job, cancelAsync: cancel };
  });
  const deleteAsync = vi.fn(async (uri: string) => { files.delete(uri); });
  return { files, tasks, createDownloadResumable, deleteAsync };
});

vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  createDownloadResumable: state.createDownloadResumable,
  deleteAsync: state.deleteAsync,
}));
vi.mock('expo-file-system', () => ({
  File: class {
    constructor(private uri: string) {}
    get size() { return state.files.get(this.uri)?.length ?? 0; }
    open() { return { readBytes: () => state.files.get(this.uri) ?? new Uint8Array(), close() {} }; }
  },
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.useFakeTimers();
  state.files.clear();
  state.tasks.length = 0;
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

async function nextTask(count: number) {
  await vi.waitFor(() => expect(state.tasks).toHaveLength(count));
  return state.tasks[count - 1]!;
}

it('timeout returns immediately despite failed cancellation; late native write is cleaned on settlement', async () => {
  const { downloadRoomFile } = await import('../src/lib/roomFileDownload');
  const run = downloadRoomFile('https://example.test/media', {}, 1000, 'timeout');
  const outcome = run.catch(error => error.message);
  const old = await nextTask(1);
  old.cancel.mockRejectedValueOnce(new Error('native cancel failed'));
  await vi.advanceTimersByTimeAsync(1000);
  expect(await outcome).toBe('timeout');
  expect(state.deleteAsync).toHaveBeenCalledWith(old.uri, { idempotent: true });
  state.files.set(old.uri, new Uint8Array([1, 2]));
  old.resolve({ status: 200 });
  await vi.waitFor(() => expect(state.files.has(old.uri)).toBe(false));
  expect(state.deleteAsync).toHaveBeenCalledTimes(2);
});

it('timeout does not wait for filesystem cleanup or late task; immediate retry has an independent URI', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(1);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const { downloadRoomFile } = await import('../src/lib/roomFileDownload');
  const oldRun = downloadRoomFile('https://example.test/media', {}, 1000, 'timeout');
  const outcome = oldRun.catch(error => error.message);
  const old = await nextTask(1);
  const pending = new Promise<void>(() => undefined);
  old.cancel.mockImplementationOnce(() => pending);
  state.deleteAsync.mockImplementationOnce(() => pending);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await outcome).toBe('timeout');

  const retryRun = downloadRoomFile('https://example.test/media', {}, 1000, 'timeout');
  const retry = await nextTask(2);
  expect(retry.uri).not.toBe(old.uri);
  state.files.set(retry.uri, new Uint8Array([7, 8, 9]));
  retry.resolve({ status: 200, headers: { 'content-type': 'image/jpeg' } });
  expect(await retryRun).toMatchObject({ fileUri: retry.uri, byteLength: 3, temporary: true });

  state.files.set(old.uri, new Uint8Array([1]));
  old.resolve({ status: 200 });
  await vi.waitFor(() => expect(state.files.has(old.uri)).toBe(false));
  expect(state.files.has(retry.uri)).toBe(true);
  expect(state.deleteAsync).not.toHaveBeenCalledWith(retry.uri, expect.anything());
});

it('late native rejection also cleans its partial file, even if cancel throws synchronously', async () => {
  const { downloadRoomFile } = await import('../src/lib/roomFileDownload');
  const run = downloadRoomFile('https://example.test/media', {}, 1000, 'timeout');
  const outcome = run.catch(error => error.message);
  const old = await nextTask(1);
  old.cancel.mockImplementationOnce(() => { throw new Error('gone'); });
  await vi.advanceTimersByTimeAsync(1000);
  expect(await outcome).toBe('timeout');
  state.files.set(old.uri, new Uint8Array([7]));
  old.reject(new Error('late write failed'));
  await vi.waitFor(() => expect(state.files.has(old.uri)).toBe(false));
  expect(state.deleteAsync).toHaveBeenCalledTimes(2);
});

it('normal settled failure cleans once, and successful active download retains its file', async () => {
  const { downloadRoomFile } = await import('../src/lib/roomFileDownload');
  const failure = downloadRoomFile('https://example.test/bad', {}, 1000, 'unavailable').catch(error => error.message);
  const bad = await nextTask(1);
  state.files.set(bad.uri, new Uint8Array([1]));
  bad.resolve({ status: 500 });
  expect(await failure).toBe('unavailable');
  expect(state.files.has(bad.uri)).toBe(false);
  expect(state.deleteAsync).toHaveBeenCalledTimes(1);

  const success = downloadRoomFile('https://example.test/ok', {}, 1000, 'unavailable');
  const good = await nextTask(2);
  state.files.set(good.uri, new Uint8Array([9, 9]));
  good.resolve({ status: 200, headers: { 'Content-Type': 'image/png' } });
  expect(await success).toMatchObject({ fileUri: good.uri, byteLength: 2, mimeType: 'image/png' });
  await vi.advanceTimersByTimeAsync(2000);
  expect(state.files.has(good.uri)).toBe(true);
  expect(good.cancel).not.toHaveBeenCalled();
  expect(state.deleteAsync).toHaveBeenCalledTimes(1);
});
