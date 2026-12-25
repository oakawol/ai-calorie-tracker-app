import { beforeEach, expect, it, vi } from 'vitest';
import type { QueuedRoomEntry } from '../shared/roomChatLogic';

const state = vi.hoisted(() => ({
  data: new Map<string, string>(),
  getItem: vi.fn(async (key: string) => state.data.get(key) ?? null),
  setItem: vi.fn(async (key: string, value: string) => { state.data.set(key, value); }),
  multiRemove: vi.fn(async (keys: string[]) => { keys.forEach(key => state.data.delete(key)); }),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: state.getItem, setItem: state.setItem, multiRemove: state.multiRemove },
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  state.data.clear();
});
const note = (clientId: string): QueuedRoomEntry => ({
  clientId, roomId: 'room', kind: 'voice', text: '', createdAt: 1, attempts: 0,
  fileUri: 'file:///room-queue/' + clientId + '.m4a', mimeType: 'audio/m4a',
  fileName: 'voice.m4a', durationMs: 1000,
});

it('explicit owner clear finds uncommitted raw and copied files; normal load does not', async () => {
  const q = await import('../src/lib/roomOfflineQueue');
  const filesA = new Set(['raw-a', 'copied-a']);
  const filesB = new Set(['raw-b', 'copied-b']);
  const cleanupA = vi.fn(() => { filesA.clear(); });
  const cleanupB = vi.fn(() => { filesB.clear(); });
  q.registerStrictRoomQueueDraftCleanup('a', 'note-a', cleanupA);
  q.registerStrictRoomQueueDraftCleanup('b', 'note-b', cleanupB);
  expect(await q.loadRoomQueue('a')).toEqual([]);
  expect(cleanupA).not.toHaveBeenCalled();
  const clear = q.clearRoomQueueForAccount('a');
  expect(q.isQueueEntryCancelled(note('note-a'))).toBe(true);
  expect(q.isQueueEntryCancelled(note('note-b'))).toBe(false);
  await clear;
  expect(filesA.size).toBe(0);
  expect(filesB.size).toBe(2);
  expect(cleanupB).not.toHaveBeenCalled();
  await q.clearRoomQueueForAccount('a');
  expect(cleanupA).toHaveBeenCalledTimes(1);
  await q.clearRoomQueueForAccount('b');
  expect(filesB.size).toBe(0);
});

it('old unregister cannot remove a newer registration and repeated unregister is harmless', async () => {
  const q = await import('../src/lib/roomOfflineQueue');
  const old = vi.fn(), latest = vi.fn(), completed = vi.fn();
  const unregisterOld = q.registerStrictRoomQueueDraftCleanup('a', 'same', old);
  const unregisterLatest = q.registerStrictRoomQueueDraftCleanup('a', 'same', latest);
  const unregisterCompleted = q.registerStrictRoomQueueDraftCleanup('a', 'completed', completed);
  unregisterOld();
  unregisterOld();
  unregisterCompleted();
  unregisterCompleted();
  await q.clearRoomQueueForAccount('a');
  unregisterLatest();
  expect(old).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledTimes(1);
  expect(completed).not.toHaveBeenCalled();
  expect(q.isQueueEntryCancelled(note('completed'))).toBe(false);
});

it('stamps every owner draft before callbacks, waits for cleanup and tolerates failures', async () => {
  const q = await import('../src/lib/roomOfflineQueue');
  let release!: () => void;
  const delayed = new Promise<void>(r => { release = r; });
  const observed: boolean[] = [];
  q.registerStrictRoomQueueDraftCleanup('a', 'first', () => {
    observed.push(q.isQueueEntryCancelled(note('second')));
    throw new Error('sync cleanup error');
  });
  q.registerStrictRoomQueueDraftCleanup('a', 'second', async () => { throw new Error('async cleanup error'); });
  q.registerStrictRoomQueueDraftCleanup('a', 'third', () => delayed);
  let settled = false;
  const clear = q.clearRoomQueueForAccount('a').then(() => { settled = true; });
  expect(observed).toEqual([true]);
  expect(q.isQueueEntryCancelled(note('third'))).toBe(true);
  await Promise.resolve();
  expect(settled).toBe(false);
  release();
  await clear;
  expect(settled).toBe(true);
  expect(state.multiRemove).toHaveBeenCalledTimes(1);
});

it('late copy commit is blocked by synchronous cancellation even before clear storage settles', async () => {
  const q = await import('../src/lib/roomOfflineQueue');
  const cleanup = vi.fn();
  q.registerStrictRoomQueueDraftCleanup('a', 'pending', cleanup);
  const clear = q.clearRoomQueueForAccount('a');
  expect(q.isQueueEntryTerminal(note('pending'))).toBe(true);
  expect(await q.commitRoomQueueEntries('a', [note('pending')])).toBe('invalidated');
  await clear;
  expect(state.setItem).not.toHaveBeenCalled();
  expect(cleanup).toHaveBeenCalledTimes(1);
});
