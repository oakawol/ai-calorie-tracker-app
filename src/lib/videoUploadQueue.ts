import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  VIDEO_UPLOAD_SOURCE_MAX_BYTES,
  isPermanentVideoUploadStatus,
  parseVideoUploadRecords,
  videoUploadPartCount,
  type VideoUploadRecord,
} from '../../shared/videoUpload';
import { CALORIE_API_URL, oracleSessionToken } from './oracleAuth';
import {
  clearPendingMessageUnsends,
  isPermanentPendingUnsendFailure,
  persistQueuedFile,
  recordPendingMessageUnsends,
  removeQueuedFile,
} from './roomOfflineQueue';
import { hasBackgroundVideoUploadNative } from '../services/appVersion';
import { SECRET_NOTIFICATION_TEXT } from '../../shared/secretChat';
import { activeChatMediaCacheAccount } from './chatMediaCache';

// A permanent failure stays saved on the record so automatic retry
// stops across restarts too. A manual resume clears the mark.
export type StoredVideoUploadRecord = VideoUploadRecord & { permanentFailure?: boolean };
export function isPermanentVideoUploadFailure(record: VideoUploadRecord): boolean {
  return (record as StoredVideoUploadRecord).permanentFailure === true;
}
export { isPermanentVideoUploadStatus } from '../../shared/videoUpload';
function errorStatus(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}
function isCurrentAccount(accountId: string): boolean {
  return !!accountId && activeChatMediaCacheAccount() === accountId;
}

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
const boundTasks = new Map<string, NativeTask>();
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
// Client ids the person cancelled in this process. Cancel removes
// the record, and a complete or create that was already in flight
// can still land a message after that removal. The tombstone lets
// the finish guard tell a cancelled removal from a done removal,
// so a landed cancelled video is unsent instead of kept.
const cancelledVideoClientIds = new Set<string>();
let nativeModulePromise: Promise<NativeModule> | null = null;
let reconciling: Promise<void> | null = null;
let reconcilingAccount = '';

function storageKey(accountId: string): string {
  return `reshape.videoUploads.${accountId || 'guest'}.v1`;
}

function emit(accountId: string): void {
  if (!isCurrentAccount(accountId)) return;
  const records = [...(recordsByAccount.get(accountId) ?? [])];
  listeners.forEach(listener => listener(records));
}

const persistChains = new Map<string, Promise<void>>();
// Accounts cleared by deletion in this process. A late persist
// from an upload that was in flight must not recreate the
// storage key after the clear removed it.
const clearedVideoAccounts = new Set<string>();
async function persist(accountId: string): Promise<void> {
  const prev = persistChains.get(accountId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(async () => {
    const records = recordsByAccount.get(accountId) ?? [];
    if (!records.length && clearedVideoAccounts.has(accountId)) {
      await AsyncStorage.removeItem(storageKey(accountId)).catch(() => undefined);
      return;
    }
    // Keep every record. The old newest 20 cap silently dropped
    // the oldest uploads from storage, so a restart never resumed
    // them and their queued bubble vanished. Records are small
    // metadata with the video in a file, so preserving them all
    // is safe.
    await AsyncStorage.setItem(storageKey(accountId), JSON.stringify(records)).catch(() => undefined);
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
  patch: Partial<StoredVideoUploadRecord>,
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

// The live record, not the copy a caller captured before an await.
// A cancel during session creation removes or cancels the record
// while the captured copy still looks uploadable.
async function currentRecord(accountId: string, clientMessageId: string): Promise<VideoUploadRecord | null> {
  const records = recordsByAccount.get(accountId) ?? await loadVideoUploads(accountId);
  return records.find(record => record.clientMessageId === clientMessageId) ?? null;
}

// Synchronous live copy when records are already loaded. Pause
// and resume must stamp their flag in the same tick as the tap,
// or a complete check in between could read the old flag.
function cachedRecord(accountId: string, clientMessageId: string): VideoUploadRecord | null | undefined {
  const records = recordsByAccount.get(accountId);
  if (!records) return undefined;
  return records.find(record => record.clientMessageId === clientMessageId) ?? null;
}

function isCancelledRecord(record: VideoUploadRecord | null): boolean {
  return !record || record.state === 'cancelled';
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
          showCompletionNotification: false,
          showCancelAction: false,
          isLogsEnabled: false,
          notificationsGrouping: {
            enabled: false,
            texts: {
              // The native texts are global for every parallel
              // upload. One generic text for all of them keeps
              // a secret room upload from naming a video while
              // a normal upload runs beside it.
              downloadTitle: SECRET_NOTIFICATION_TEXT,
              downloadStarting: SECRET_NOTIFICATION_TEXT,
              downloadProgress: SECRET_NOTIFICATION_TEXT,
              downloadPaused: SECRET_NOTIFICATION_TEXT,
              downloadFinished: SECRET_NOTIFICATION_TEXT,
              downloadCancel: SECRET_NOTIFICATION_TEXT,
              groupTitle: SECRET_NOTIFICATION_TEXT,
              groupText: SECRET_NOTIFICATION_TEXT,
            },
          },
        });
        return native;
      });
  }
  return nativeModulePromise;
}

// Every video session request gets a deadline, held through the
// body read. A hung create, status or delete used to block the
// upload forever with no retry. Complete gets a long deadline
// because the server assembles and processes the video inside
// that request, and a short abort would only churn retries
// against the same processing lock.
export const VIDEO_API_TIMEOUT_MS = 30000;
export const VIDEO_COMPLETE_TIMEOUT_MS = 20 * 60 * 1000;

async function api(
  path: string,
  init: RequestInit = {},
  timeoutMs = VIDEO_API_TIMEOUT_MS,
): Promise<Record<string, unknown>> {
  const token = await oracleSessionToken();
  if (!token) throw new Error('Sign in again.');
  let response: Response;
  let body: Record<string, unknown>;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    response = await fetch(`${CALORIE_API_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    body = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (controller.signal.aborted) {
      throw new Error('Your video upload will resume automatically when internet returns.');
    }
  } catch {
    throw new Error('Your video upload will resume automatically when internet returns.');
  } finally {
    clearTimeout(timer);
  }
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
  if (!isCurrentAccount(record.accountId)) throw new Error('account_changed');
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
    // A cancel during session creation can meet an already
    // complete message here. The finish guard unsends it and
    // reports cancelled instead of keeping a cancelled video.
    if (!await finishRecord(record, message.id)) throw new Error('cancelled');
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

// Best effort server session cleanup for an upload the user
// cancelled while its session was still being created. The cancel
// could not delete the session because no upload id existed yet.
async function deleteUploadSession(record: VideoUploadRecord, uploadId: string): Promise<void> {
  if (!isCurrentAccount(record.accountId)) return;
  await api(`/rooms/${record.roomId}/video-uploads/${uploadId}`, { method: 'DELETE' })
    .catch(() => undefined);
}

// Unsend a video message that landed after the person cancelled.
// The pending unsend persists first and clears only on a server
// confirmed delete, exactly like a cancelled landed album, so an
// offline cancel cannot leave the video behind.
async function unsendLandedVideo(record: VideoUploadRecord, messageId: string): Promise<void> {
  const item = { roomId: record.roomId, messageId };
  await recordPendingMessageUnsends(record.accountId, [item]);
  if (!isCurrentAccount(record.accountId)) return;
  try {
    await api(`/rooms/${record.roomId}/messages/${messageId}`, { method: 'DELETE' });
    await clearPendingMessageUnsends(record.accountId, [item]);
  } catch (error) {
    // A permanent answer clears the record. Every other
    // failure stays persisted for the next flush.
    if (isPermanentPendingUnsendFailure(error)) {
      await clearPendingMessageUnsends(record.accountId, [item]);
    }
  }
}

// True only when the record finished as done. A cancel that
// landed while create or complete was in flight wins here: the
// record never flips back to done, and a message that already
// landed on the server is unsent instead of kept.
async function finishRecord(record: VideoUploadRecord, messageId?: string): Promise<boolean> {
  const live = await currentRecord(record.accountId, record.clientMessageId);
  if (cancelledVideoClientIds.has(record.clientMessageId) || live?.state === 'cancelled') {
    if (messageId) await unsendLandedVideo(record, messageId);
    await removeQueuedFile(live?.sourceUri ?? record.sourceUri);
    return false;
  }
  const retry = retryTimers.get(record.clientMessageId);
  if (retry) { clearTimeout(retry); retryTimers.delete(record.clientMessageId); }
  await updateRecord(record.accountId, record.clientMessageId, {
    state: 'done',
    pausedByUser: false,
    bytesUploaded: record.sourceBytes,
    messageId,
    error: undefined,
  });
  await removeQueuedFile(record.sourceUri);
  setTimeout(() => { void removeRecord(record.accountId, record.clientMessageId); }, 1500);
  return true;
}

async function completeOnServer(record: VideoUploadRecord): Promise<void> {
  if (!isCurrentAccount(record.accountId)) throw new Error('account_changed');
  if (!record.uploadId) throw new Error('Video upload session is missing.');
  // A cancel that landed while parts were uploading must not be
  // overwritten back to processing or completed on the server.
  // A pause in the same window must not finish and send either:
  // every part can already be on the server while the person has
  // paused, and completing is the step that sends the message.
  const beforeComplete = await currentRecord(record.accountId, record.clientMessageId);
  if (isCancelledRecord(beforeComplete)) {
    await deleteUploadSession(record, record.uploadId);
    throw new Error('cancelled');
  }
  if (beforeComplete!.pausedByUser) throw new Error('paused');
  await updateRecord(record.accountId, record.clientMessageId, {
    state: 'processing',
    bytesUploaded: record.sourceBytes,
    error: undefined,
  });
  // Recheck after the processing write: a cancel or pause during
  // that await must not start the server complete at all. A pause
  // after this check cannot recall a complete already in flight,
  // so that message lands and finish marks it done honestly.
  const readyToComplete = await currentRecord(record.accountId, record.clientMessageId);
  if (cancelledVideoClientIds.has(record.clientMessageId)
    || isCancelledRecord(readyToComplete)) {
    await deleteUploadSession(record, record.uploadId);
    throw new Error('cancelled');
  }
  if (readyToComplete!.pausedByUser) throw new Error('paused');
  try {
    const body = await api(`/rooms/${record.roomId}/video-uploads/${record.uploadId}/complete`, {
      method: 'POST',
      body: '{}',
    }, VIDEO_COMPLETE_TIMEOUT_MS);
    const message = body.message as { id?: string } | undefined;
    // A cancel during the complete request cannot stop the
    // server finishing. The finish guard unsends the landed
    // message instead of marking a cancelled video done.
    if (!await finishRecord(record, message?.id)) throw new Error('cancelled');
  } catch (error) {
    if (error instanceof Error && error.message === 'cancelled') throw error;
    const receivedParts = (error as { receivedParts?: number[] })?.receivedParts;
    // A cancel during a failed complete must not resurrect the
    // record back to uploading for another attempt.
    if (cancelledVideoClientIds.has(record.clientMessageId)
      || isCancelledRecord(await currentRecord(record.accountId, record.clientMessageId))) {
      await deleteUploadSession(record, record.uploadId);
      throw new Error('cancelled');
    }
    // A pause during a failed complete keeps the record paused.
    // The received parts persist with it so resume can finish
    // from the server copy instead of uploading again.
    if ((await currentRecord(record.accountId, record.clientMessageId))?.pausedByUser) {
      if (receivedParts) {
        await updateRecord(record.accountId, record.clientMessageId, {
          state: 'paused',
          receivedParts,
          bytesUploaded: Math.min(record.sourceBytes, receivedParts.length * 8 * 1024 * 1024),
        });
      }
      throw new Error('paused');
    }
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
  if (isPermanentVideoUploadFailure(record)) return;
  const existing = retryTimers.get(record.clientMessageId);
  if (existing) clearTimeout(existing);
  const delay = Math.min(60000, 5000 * 2 ** Math.min(4, record.attempts));
  retryTimers.set(record.clientMessageId, setTimeout(() => {
    retryTimers.delete(record.clientMessageId);
    // Retry runs only while the record account is still current.
    // Returning to that account reconciles through the bridge.
    if (!isCurrentAccount(record.accountId)) return;
    void reconcileVideoUploads(record.accountId);
  }, delay));
}

// One failure path for every caller. Permanent errors stop with a
// failed state and no timer. Account changes leave the record as
// it was so the owning account can resume it later.
async function failRecord(record: VideoUploadRecord, error: unknown): Promise<void> {
  if (error instanceof Error && (error.message === 'already_complete' || error.message === 'account_changed' || error.message === 'cancelled' || error.message === 'paused')) return;
  if (!isCurrentAccount(record.accountId)) return;
  // A cancelled, removed or paused record must not come back as
  // failed with a retry timer behind it.
  const live = await currentRecord(record.accountId, record.clientMessageId);
  if (isCancelledRecord(live) || live!.pausedByUser) return;
  const permanent = isPermanentVideoUploadStatus(errorStatus(error));
  const next = await updateRecord(record.accountId, record.clientMessageId, {
    state: 'failed',
    attempts: record.attempts + 1,
    permanentFailure: permanent || undefined,
    error: error instanceof Error ? error.message : 'Video upload will resume automatically.',
  });
  if (!next) return;
  if (permanent) {
    const retry = retryTimers.get(record.clientMessageId);
    if (retry) { clearTimeout(retry); retryTimers.delete(record.clientMessageId); }
    return;
  }
  scheduleRetry(next);
}

function bindTask(record: VideoUploadRecord, task: NativeTask): void {
  tasks.set(record.clientMessageId, task);
  // Callbacks bind per task object. A replacement task for the
  // same record gets its own callbacks and stale task events drop.
  if (boundTasks.get(record.clientMessageId) === task) return;
  boundTasks.set(record.clientMessageId, task);
  const isBoundTask = () => boundTasks.get(record.clientMessageId) === task;
  let lastSavedAt = 0;
  task
    .begin(() => {
      if (!isBoundTask()) return;
      const current = recordsByAccount.get(record.accountId)
        ?.find(item => item.clientMessageId === record.clientMessageId);
      if (!current || current.state === 'cancelled' || current.pausedByUser) return;
      void updateRecord(record.accountId, record.clientMessageId, { state: 'uploading', error: undefined });
    })
    .progress(event => {
      if (!isBoundTask()) return;
      const bytesUploaded = Math.min(record.sourceBytes, Math.max(0, Number(event.bytesUploaded || 0)));
      const list = recordsByAccount.get(record.accountId);
      if (!list) return;
      const index = list.findIndex(item => item.clientMessageId === record.clientMessageId);
      if (index < 0) return;
      const current = list[index];
      if (!current || current.pausedByUser || current.state === 'cancelled') return;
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
      if (!isBoundTask()) return;
      const native = await nativeModule().catch(() => null);
      const current = recordsByAccount.get(record.accountId)?.find(item => item.clientMessageId === record.clientMessageId) ?? record;
      try {
        await completeOnServer(current);
      } catch (error) {
        await failRecord(current, error);
      } finally {
        if (isBoundTask()) {
          native?.completeHandler(record.clientMessageId);
          boundTasks.delete(record.clientMessageId);
          if (tasks.get(record.clientMessageId) === task) tasks.delete(record.clientMessageId);
        }
      }
    })
    .error(async () => {
      if (!isBoundTask()) return;
      const native = await nativeModule().catch(() => null);
      const current = recordsByAccount.get(record.accountId)?.find(item => item.clientMessageId === record.clientMessageId) ?? record;
      if (!current.pausedByUser && current.state !== 'cancelled' && isCurrentAccount(record.accountId)) {
        await failRecord(current, new Error('Video upload will resume automatically.'));
      }
      if (isBoundTask()) {
        native?.completeHandler(record.clientMessageId);
        boundTasks.delete(record.clientMessageId);
        if (tasks.get(record.clientMessageId) === task) tasks.delete(record.clientMessageId);
      }
    });
}

async function startNativeTask(record: VideoUploadRecord): Promise<void> {
  if (!isCurrentAccount(record.accountId)) throw new Error('account_changed');
  if (isPermanentVideoUploadFailure(record)) return;
  if (isCancelledRecord(await currentRecord(record.accountId, record.clientMessageId))) {
    throw new Error('cancelled');
  }
  const native = await nativeModule();
  const session = await createSession(record);
  // A cancel during session creation had no upload id to delete
  // and no task to stop. It must not start the upload now: delete
  // the fresh session and stop here.
  const live = await currentRecord(record.accountId, record.clientMessageId);
  if (isCancelledRecord(live)) {
    await deleteUploadSession(record, session.uploadId);
    throw new Error('cancelled');
  }
  const current = await updateRecord(record.accountId, record.clientMessageId, {
    uploadId: session.uploadId,
    receivedParts: session.receivedParts,
    state: live!.pausedByUser ? 'paused' : 'uploading',
    error: undefined,
  });
  if (!current || current.state === 'cancelled') {
    await deleteUploadSession(record, session.uploadId);
    throw new Error('cancelled');
  }
  if (session.receivedParts.length >= current.partCount) {
    await completeOnServer(current);
    return;
  }
  // Final check after the last await. No await runs between this
  // check and task.start, so a cancel cannot slip in between.
  const ready = await currentRecord(record.accountId, record.clientMessageId);
  if (isCancelledRecord(ready)) {
    await deleteUploadSession(record, session.uploadId);
    throw new Error('cancelled');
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
  if (!ready!.pausedByUser) task.start();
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
  if (!isCurrentAccount(input.accountId)) throw new Error('Sign in again.');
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
  if (!isCurrentAccount(input.accountId)) {
    await removeQueuedFile(durableUri);
    throw new Error('Sign in again.');
  }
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
    if (error instanceof Error && (error.message === 'already_complete' || error.message === 'cancelled' || error.message === 'paused')) return recordsByAccount.get(input.accountId)?.find(item => item.clientMessageId === record.clientMessageId) ?? record;
    await failRecord(record, error);
  }
  return recordsByAccount.get(input.accountId)?.find(item => item.clientMessageId === record.clientMessageId) ?? record;
}

export async function pauseVideoUpload(record: VideoUploadRecord): Promise<void> {
  // A finished or cancelled record must not flip back to paused
  // in the short window before it leaves the list.
  const cached = cachedRecord(record.accountId, record.clientMessageId);
  const live = cached === undefined
    ? await currentRecord(record.accountId, record.clientMessageId) : cached;
  if (!live || live.state === 'done' || live.state === 'cancelled') return;
  const retry = retryTimers.get(record.clientMessageId);
  if (retry) { clearTimeout(retry); retryTimers.delete(record.clientMessageId); }
  await updateRecord(record.accountId, record.clientMessageId, { state: 'paused', pausedByUser: true });
  await tasks.get(record.clientMessageId)?.pause().catch(() => undefined);
}

export async function resumeVideoUpload(record: VideoUploadRecord): Promise<void> {
  if (!isCurrentAccount(record.accountId)) return;
  const cached = cachedRecord(record.accountId, record.clientMessageId);
  const live = cached === undefined
    ? await currentRecord(record.accountId, record.clientMessageId) : cached;
  if (!live || live.state === 'done' || live.state === 'cancelled') return;
  const next = await updateRecord(record.accountId, record.clientMessageId, {
    state: 'uploading',
    pausedByUser: false,
    permanentFailure: undefined,
    error: undefined,
  });
  if (!next) return;
  const task = tasks.get(record.clientMessageId);
  // Pausing held the finish back with every part already on the
  // server. Resume must run that finish, because resuming a done
  // native task sends nothing and the video would sit forever.
  if (next.uploadId && (next.receivedParts.length >= next.partCount
    || String(task?.state || '').toUpperCase() === 'DONE')) {
    try {
      await completeOnServer(next);
      if (task && tasks.get(record.clientMessageId) === task) {
        const native = await nativeModule().catch(() => null);
        native?.completeHandler(record.clientMessageId);
        tasks.delete(record.clientMessageId);
        boundTasks.delete(record.clientMessageId);
      }
    } catch (error) {
      await failRecord(next, error);
    }
  } else if (task && boundTasks.get(record.clientMessageId) === task) {
    await task.resume().catch(() => reconcileVideoUploads(record.accountId));
  } else {
    await startNativeTask(next).catch(error => failRecord(next, error));
  }
}

export async function cancelVideoUpload(record: VideoUploadRecord): Promise<void> {
  // Stamp the tombstone before any await, so a create or
  // complete settling in the same moment sees the cancel.
  cancelledVideoClientIds.add(record.clientMessageId);
  while (cancelledVideoClientIds.size > 200) {
    const oldest = cancelledVideoClientIds.values().next().value;
    if (oldest === undefined) break;
    cancelledVideoClientIds.delete(oldest);
  }
  const retry = retryTimers.get(record.clientMessageId);
  if (retry) { clearTimeout(retry); retryTimers.delete(record.clientMessageId); }
  // The passed record can be stale. The live copy carries the
  // upload id and source file if a session landed after the
  // caller captured its copy. If session creation is still in
  // flight, startNativeTask sees the cancelled record when it
  // returns and deletes that session itself.
  const live = await currentRecord(record.accountId, record.clientMessageId);
  await updateRecord(record.accountId, record.clientMessageId, { state: 'cancelled', pausedByUser: true });
  await tasks.get(record.clientMessageId)?.stop().catch(() => undefined);
  tasks.delete(record.clientMessageId);
  boundTasks.delete(record.clientMessageId);
  const uploadId = live?.uploadId ?? record.uploadId;
  if (uploadId) await deleteUploadSession(record, uploadId);
  await removeQueuedFile(live?.sourceUri ?? record.sourceUri);
  await removeRecord(record.accountId, record.clientMessageId);
}

export async function reconcileVideoUploads(accountId: string): Promise<void> {
  if (!accountId || !hasBackgroundVideoUploadNative()) return;
  if (!isCurrentAccount(accountId)) return;
  if (reconciling) {
    if (reconcilingAccount === accountId) return reconciling;
    return reconciling.catch(() => undefined).then(() => reconcileVideoUploads(accountId));
  }
  reconcilingAccount = accountId;
  reconciling = (async () => {
    const records = await loadVideoUploads(accountId);
    if (!records.length) return;
    const native = await nativeModule();
    const existing = await native.getExistingUploadTasks().catch(() => [] as NativeTask[]);
    const existingById = new Map(existing.map(task => [task.id, task]));
    for (const record of records) {
      if (!isCurrentAccount(accountId)) return;
      if (record.state === 'done' || record.state === 'cancelled') continue;
      if (isPermanentVideoUploadFailure(record)) continue;
      const task = existingById.get(record.clientMessageId);
      if (task) {
        bindTask(record, task);
        const state = String(task.state || '').toUpperCase();
        if (state === 'DONE') {
          // A paused upload with every part sent stays paused.
          // Completing here would send the message the person
          // paused, so the finish waits for resume instead.
          if (record.pausedByUser) continue;
          try { await completeOnServer(record); } catch (error) {
            await failRecord(record, error);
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
        await failRecord(record, error);
      }
    }
  })().finally(() => { reconciling = null; reconcilingAccount = ''; });
  return reconciling;
}

/**
 * Account deletion clear for video uploads. Records and source
 * files used to survive account deletion on the phone and a
 * background task could keep uploading for a gone account.
 * Every record is stamped cancelled first so a finish already
 * in flight unsends instead of keeping its message. Native
 * tasks stop and retry timers clear. Other accounts keep
 * their uploads untouched.
 */
export async function clearVideoUploadsForAccount(accountId: string): Promise<void> {
  if (!accountId) return;
  clearedVideoAccounts.add(accountId);
  const records = await loadVideoUploads(accountId).catch(() => [] as VideoUploadRecord[]);
  for (const record of records) {
    cancelledVideoClientIds.add(record.clientMessageId);
    const retry = retryTimers.get(record.clientMessageId);
    if (retry) { clearTimeout(retry); retryTimers.delete(record.clientMessageId); }
  }
  recordsByAccount.set(accountId, []);
  emit(accountId);
  const native = await nativeModule().catch(() => null);
  const existing = native ? await native.getExistingUploadTasks().catch(() => [] as NativeTask[]) : [];
  const wanted = new Set(records.map(record => record.clientMessageId));
  await Promise.all([
    ...records.map(record => tasks.get(record.clientMessageId)?.stop().catch(() => undefined)),
    ...existing.filter(task => wanted.has(task.id)).map(task => task.stop().catch(() => undefined)),
  ]);
  for (const record of records) {
    tasks.delete(record.clientMessageId);
    boundTasks.delete(record.clientMessageId);
  }
  await persistChains.get(accountId)?.catch(() => undefined);
  await AsyncStorage.removeItem(storageKey(accountId)).catch(() => undefined);
  await Promise.all(records.map(record => removeQueuedFile(record.sourceUri)));
}
