import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  VIDEO_UPLOAD_SOURCE_MAX_BYTES,
  parseVideoUploadRecords,
  videoUploadPartCount,
  type VideoUploadRecord,
} from '../../shared/videoUpload';
import { CALORIE_API_URL, oracleSessionToken } from './oracleAuth';
import { persistQueuedFile, removeQueuedFile } from './roomOfflineQueue';
import { hasBackgroundVideoUploadNative } from '../services/appVersion';

export type { VideoUploadRecord };

type Listener = (records: VideoUploadRecord[]) => void;
type NativeTask = {
  id: string;
  state?: string;
  metadata?: Record<string, unknown>;
  begin: (callback: (event: Record<string, unknown>) => void) => NativeTask;
  progress: (callback: (event: Record<string, unknown>) => void) => NativeTask;
  done: (callback: (event: Record<string, unknown>) => void) => NativeTask;
  error: (callback: (event: Record<string, unknown>) => void) => NativeTask;
  start: () => void;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  stop: () => Promise<void>;
};
type NativeModule = {
  completeHandler: (id: string) => void;
  createUploadTask: (options: Record<string, unknown>) => NativeTask;
  getExistingUploadTasks: () => Promise<NativeTask[]>;
  setConfig: (options: Record<string, unknown>) => void;
};

const listeners = new Set<Listener>();
const recordsByAccount = new Map<string, VideoUploadRecord[]>();
const tasks = new Map<string, NativeTask>();
const boundTaskIds = new Set<string>();
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
let nativeModulePromise: Promise<NativeModule> | null = null;
let reconciling: Promise<void> | null = null;

function storageKey(accountId: string): string {
  return `reshape.videoUploads.${accountId || 'guest'}.v1`;
}

function emit(accountId: string): void {
  const records = [...(recordsByAccount.get(accountId) ?? [])];
  listeners.forEach(listener => listener(records));
}

const persistChains = new Map<string, Promise<void>>();
async function persist(accountId: string): Promise<void> {
  const prev = persistChains.get(accountId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(async () => {
    const records = recordsByAccount.get(accountId) ?? [];
    await AsyncStorage.setItem(storageKey(accountId), JSON.stringify(records.slice(-20))).catch(() => undefined);
  });
  persistChains.set(accountId, next);
  emit(accountId);
  await next;
}

export function subscribeVideoUploads(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function loadVideoUploads(accountId: string): Promise<VideoUploadRecord[]> {
  if (!recordsByAccount.has(accountId)) {
    const records = parseVideoUploadRecords(await AsyncStorage.getItem(storageKey(accountId)).catch(() => null))
      .filter(record => record.accountId === accountId && record.state !== 'cancelled');
    recordsByAccount.set(accountId, records);
  }
  const records = [...(recordsByAccount.get(accountId) ?? [])];
  emit(accountId);
  return records;
}

async function updateRecord(
  accountId: string,
  clientMessageId: string,
  patch: Partial<VideoUploadRecord>,
): Promise<VideoUploadRecord | null> {
  const records = recordsByAccount.get(accountId) ?? await loadVideoUploads(accountId);
  const index = records.findIndex(record => record.clientMessageId === clientMessageId);
  if (index < 0) return null;
  const next = { ...records[index]!, ...patch, updatedAt: Date.now() };
  records[index] = next;
  recordsByAccount.set(accountId, records);
  await persist(accountId);
  return next;
}

async function removeRecord(accountId: string, clientMessageId: string): Promise<void> {
  const records = recordsByAccount.get(accountId) ?? await loadVideoUploads(accountId);
  recordsByAccount.set(accountId, records.filter(record => record.clientMessageId !== clientMessageId));
  await persist(accountId);
}

async function nativeModule(): Promise<NativeModule> {
  if (!hasBackgroundVideoUploadNative()) {
    throw new Error('Install the fresh Oakawol Tracker app to send videos with background upload.');
  }
  if (!nativeModulePromise) {
    nativeModulePromise = import('@kesha-antonov/react-native-background-downloader')
      .then(module => {
        const native = module as unknown as NativeModule;
        native.setConfig({
          progressInterval: 1000,
          progressMinBytes: 262144,
          maxParallelDownloads: 4,
          allowsCellularAccess: true,
          showNotificationsEnabled: true,
          isLogsEnabled: false,
          notificationsGrouping: {
            enabled: false,
            texts: {
              downloadTitle: 'Video upload',
              downloadStarting: 'Starting video upload',
              downloadProgress: 'Uploading video {progress}%',
              downloadPaused: 'Video upload paused',
              downloadFinished: 'Video uploaded',
              downloadCancel: 'Cancel',
            },
          },
        });
        return native;
      });
  }
  return nativeModulePromise;
}

async function api(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  const token = await oracleSessionToken();
  if (!token) throw new Error('Sign in again.');
  let response: Response;
  try {
    response = await fetch(`${CALORIE_API_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers as Record<string, string> | undefined),
      },
    });
  } catch {
    throw new Error('Your video upload will resume automatically when internet returns.');
  }
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const error = new Error(typeof body.error === 'string' ? body.error : 'Video upload could not continue.') as Error & {
      status?: number;
      receivedParts?: number[];
    };
    error.status = response.status;
    error.receivedParts = Array.isArray(body.receivedParts) ? body.receivedParts as number[] : undefined;
    throw error;
  }
  return body;
}

async function createSession(record: VideoUploadRecord): Promise<{ uploadId: string; partUrls: string[]; receivedParts: number[] }> {
  const body = await api(`/rooms/${record.roomId}/messages/video-uploads`, {
    method: 'POST',
    body: JSON.stringify({
      clientMessageId: record.clientMessageId,
      totalBytes: record.sourceBytes,
      durationMs: record.durationMs,
      mimeType: record.mimeType,
      fileName: record.fileName,
      caption: record.caption,
      replyTo: record.replyTo,
      filter: record.filter,
      filterIntensity: record.filterIntensity,
      lensStash: record.lensStash,
      quality: record.quality,
    }),
  });
  if (body.state === 'complete' && body.message) {
    const message = body.message as { id?: string };
    await finishRecord(record, message.id);
    throw new Error('already_complete');
  }
  const partUrls = Array.isArray(body.partUrls) ? body.partUrls.filter((url): url is string => typeof url === 'string') : [];
  if (typeof body.uploadId !== 'string' || partUrls.length !== record.partCount) {
    throw new Error('Video upload could not start. It will retry automatically.');
  }
  return {
    uploadId: body.uploadId,
    partUrls,
    receivedParts: Array.isArray(body.receivedParts) ? body.receivedParts as number[] : [],
  };
}

async function finishRecord(record: VideoUploadRecord, messageId?: string): Promise<void> {
  const retry = retryTimers.get(record.clientMessageId);
  if (retry) { clearTimeout(retry); retryTimers.delete(record.clientMessageId); }
  await updateRecord(record.accountId, record.clientMessageId, {
    state: 'done',
    bytesUploaded: record.sourceBytes,
    messageId,
    error: undefined,
  });
  await removeQueuedFile(record.sourceUri);
  setTimeout(() => { void removeRecord(record.accountId, record.clientMessageId); }, 1500);
}

async function completeOnServer(record: VideoUploadRecord): Promise<void> {
  if (!record.uploadId) throw new Error('Video upload session is missing.');
  await updateRecord(record.accountId, record.clientMessageId, {
    state: 'processing',
    bytesUploaded: record.sourceBytes,
    error: undefined,
  });
  try {
    const body = await api(`/rooms/${record.roomId}/video-uploads/${record.uploadId}/complete`, {
      method: 'POST',
      body: '{}',
    });
    const message = body.message as { id?: string } | undefined;
    await finishRecord(record, message?.id);
  } catch (error) {
    const receivedParts = (error as { receivedParts?: number[] })?.receivedParts;
    if (receivedParts && record.attempts < 5) {
      const nextAttempts = record.attempts + 1;
      await updateRecord(record.accountId, record.clientMessageId, {
        state: 'uploading',
        receivedParts,
        attempts: nextAttempts,
        bytesUploaded: Math.min(record.sourceBytes, receivedParts.length * 8 * 1024 * 1024),
      });
      await startNativeTask({ ...record, receivedParts, attempts: nextAttempts, state: 'uploading' });
      return;
    }
    throw error;
  }
}

function scheduleRetry(record: VideoUploadRecord): void {
  if (record.pausedByUser || record.state === 'done' || record.state === 'cancelled') return;
  const existing = retryTimers.get(record.clientMessageId);
  if (existing) clearTimeout(existing);
  const delay = Math.min(60000, 5000 * 2 ** Math.min(4, record.attempts));
  retryTimers.set(record.clientMessageId, setTimeout(() => {
    retryTimers.delete(record.clientMessageId);
    void reconcileVideoUploads(record.accountId);
  }, delay));
}

function bindTask(record: VideoUploadRecord, task: NativeTask): void {
  tasks.set(record.clientMessageId, task);
  if (boundTaskIds.has(record.clientMessageId)) return;
  boundTaskIds.add(record.clientMessageId);
  let lastSavedAt = 0;
  task
    .begin(() => {
      void updateRecord(record.accountId, record.clientMessageId, { state: 'uploading', error: undefined });
    })
    .progress(event => {
      const bytesUploaded = Math.min(record.sourceBytes, Math.max(0, Number(event.bytesUploaded || 0)));
      const list = recordsByAccount.get(record.accountId);
      if (!list) return;
      const index = list.findIndex(item => item.clientMessageId === record.clientMessageId);
      if (index < 0) return;
      const current = list[index];
      if (!current || current.pausedByUser) return;
      const updated: VideoUploadRecord = {
        ...current,
        bytesUploaded: Math.max(current.bytesUploaded, bytesUploaded),
        state: 'uploading',
        updatedAt: Date.now(),
      };
      recordsByAccount.set(record.accountId, list.map((item, i) => i === index ? updated : item));
      emit(record.accountId);
      if (Date.now() - lastSavedAt > 3000) {
        lastSavedAt = Date.now();
        void persist(record.accountId);
      }
    })
    .done(async () => {
      const native = await nativeModule().catch(() => null);
      const current = recordsByAccount.get(record.accountId)?.find(item => item.clientMessageId === record.clientMessageId) ?? record;
      try {
        await completeOnServer(current);
      } catch (error) {
        const next = await updateRecord(record.accountId, record.clientMessageId, {
          state: 'failed',
          attempts: current.attempts + 1,
          error: error instanceof Error ? error.message : 'Video upload will resume automatically.',
        });
        if (next) scheduleRetry(next);
      } finally {
        if (tasks.get(record.clientMessageId) === task) {
          native?.completeHandler(record.clientMessageId);
          boundTaskIds.delete(record.clientMessageId);
          tasks.delete(record.clientMessageId);
        }
      }
    })
    .error(async event => {
      const native = await nativeModule().catch(() => null);
      const current = recordsByAccount.get(record.accountId)?.find(item => item.clientMessageId === record.clientMessageId) ?? record;
      if (!current.pausedByUser && current.state !== 'cancelled') {
        const next = await updateRecord(record.accountId, record.clientMessageId, {
          state: 'failed',
          attempts: current.attempts + 1,
          error: 'Video upload will resume automatically.',
        });
        if (next) scheduleRetry(next);
      }
      if (tasks.get(record.clientMessageId) === task) {
        native?.completeHandler(record.clientMessageId);
        boundTaskIds.delete(record.clientMessageId);
        tasks.delete(record.clientMessageId);
      }
    });
}

async function startNativeTask(record: VideoUploadRecord): Promise<void> {
  const native = await nativeModule();
  const session = await createSession(record);
  const current = await updateRecord(record.accountId, record.clientMessageId, {
    uploadId: session.uploadId,
    receivedParts: session.receivedParts,
    state: record.pausedByUser ? 'paused' : 'uploading',
    error: undefined,
  }) ?? { ...record, uploadId: session.uploadId, receivedParts: session.receivedParts };
  if (session.receivedParts.length >= current.partCount) {
    await completeOnServer(current);
    return;
  }
  const task = native.createUploadTask({
    id: current.clientMessageId,
    source: current.sourceUri,
    partUrls: session.partUrls,
    partSize: 8 * 1024 * 1024,
    method: 'PUT',
    mimeType: current.mimeType,
    metadata: {
      uploadId: session.uploadId,
      roomId: current.roomId,
      clientMessageId: current.clientMessageId,
      quality: current.quality,
      sourceBytes: current.sourceBytes,
    },
  });
  bindTask(current, task);
  if (!current.pausedByUser) task.start();
}

export interface StartVideoUploadInput {
  accountId: string;
  roomId: string;
  clientMessageId: string;
  fileUri: string;
  fileSize?: number;
  mimeType: string;
  fileName: string;
  caption: string;
  replyTo?: string;
  durationMs: number;
  filter?: string;
  filterIntensity?: number;
  lensStash?: string;
}

export async function startVideoUpload(input: StartVideoUploadInput): Promise<VideoUploadRecord> {
  if (!hasBackgroundVideoUploadNative()) {
    throw new Error('Install the fresh Oakawol Tracker app to send videos with background upload.');
  }
  const { File, Paths } = await import('expo-file-system');
  const source = new File(input.fileUri);
  const sourceBytes = Math.floor(input.fileSize || source.size || 0);
  if (!sourceBytes) throw new Error('That video file could not be read safely.');
  if (sourceBytes > VIDEO_UPLOAD_SOURCE_MAX_BYTES) throw new Error('This video is larger than 500 MB. Please send a smaller video.');
  const available = Number((Paths as unknown as { availableDiskSpace?: number }).availableDiskSpace || 0);
  const needed = Platform.OS === 'ios' ? sourceBytes * 2 + 100 * 1024 * 1024 : sourceBytes + 100 * 1024 * 1024;
  if (available > 0 && available < needed) {
    throw new Error('Free some phone storage first. Large video upload needs safe working space.');
  }
  const durableUri = await persistQueuedFile(input.fileUri, input.clientMessageId, input.fileName);
  if (!durableUri.includes('room-queue')) {
    throw new Error('Video could not be saved for background upload. Free some phone storage and try again.');
  }
  const record: VideoUploadRecord = {
    accountId: input.accountId,
    clientMessageId: input.clientMessageId,
    roomId: input.roomId,
    sourceUri: durableUri,
    sourceBytes,
    mimeType: input.mimeType,
    fileName: input.fileName,
    caption: input.caption,
    replyTo: input.replyTo,
    durationMs: Math.max(0, Math.floor(input.durationMs || 0)),
    filter: input.filter,
    filterIntensity: input.filterIntensity,
    lensStash: input.lensStash,
    quality: 'best',
    state: 'preparing',
    pausedByUser: false,
    bytesUploaded: 0,
    receivedParts: [],
    partCount: videoUploadPartCount(sourceBytes),
    attempts: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  const records = await loadVideoUploads(input.accountId);
  recordsByAccount.set(input.accountId, [
    ...records.filter(item => item.clientMessageId !== record.clientMessageId),
    record,
  ]);
  await persist(input.accountId);
  try {
    await startNativeTask(record);
  } catch (error) {
    if (error instanceof Error && error.message === 'already_complete') return record;
    const next = await updateRecord(input.accountId, input.clientMessageId, {
      state: 'failed',
      attempts: 1,
      error: error instanceof Error ? error.message : 'Video upload will resume automatically.',
    });
    if (next) scheduleRetry(next);
  }
  return recordsByAccount.get(input.accountId)?.find(item => item.clientMessageId === record.clientMessageId) ?? record;
}

export async function pauseVideoUpload(record: VideoUploadRecord): Promise<void> {
  const retry = retryTimers.get(record.clientMessageId);
  if (retry) { clearTimeout(retry); retryTimers.delete(record.clientMessageId); }
  await updateRecord(record.accountId, record.clientMessageId, { state: 'paused', pausedByUser: true });
  await tasks.get(record.clientMessageId)?.pause().catch(() => undefined);
}

export async function resumeVideoUpload(record: VideoUploadRecord): Promise<void> {
  const next = await updateRecord(record.accountId, record.clientMessageId, {
    state: 'uploading',
    pausedByUser: false,
    error: undefined,
  });
  const task = tasks.get(record.clientMessageId);
  if (task) await task.resume().catch(() => reconcileVideoUploads(record.accountId));
  else if (next) await startNativeTask(next).catch(() => scheduleRetry(next));
}

export async function cancelVideoUpload(record: VideoUploadRecord): Promise<void> {
  const retry = retryTimers.get(record.clientMessageId);
  if (retry) { clearTimeout(retry); retryTimers.delete(record.clientMessageId); }
  await updateRecord(record.accountId, record.clientMessageId, { state: 'cancelled', pausedByUser: true });
  await tasks.get(record.clientMessageId)?.stop().catch(() => undefined);
  tasks.delete(record.clientMessageId);
  boundTaskIds.delete(record.clientMessageId);
  if (record.uploadId) {
    await api(`/rooms/${record.roomId}/video-uploads/${record.uploadId}`, { method: 'DELETE' }).catch(() => undefined);
  }
  await removeQueuedFile(record.sourceUri);
  await removeRecord(record.accountId, record.clientMessageId);
}

export async function reconcileVideoUploads(accountId: string): Promise<void> {
  if (!accountId || !hasBackgroundVideoUploadNative()) return;
  if (reconciling) return reconciling;
  reconciling = (async () => {
    const records = await loadVideoUploads(accountId);
    if (!records.length) return;
    const native = await nativeModule();
    const existing = await native.getExistingUploadTasks().catch(() => [] as NativeTask[]);
    const existingById = new Map(existing.map(task => [task.id, task]));
    for (const record of records) {
      if (record.state === 'done' || record.state === 'cancelled') continue;
      const task = existingById.get(record.clientMessageId);
      if (task) {
        bindTask(record, task);
        const state = String(task.state || '').toUpperCase();
        if (state === 'DONE') {
          try { await completeOnServer(record); } catch {
            if (!record.pausedByUser) {
              const nextAttempts = record.attempts + 1;
              await updateRecord(accountId, record.clientMessageId, { attempts: nextAttempts });
              scheduleRetry({ ...record, attempts: nextAttempts });
            }
          }
          native.completeHandler(record.clientMessageId);
        } else if (state === 'PAUSED' && !record.pausedByUser) {
          await task.resume().catch(() => undefined);
        } else if (state === 'FAILED' && !record.pausedByUser) {
          scheduleRetry(record);
        }
        continue;
      }
      if (record.pausedByUser) continue;
      try {
        if (record.uploadId) {
          const status = await api(`/rooms/${record.roomId}/video-uploads/${record.uploadId}`);
          if (status.state === 'complete' && status.message) {
            await finishRecord(record, (status.message as { id?: string }).id);
            continue;
          }
          const receivedParts = Array.isArray(status.receivedParts) ? status.receivedParts as number[] : [];
          const current = await updateRecord(accountId, record.clientMessageId, { receivedParts }) ?? record;
          if (receivedParts.length >= current.partCount) {
            await completeOnServer(current);
            continue;
          }
        }
        await startNativeTask(record);
      } catch (error) {
        if (error instanceof Error && error.message === 'already_complete') continue;
        const next = await updateRecord(accountId, record.clientMessageId, {
          state: 'failed',
          attempts: record.attempts + 1,
          error: 'Video upload will resume automatically.',
        });
        if (next) scheduleRetry(next);
      }
    }
  })().finally(() => { reconciling = null; });
  return reconciling;
}
