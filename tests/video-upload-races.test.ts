import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VideoUploadRecord } from '../shared/videoUpload';

const state = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  sessions: [] as string[],
  resolves: [] as (() => void)[],
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-file-system', () => ({ File: class { size=1024; }, Paths: {} }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async (key: string) => state.storage.get(key) ?? null,
    setItem: async (key: string, value: string) => { state.storage.set(key, value); },
    removeItem: async (key: string) => { state.storage.delete(key); } },
}));
vi.mock('../src/lib/oracleAuth', () => ({
  CALORIE_API_URL: 'https://example.test', oracleSessionToken: async () => 'token',
}));
vi.mock('../src/lib/chatMediaCache', () => ({ activeChatMediaCacheAccount: () => 'owner' }));
vi.mock('../src/lib/roomOfflineQueue', () => ({
  clearPendingMessageUnsends: async () => undefined,
  isPermanentPendingUnsendFailure: () => false, persistQueuedFile: async (_source: string, id: string) => 'file:///room-queue/' + id + '.mp4',
  recordPendingMessageUnsends: async () => undefined, removeQueuedFile: async () => undefined,
}));

const makeRecord = (id: string): VideoUploadRecord => ({
  accountId: 'owner', roomId: id, clientMessageId: id, sourceUri: 'file:///video.mp4',
  sourceBytes: 1024, mimeType: 'video/mp4', fileName: 'video.mp4', caption: '',
  durationMs: 1000, quality: 'best', state: 'preparing', pausedByUser: false,
  bytesUploaded: 0, receivedParts: [], partCount: 1, attempts: 0, createdAt: 1, updatedAt: 1,
});

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('bounded foreground video uploads', () => {
  it('starts only two sessions and retains pause when a session arrives late', async () => {
    vi.resetModules();
    const records = ['a', 'b', 'c'].map(makeRecord);
    state.storage.set('reshape.videoUploads.owner.v1', JSON.stringify(records));
    state.sessions.length = 0;
    state.resolves.length = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const id = url.split('/')[4]!;
      state.sessions.push(id);
      return new Promise<Response>(resolve => state.resolves.push(() => resolve(new Response(JSON.stringify({
        uploadId: id, partUrls: ['https://example.test/part'], receivedParts: [],
      }), { status: 201 }))));
    }));
    const queue = await import('../src/lib/videoUploadQueue');
    await queue.reconcileVideoUploads('owner');
    await vi.waitFor(() => expect(state.sessions).toHaveLength(2));
    await queue.pauseVideoUpload(records[0]!);
    state.resolves[0]!();
    await vi.waitFor(() => expect(state.sessions).toHaveLength(3));
    const live = await queue.loadVideoUploads('owner');
    expect(live.find(record => record.clientMessageId === 'a')).toMatchObject({
      state: 'paused', pausedByUser: true, uploadId: 'a',
    });
    await queue.pauseVideoUpload(records[1]!);
    await queue.pauseVideoUpload(records[2]!);
    state.resolves[1]!(); state.resolves[2]!();
    await vi.waitFor(async () => expect((await queue.loadVideoUploads('owner')).every(record => record.pausedByUser)).toBe(true));
  });
});

it('concurrent starts persist both queued records', async () => {
  vi.resetModules();
  state.storage.clear();
  // Hold upload requests so only the enqueue/metadata commit is exercised.
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
  const queue = await import('../src/lib/videoUploadQueue');
  await queue.loadVideoUploads('owner');
  const base = {accountId:'owner',roomId:'room',fileUri:'file:///source.mp4',fileSize:1024,mimeType:'video/mp4',fileName:'video.mp4',caption:'',durationMs:1000};
  await Promise.all([queue.startVideoUpload({...base,clientMessageId:'one'}),queue.startVideoUpload({...base,clientMessageId:'two'})]);
  expect((await queue.loadVideoUploads('owner')).map(m=>m.clientMessageId).sort()).toEqual(['one','two']);
  expect(JSON.parse(state.storage.get('reshape.videoUploads.owner.v1')!).map((m:VideoUploadRecord)=>m.clientMessageId).sort()).toEqual(['one','two']);
});
