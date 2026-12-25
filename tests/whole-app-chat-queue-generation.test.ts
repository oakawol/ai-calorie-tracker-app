import { beforeEach, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  data: new Map<string, string>(),
  getItem: vi.fn(async (key: string) => storage.data.get(key) ?? null),
  setItem: vi.fn(async (key: string, value: string) => { storage.data.set(key, value); }),
  multiRemove: vi.fn(async (keys: string[]) => { keys.forEach(key => storage.data.delete(key)); }),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({default: storage}));

beforeEach(() => {
  vi.resetModules();
  storage.data.clear();
  vi.clearAllMocks();
});
const row = (clientId: string) => ({
  clientId, roomId: 'shared-room', kind: 'text' as const, text: clientId,
  createdAt: 1, attempts: 0,
});

it('invalidates an ordinary queue read that completes after account deletion starts', async () => {
  const q = await import('../src/lib/roomOfflineQueue');
  await q.saveRoomQueue('owner', [row('secret')]);
  let release!: () => void, started!: () => void;
  const held = new Promise<void>(r => {release = r;});
  const reading = new Promise<void>(r => {started = r;});
  storage.getItem.mockImplementationOnce(async key => {
    const old = storage.data.get(key) ?? null;
    started();
    await held;
    return old;
  });
  const load = q.loadRoomQueue('owner');
  await reading;
  const clear = q.clearRoomQueueForAccount('owner');
  release();
  expect(await load).toEqual([]);
  await clear;
});

it('invalidates earlier queued reads even when they only start after clear intent', async () => {
  const q = await import('../src/lib/roomOfflineQueue');
  await q.saveRoomQueue('owner', [row('secret')]);
  await q.saveRoomQueue('other', [row('other')]);
  let release!: () => void, started!: () => void;
  const held = new Promise<void>(r => {release = r;});
  const reading = new Promise<void>(r => {started = r;});
  storage.getItem.mockImplementationOnce(async key => {
    started();
    await held;
    return storage.data.get(key) ?? null;
  });
  const blocker = q.loadRoomQueue('other');
  await reading;
  const load = q.loadRoomQueue('owner');
  const clear = q.clearRoomQueueForAccount('owner');
  release();
  expect((await blocker).map(r => r.clientId)).toEqual(['other']);
  expect(await load).toEqual([]);
  await clear;
  await q.saveRoomQueue('owner', [row('new')]);
  expect((await q.loadRoomQueue('owner')).map(r => r.clientId)).toEqual(['new']);
  expect((await q.loadRoomQueue('other')).map(r => r.clientId)).toEqual(['other']);
});
