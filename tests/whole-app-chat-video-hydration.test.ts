import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { VideoUploadRecord } from '../shared/videoUpload';

const state = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  failRead: false,
  getItem: vi.fn(async (key: string) => {
    if (state.failRead) throw new Error('bridge failure');
    return state.storage.get(key) ?? null;
  }),
  setItem: vi.fn(async (key: string, value: string) => { state.storage.set(key, value); }),
  removeItem: vi.fn(async (key: string) => { state.storage.delete(key); }),
  copy: vi.fn(async (_source: string, id: string) => 'file:///room-queue/' + id + '.mp4'),
}));
vi.mock('react-native', () => ({Platform: {OS: 'android'}}));
vi.mock('expo-file-system', () => ({File: class {size = 1024;}, Paths: {}}));
vi.mock('@react-native-async-storage/async-storage', () => ({default: state}));
vi.mock('../src/lib/oracleAuth', () => ({CALORIE_API_URL:'https://example.test', oracleSessionToken: async () => 'token'}));
vi.mock('../src/lib/chatMediaCache', () => ({activeChatMediaCacheAccount: () => 'owner'}));
vi.mock('../src/lib/roomOfflineQueue', () => ({
  clearPendingMessageUnsends: async () => undefined,
  isPermanentPendingUnsendFailure: () => false,
  persistQueuedFile: state.copy,
  recordPendingMessageUnsends: async () => undefined,
  removeQueuedFile: async () => undefined,
}));

const key = 'reshape.videoUploads.owner.v1';
const older: VideoUploadRecord = {
  accountId:'owner', roomId:'room', clientMessageId:'prior', sourceUri:'file:///room-queue/prior.mp4',
  sourceBytes:1024, mimeType:'video/mp4', fileName:'prior.mp4', caption:'', durationMs:1000,
  quality:'best', state:'paused', pausedByUser:true, bytesUploaded:0, receivedParts:[], partCount:1,
  createdAt:1, updatedAt:1, attempts:0,
};
const input = {
  accountId:'owner', roomId:'room', clientMessageId:'next', fileUri:'file:///source.mp4',
  fileSize:1024, mimeType:'video/mp4', fileName:'next.mp4', caption:'', durationMs:1000,
};

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  state.storage.clear();
  state.storage.set(key, JSON.stringify([older]));
  state.failRead = false;
  vi.stubGlobal('fetch', vi.fn(async()=>{ throw new Error('mock network offline'); }));
});
afterEach(() => vi.unstubAllGlobals());

it('a failed video upload hydration is retryable and does not forget saved uploads', async () => {
  const queue = await import('../src/lib/videoUploadQueue');
  state.failRead = true;
  await queue.reconcileVideoUploads('owner');
  state.failRead = false;
  expect((await queue.loadVideoUploads('owner')).map(r=>r.clientMessageId)).toEqual(['prior']);
});

it('does not copy or enqueue a new video when storage cannot safely load prior uploads', async () => {
  const queue = await import('../src/lib/videoUploadQueue');
  state.failRead = true;
  await expect(queue.startVideoUpload(input)).rejects.toThrow(/saved video uploads/i);
  expect(state.copy).not.toHaveBeenCalled();
  expect(state.setItem).not.toHaveBeenCalled();
  expect(JSON.parse(state.storage.get(key)!)).toEqual([older]);
  state.failRead = false;
  expect((await queue.loadVideoUploads('owner')).map(r=>r.clientMessageId)).toEqual(['prior']);
});
