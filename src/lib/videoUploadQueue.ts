import { runUntilInterrupted } from './requestDeadline';
import { requireDeletedRoomMessage } from '../../shared/roomCacheLogic';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  VIDEO_UPLOAD_PART_BYTES,
  VIDEO_UPLOAD_SOURCE_MAX_BYTES,
  isPermanentVideoUploadStatus,
  normalizeReceivedParts,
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
import { activeChatMediaCacheAccount } from './chatMediaCache';

// A permanent failure stays saved on the record so automatic retry
// stops across restarts too. A manual resume clears the mark.
export type StoredVideoUploadRecord = VideoUploadRecord & { permanentFailure?: boolean; missingSource?: boolean };
export function isPermanentVideoUploadFailure(record: VideoUploadRecord): boolean {
  return (record as StoredVideoUploadRecord).permanentFailure === true;
}
export function isMissingVideoUploadSource(record: VideoUploadRecord): boolean {
  return (record as StoredVideoUploadRecord).missingSource === true;
}
class MissingVideoSourceError extends Error {
  constructor() { super('The saved video file is missing. Cancel and select it again, or retry if restored.'); }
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
const listeners = new Set<Listener>();
const recordsByAccount = new Map<string, VideoUploadRecord[]>();
const uploadControllers = new Map<string, AbortController>();
const activeUploads = new Map<string, Promise<void>>();
const MAX_ACTIVE_UPLOADS = 2;
let activeUploadCount = 0;
const waitingUploads: (() => void)[] = [];

async function withUploadSlot(work: () => Promise<void>): Promise<void> {
  if (activeUploadCount >= MAX_ACTIVE_UPLOADS) {
    await new Promise<void>(resolve => waitingUploads.push(resolve));
  } else activeUploadCount += 1;
  try { await work(); } finally {
    const next = waitingUploads.shift();
    if (next) next(); // hand the occupied slot to the next waiter
    else activeUploadCount -= 1;
  }
}
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
// Client ids the person cancelled in this process. Cancel removes
// the record, and a complete or create that was already in flight
// can still land a message after that removal. The tombstone lets
// the finish guard tell a cancelled removal from a done removal,
// so a landed cancelled video is unsent instead of kept.
const cancelledVideoClientIds = new Set<string>();
const pendingDoneRemoval = new Set<string>();
const pendingDoneTimers = new Map<string, ReturnType<typeof setTimeout>>();
let reconciling: Promise<void> | null = null;
let reconcilingAccount = '';

function storageKey(accountId: string): string {
  return `reshape.videoUploads.${accountId || 'guest'}.v1`;
}

function emit(accountId: string): void {
  if (!listeners.size || !isCurrentAccount(accountId)) return;
  const records = clearedVideoAccounts.has(accountId) ? [] : (recordsByAccount.get(accountId) ?? []).filter(record => record.state !== 'cancelled');
  listeners.forEach(listener => listener(records));
}

const persistChains = new Map<string, Promise<void>>();
// Accounts cleared by deletion in this process. A late persist
// from an upload that was in flight must not recreate the
// storage key after the clear removed it.
const clearedVideoAccounts = new Set<string>();
// Failed bridge writes can have committed before throwing. Keep an
// uncertain copy out of the sending queue in this process and retain its
// file for restart/recovery or account deletion, rather than deleting a
// file that might already be referenced by durable metadata.
const uncertainVideoRecords = new Map<string, Map<string, VideoUploadRecord>>();
const preparingVideoStarts = new Set<string>();
// Unknown rows may belong to a newer schema. Never send, expose, or discard
// them when successfully updating other records in this account's queue.
const opaqueVideoRows = new Map<string, unknown[]>();
function encodeVideoQueue(accountId: string, records: VideoUploadRecord[]): string {
  const opaque = opaqueVideoRows.get(accountId);
  return JSON.stringify(opaque?.length ? [...records, ...opaque] : records);
}

class VideoEnqueueCommitError extends Error {
  constructor(readonly safeToDiscard: boolean, message: string) { super(message); }
}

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
    const uncertain = clearedVideoAccounts.has(accountId) ? [] : [...(uncertainVideoRecords.get(accountId)?.values() ?? [])];
    const payload = encodeVideoQueue(accountId, uncertain.length
      ? [...records, ...uncertain.filter(item => !records.some(record => record.clientMessageId === item.clientMessageId))]
      : records);
    await AsyncStorage.setItem(storageKey(accountId), payload).catch(() => undefined);
  });
  persistChains.set(accountId, next);
  emit(accountId);
  await next;
}

// Initial enqueue is stricter than periodic progress writes. Publish
// the new record to the UI and network only after durable metadata is
// proven saved. The same per-account chain serializes existing progress
// and concurrent new enqueues.
async function commitNewVideoRecord(record: VideoUploadRecord): Promise<void> {
  const accountId = record.accountId;
  const prev = persistChains.get(accountId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(async () => {
    if (!isCurrentAccount(accountId) || clearedVideoAccounts.has(accountId)) {
      throw new VideoEnqueueCommitError(true, 'Sign in again.');
    }
    if (uncertainVideoRecords.get(accountId)?.size) {
      throw new VideoEnqueueCommitError(true, 'An upload is awaiting storage confirmation. Restart the app and check pending uploads before retrying.');
    }
    const records = recordsByAccount.get(accountId) ?? [];
    const payload = encodeVideoQueue(accountId, [...records, record]);
    let previousRaw: string | null | undefined;
    try {
      previousRaw = await AsyncStorage.getItem(storageKey(accountId));
    } catch { /* fall back to structural absence check if pre-write read fails */ }
    try {
      await AsyncStorage.setItem(storageKey(accountId), payload);
    } catch {
      let confirmedAbsent = false;
      let confirmedSaved = false;
      try {
        const raw = await AsyncStorage.getItem(storageKey(accountId));
        confirmedSaved = raw === payload;
        if (!confirmedSaved && previousRaw !== undefined && raw === previousRaw) {
          confirmedAbsent = true;
        } else if (!confirmedSaved) {
          const parsed: unknown = raw === null ? [] : JSON.parse(raw);
          confirmedAbsent = Array.isArray(parsed)
            && parsed.every(item => item && typeof item === 'object' && typeof item.clientMessageId === 'string')
            && !parsed.some(item => item.clientMessageId === record.clientMessageId);
        }
      } catch { /* an ambiguous storage failure is not proof of absence */ }
      if (!confirmedSaved) {
        if (!confirmedAbsent && !clearedVideoAccounts.has(accountId)) {
          const uncertain = uncertainVideoRecords.get(accountId) ?? new Map<string, VideoUploadRecord>();
          // If a later progress write succeeds, preserve the unconfirmed
          // draft as paused rather than silently losing or sending it.
          uncertain.set(record.clientMessageId, {
            ...record, state: 'paused', pausedByUser: true, error: 'Storage confirmation was interrupted. Review and resume this upload.',
          });
          uncertainVideoRecords.set(accountId, uncertain);
        }
        throw new VideoEnqueueCommitError(
          confirmedAbsent || clearedVideoAccounts.has(accountId),
          confirmedAbsent
            ? 'Video upload could not be saved. Please try again.'
            : 'Could not confirm the video upload was saved. Restart the app and check pending uploads before retrying.',
        );
      }
    }
    if (clearedVideoAccounts.has(accountId)) throw new VideoEnqueueCommitError(true, 'Sign in again.');
    // Other progress updates may have changed the in-memory list during
    // the native write. Merge only this committed identity into the live
    // list; any queued later progress write sees the merged list.
    const latest = recordsByAccount.get(accountId) ?? [];
    recordsByAccount.set(accountId, [...latest, record]);
    emit(accountId);
  });
  persistChains.set(accountId, next);
  await next;
}

export function subscribeVideoUploads(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Publish the initial read only when it did not already emit a newer snapshot. */
export function watchVideoUploads(accountId: string, listener: Listener): () => void {
  let watching = true;
  let received = false;
  const stop = subscribeVideoUploads(records => {
    if (!watching || !isCurrentAccount(accountId)) return;
    received = true;
    listener(records);
  });
  void loadVideoUploads(accountId).then(records => {
    if (watching && !received && isCurrentAccount(accountId)) listener(records);
  }).catch(() => undefined);
  return () => { watching = false; stop(); };
}

const pendingVideoHydrations = new Map<string, Promise<void>>();

async function hydrateVideoUploads(accountId: string): Promise<VideoUploadRecord[]> {
  if (!recordsByAccount.has(accountId)) {
    let pending = pendingVideoHydrations.get(accountId);
    if (!pending) {
      const key = storageKey(accountId);
      const unreadable = 'Saved video uploads could not be read. Please try again.';
      // The chat's two subscribers and foreground reconciliation can all
      // open the same queue in one tick. Share its first read and parse.
      // A bridge that never settles must not pin this account indefinitely.
      pending = runUntilInterrupted(async (_signal, check) => {
        let raw: string | null;
        try { raw = await AsyncStorage.getItem(key); }
        catch {
          check();
          try { raw = await AsyncStorage.getItem(key); }
          catch { throw new Error(unreadable); }
        }
        check();
        const opaque: unknown[] = [];
        const records = parseVideoUploadRecords(raw, {
          strictEnvelope: true, preserveUnrecognized: row => { opaque.push(row); },
        }).filter(record => record.accountId === accountId);
        return { records, opaque };
      }, VIDEO_API_TIMEOUT_MS, undefined, unreadable).then(({ records, opaque }) => {
        if (!recordsByAccount.has(accountId)) {
          recordsByAccount.set(accountId, records);
          if (opaque.length) opaqueVideoRows.set(accountId, opaque);
          if (!clearedVideoAccounts.has(accountId)) emit(accountId);
        }
      }).finally(() => { pendingVideoHydrations.delete(accountId); });
      pendingVideoHydrations.set(accountId, pending);
    }
    await pending;
  }
  // A warm read is not a queue change. watchVideoUploads delivers its initial
  // snapshot to the new subscriber without waking every existing chat listener.
  return [...(recordsByAccount.get(accountId) ?? [])];
}

export async function loadVideoUploads(accountId: string): Promise<VideoUploadRecord[]> {
  const records = await hydrateVideoUploads(accountId);
  return clearedVideoAccounts.has(accountId) ? [] : records.filter(record => record.state !== 'cancelled');
}

async function updateRecord(
  accountId: string,
  clientMessageId: string,
  patch: Partial<StoredVideoUploadRecord>,
): Promise<VideoUploadRecord | null> {
  const records = recordsByAccount.get(accountId) ?? await hydrateVideoUploads(accountId);
  const index = records.findIndex(record => record.clientMessageId === clientMessageId);
  if (index < 0) return null;
  const previous = records[index]!;
  // Late part/status writes may retain received bytes but cannot undo a pause or cancellation.
  if (previous.state === 'cancelled' || previous.state === 'done') return null;
  const next = { ...previous, ...patch, updatedAt: Date.now() };
  if (next.pausedByUser && next.state !== 'cancelled') next.state = 'paused';
  records[index] = next;
  recordsByAccount.set(accountId, records);
  await persist(accountId);
  return next;
}

async function removeRecord(accountId: string, clientMessageId: string): Promise<void> {
  pendingDoneRemoval.delete(clientMessageId);
  const doneTimer = pendingDoneTimers.get(clientMessageId);
  if (doneTimer) { clearTimeout(doneTimer); pendingDoneTimers.delete(clientMessageId); }
  const records = recordsByAccount.get(accountId) ?? await hydrateVideoUploads(accountId);
  recordsByAccount.set(accountId, records.filter(record => record.clientMessageId !== clientMessageId));
  await persist(accountId);
}

// The live record, not the copy a caller captured before an await.
// A cancel during session creation removes or cancels the record
// while the captured copy still looks uploadable.
async function currentRecord(accountId: string, clientMessageId: string): Promise<VideoUploadRecord | null> {
  const records = recordsByAccount.get(accountId) ?? await hydrateVideoUploads(accountId);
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

// Every video session request gets a deadline, held through the
// body read. A hung create, status or delete used to block the
// upload forever with no retry. Complete gets a long deadline
// because the server assembles and processes the video inside
// that request, and a short abort would only churn retries
// against the same processing lock.
export const VIDEO_API_TIMEOUT_MS = 30000;
export const VIDEO_COMPLETE_TIMEOUT_MS = 20 * 60 * 1000;

function videoResponseObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

async function api(
  accountId: string,
  path: string,
  init: RequestInit = {},
  timeoutMs = VIDEO_API_TIMEOUT_MS,
  beforeDispatch?: () => void,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  if (!isCurrentAccount(accountId)) throw new Error('account_changed');
  if (signal?.aborted) throw new Error('upload_aborted');
  // Secure storage may never settle after a foreground transition. Bound
  // that wait separately: the long completion deadline is only for server
  // processing. A token arriving after the race cannot start a stale fetch.
  let tokenTimer: ReturnType<typeof setTimeout> | undefined;
  let onTokenAbort: (() => void) | undefined;
  let token: string | null;
  try {
    token = await Promise.race([
      oracleSessionToken(),
      new Promise<never>((_, reject) => {
        tokenTimer = setTimeout(() => reject(new Error('Session storage took too long. Your video upload will retry.')), VIDEO_API_TIMEOUT_MS);
        if (signal) {
          onTokenAbort = () => reject(new Error('upload_aborted'));
          if (signal.aborted) onTokenAbort();
          else signal.addEventListener('abort', onTokenAbort, { once: true });
        }
      }),
    ]);
  } finally {
    if (tokenTimer !== undefined) clearTimeout(tokenTimer);
    if (signal && onTokenAbort) signal.removeEventListener('abort', onTokenAbort);
  }
  if (!isCurrentAccount(accountId)) throw new Error('account_changed');
  if (signal?.aborted) throw new Error('upload_aborted');
  if (!token) throw new Error('Sign in again.');
  // The user can pause/cancel while SecureStore is resolving. Check in
  // the same turn as fetch, not only before entering the token wait.
  beforeDispatch?.();
  if (signal?.aborted) throw new Error('upload_aborted');
  let response: Response;
  let body: Record<string, unknown>;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // Native fetch or JSON readers may ignore abort. Reject the
      // caller independently so a hung response cannot hold a slot.
      reject(new Error('Your video upload will resume automatically when internet returns.'));
      try { controller.abort(); } catch { /* deadline already settled */ }
    }, timeoutMs);
    if (signal) {
      onAbort = () => {
        reject(new Error('upload_aborted'));
        try { controller.abort(); } catch { /* abort already settled */ }
      };
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
  });
  try {
    ({ response, body } = await Promise.race([(async () => {
      const result = await fetch(`${CALORIE_API_URL}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(init.headers as Record<string, string> | undefined),
        },
      });
      if (controller.signal.aborted) throw new Error('upload_aborted');
      const parsed: unknown = await result.json().catch(() => ({}));
      if (controller.signal.aborted) throw new Error('upload_aborted');
      return { response: result, body: videoResponseObject(parsed) };
    })(), deadline]));
  } catch {
    if (signal?.aborted) throw new Error('upload_aborted');
    throw new Error('Your video upload will resume automatically when internet returns.');
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
  }
  if (!response.ok) {
    const error = new Error(typeof body.error === 'string' ? body.error : 'Video upload could not continue.') as Error & {
      status?: number;
      code?: string;
      retryable?: boolean;
      receivedParts?: number[];
    };
    error.status = response.status;
    error.code = typeof body.code === 'string' ? body.code : undefined;
    error.retryable = body.retryable === true ? true : undefined;
    error.receivedParts = Array.isArray(body.receivedParts) ? body.receivedParts as number[] : undefined;
    throw error;
  }
  return body;
}

function requireSendableVideo(record: VideoUploadRecord): void {
  const live = cachedRecord(record.accountId, record.clientMessageId);
  if (!live || live.state === 'cancelled' || live.state === 'done' || clearedVideoAccounts.has(record.accountId)
    || cancelledVideoClientIds.has(record.clientMessageId)) throw new Error('cancelled');
  if (live.pausedByUser) throw new Error('paused');
}

async function createSession(record: VideoUploadRecord, signal?: AbortSignal): Promise<{ uploadId: string; partUrls: string[]; receivedParts: number[] }> {
  if (!isCurrentAccount(record.accountId)) throw new Error('account_changed');
  const body = await api(record.accountId, `/rooms/${record.roomId}/messages/video-uploads`, {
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
  }, VIDEO_API_TIMEOUT_MS, () => requireSendableVideo(record), signal);
  if (body.state === 'complete') {
    const message = body.message as { id?: string } | undefined;
    // A cancel during session creation can meet an already
    // complete message here. The finish guard unsends it and
    // reports cancelled instead of keeping a cancelled video.
    if (!await finishRecord(record, message?.id)) throw new Error('cancelled');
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

// Durable cancellation metadata is retained until a server status
// proves no message landed, or an identified message is unsent.
const cancelledReconciliationJobs = new Map<string, Promise<void>>();
const cancelledRetryAttempts = new Map<string, number>();
const cancelledRetryKey = (record: VideoUploadRecord) => JSON.stringify([record.accountId, record.clientMessageId]);

async function rememberCancelledUpload(record: VideoUploadRecord, uploadId?: string, messageId?: string): Promise<VideoUploadRecord | null> {
  if (clearedVideoAccounts.has(record.accountId)) return null;
  await hydrateVideoUploads(record.accountId);
  if (clearedVideoAccounts.has(record.accountId)) return null;
  const records = recordsByAccount.get(record.accountId) ?? [];
  const live = records.find(item => item.clientMessageId === record.clientMessageId);
  const next: VideoUploadRecord = {
    ...(live ?? record), state: 'cancelled', pausedByUser: true,
    uploadId: uploadId ?? live?.uploadId ?? record.uploadId,
    messageId: messageId ?? live?.messageId ?? record.messageId,
    updatedAt: Date.now(),
  };
  recordsByAccount.set(record.accountId, [...records.filter(item => item.clientMessageId !== record.clientMessageId), next]);
  await persist(record.accountId);
  return next;
}

function scheduleCancelledReconciliation(record: VideoUploadRecord) {
  const key = cancelledRetryKey(record);
  if (retryTimers.has(key) || !isCurrentAccount(record.accountId) || clearedVideoAccounts.has(record.accountId)) return;
  const attempts = cancelledRetryAttempts.get(key) ?? 0;
  cancelledRetryAttempts.set(key, attempts + 1);
  // Bounded exponential backoff (30s -> 60s -> 120s -> 240s -> 300s cap)
  // so cancelled uploads still processing on the server keep reconciling.
  const delay = Math.min(300000, 30000 * 2 ** Math.min(4, attempts));
  const timer = setTimeout(() => {
    retryTimers.delete(key);
    if (isCurrentAccount(record.accountId)) void reconcileVideoUploads(record.accountId);
  }, delay);
  (timer as unknown as { unref?: () => void }).unref?.();
  retryTimers.set(key, timer);
}

async function removeCancelledRecord(record: VideoUploadRecord) {
  const key = cancelledRetryKey(record);
  const timer = retryTimers.get(key);
  if (timer) clearTimeout(timer);
  retryTimers.delete(key);
  cancelledRetryAttempts.delete(key);
  await removeRecord(record.accountId, record.clientMessageId);
}

function reconcileCancelledUpload(record: VideoUploadRecord): Promise<void> {
  const key = cancelledRetryKey(record);
  const existing = cancelledReconciliationJobs.get(key);
  if (existing) return existing;
  const job = (async () => {
    if (!isCurrentAccount(record.accountId) || clearedVideoAccounts.has(record.accountId)) return;
    const latest = await currentRecord(record.accountId, record.clientMessageId);
    if (!latest || latest.state !== 'cancelled') return;
    if (latest.messageId) {
      if (await unsendLandedVideo(latest, latest.messageId)) await removeCancelledRecord(latest);
      else scheduleCancelledReconciliation(latest);
      return;
    }
    if (!latest.uploadId) {
      // A create still in flight may return its upload id. It
      // records that id before cancelling; never restart it.
      if (!activeUploads.has(latest.clientMessageId)) await removeCancelledRecord(latest);
      return;
    }
    const path = `/rooms/${latest.roomId}/video-uploads/${latest.uploadId}`;
    // DELETE can report success even after the message landed;
    // inspect the surviving session's message identity afterwards.
    try { await api(latest.accountId, path, { method: 'DELETE' }); } catch { /* status below is authoritative */ }
    try {
      const status = await api(latest.accountId, path);
      const message = status.message as { id?: unknown } | undefined;
      const messageId = typeof message?.id === 'string' && message.id ? message.id
        : typeof status.messageId === 'string' && status.messageId ? status.messageId : null;
      if (messageId) {
        const saved = await rememberCancelledUpload(latest, latest.uploadId, messageId);
        if (saved && await unsendLandedVideo(saved, messageId)) await removeCancelledRecord(saved);
        else if (saved) scheduleCancelledReconciliation(saved);
        return;
      }
      if (status.state === 'cancelled' || status.state === 'expired') {
        await removeCancelledRecord(latest);
        return;
      }
    } catch (error) {
      if (isExpiredVideoSession(error)) { await removeCancelledRecord(latest); return; }
    }
    scheduleCancelledReconciliation(latest);
  })().finally(() => { if (cancelledReconciliationJobs.get(key) === job) cancelledReconciliationJobs.delete(key); });
  cancelledReconciliationJobs.set(key, job);
  return job;
}

async function deleteUploadSession(record: VideoUploadRecord, uploadId: string): Promise<void> {
  const saved = await rememberCancelledUpload(record, uploadId);
  if (saved) await reconcileCancelledUpload(saved);
}

// Unsend a video message that landed after the person cancelled.
// The pending unsend persists first and clears only on a server
// confirmed delete, exactly like a cancelled landed album, so an
// offline cancel cannot leave the video behind.
async function unsendLandedVideo(record: VideoUploadRecord, messageId: string): Promise<boolean> {
  const item = { roomId: record.roomId, messageId };
  await recordPendingMessageUnsends(record.accountId, [item]);
  if (!isCurrentAccount(record.accountId)) return false;
  try {
    const body = await api(record.accountId, `/rooms/${record.roomId}/messages/${messageId}`, { method: 'DELETE' });
    requireDeletedRoomMessage(body.message, messageId);
    await clearPendingMessageUnsends(record.accountId, [item]);
    return true;
  } catch (error) {
    // A permanent answer clears the record. Every other
    // failure stays persisted for the next flush.
    if (isPermanentPendingUnsendFailure(error)) {
      await clearPendingMessageUnsends(record.accountId, [item]);
      return true;
    }
    return false;
  }
}

// True only when the record finished as done. A cancel that
// landed while create or complete was in flight wins here: the
// record never flips back to done, and a message that already
// landed on the server is unsent instead of kept.
async function finishRecord(record: VideoUploadRecord, messageId?: string): Promise<boolean> {
  if (typeof messageId !== 'string' || !messageId.trim()) {
    throw new Error('Invalid video completion response; will retry automatically.');
  }
  const live = await currentRecord(record.accountId, record.clientMessageId);
  if (cancelledVideoClientIds.has(record.clientMessageId) || live?.state === 'cancelled') {
    const saved = await rememberCancelledUpload(live ?? record, live?.uploadId ?? record.uploadId, messageId);
    if (saved) {
      if (await unsendLandedVideo(saved, messageId)) await removeCancelledRecord(saved);
      else scheduleCancelledReconciliation(saved);
    }
    await removeQueuedFile(live?.sourceUri ?? record.sourceUri);
    return false;
  }
  const retry = retryTimers.get(record.clientMessageId);
  if (retry) { clearTimeout(retry); retryTimers.delete(record.clientMessageId); }
  pendingDoneRemoval.add(record.clientMessageId);
  let updated: VideoUploadRecord | null;
  try {
    updated = await updateRecord(record.accountId, record.clientMessageId, {
      state: 'done',
      pausedByUser: false,
      bytesUploaded: record.sourceBytes,
      messageId,
      error: undefined,
    });
  } catch (error) {
    pendingDoneRemoval.delete(record.clientMessageId);
    throw error;
  }
  if (!updated) {
    pendingDoneRemoval.delete(record.clientMessageId);
    return false;
  }
  await removeQueuedFile(record.sourceUri);
  if (clearedVideoAccounts.has(record.accountId) || !pendingDoneRemoval.has(record.clientMessageId)) {
    return false;
  }
  const existingDoneTimer = pendingDoneTimers.get(record.clientMessageId);
  if (existingDoneTimer) clearTimeout(existingDoneTimer);
  pendingDoneTimers.set(record.clientMessageId, setTimeout(() => {
    pendingDoneTimers.delete(record.clientMessageId);
    pendingDoneRemoval.delete(record.clientMessageId);
    void removeRecord(record.accountId, record.clientMessageId);
  }, 1500));
  return true;
}

async function completeOnServer(record: VideoUploadRecord, signal?: AbortSignal): Promise<void> {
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
    const body = await api(record.accountId, `/rooms/${record.roomId}/video-uploads/${record.uploadId}/complete`, {
      method: 'POST',
      body: '{}',
    }, VIDEO_COMPLETE_TIMEOUT_MS, () => requireSendableVideo(record), signal);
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
          bytesUploaded: receivedVideoBytes(record, receivedParts),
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
        bytesUploaded: receivedVideoBytes(record, receivedParts),
      });
      throw error;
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
  if (error instanceof Error && (error.message === 'already_complete' || error.message === 'account_changed' || error.message === 'cancelled' || error.message === 'paused' || error.message === 'upload_aborted')) return;
  if (!isCurrentAccount(record.accountId)) return;
  // A cancelled, removed or paused record must not come back as
  // failed with a retry timer behind it.
  const live = await currentRecord(record.accountId, record.clientMessageId);
  if (isCancelledRecord(live) || live!.pausedByUser) return;
  const missingSource = error instanceof MissingVideoSourceError;
  const errObj = error as { code?: string; retryable?: boolean } | null | undefined;
  const errMessage = error instanceof Error ? error.message : '';
  const status = errorStatus(error);
  const retryable409 = status === 409 && /is finishing/i.test(errMessage);
  const expiredSession = isExpiredVideoSession(error);
  const expiredResetExhausted = expiredSession && (live!.expiredSessionResets ?? 0) >= MAX_TOTAL_EXPIRED_RESETS;
  const retryable = errObj?.retryable === true || (expiredSession && !expiredResetExhausted) || retryable409;
  const permanent = missingSource || expiredResetExhausted || (!retryable && isPermanentVideoUploadStatus(status));
  const next = await updateRecord(record.accountId, record.clientMessageId, {
    state: 'failed',
    attempts: live!.attempts + 1,
    permanentFailure: permanent || undefined,
    missingSource: missingSource || undefined,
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

function videoPartBytes(record: VideoUploadRecord, partNumber: number): number {
  return Math.min(VIDEO_UPLOAD_PART_BYTES, record.sourceBytes - (partNumber - 1) * VIDEO_UPLOAD_PART_BYTES);
}

function receivedVideoBytes(record: VideoUploadRecord, receivedParts: number[]): number {
  let sum = 0;
  for (const part of normalizeReceivedParts(receivedParts, record.partCount)) {
    sum += Math.max(0, videoPartBytes(record, part));
  }
  return Math.max(0, Math.min(record.sourceBytes, sum));
}

async function readVideoPart(record: VideoUploadRecord, partNumber: number): Promise<ArrayBuffer> {
  const start = (partNumber - 1) * VIDEO_UPLOAD_PART_BYTES;
  const length = videoPartBytes(record, partNumber);
  const end = start + length;
  if (record.sourceUri.startsWith('file://')) {
    const { File } = await import('expo-file-system');
    // Do not use File.slice here. Expo implements it by creating
    // a Blob from a Uint8Array, and React Native Blob rejects
    // ArrayBuffer parts. That made every Android part fail
    // before any byte reached the server, leaving retry at 0%.
    // FileHandle reads only this part at its real offset.
    const file = new File(record.sourceUri);
    // Only a confirmed missing app-owned durable source is terminal.
    // A generic native I/O error or a remote/temporary URI is retryable.
    const missingOwnedSource = () => record.sourceUri.includes('/room-queue/') && file.exists === false;
    if (missingOwnedSource()) throw new MissingVideoSourceError();
    let handle: ReturnType<typeof file.open>;
    try { handle = file.open(); }
    catch (error) {
      if (missingOwnedSource()) throw new MissingVideoSourceError();
      throw error;
    }
    try {
      handle.offset = start;
      const bytes = handle.readBytes(length);
      if (bytes.byteLength !== length) {
        throw new Error('That video file could not be read safely.');
      }
      return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? bytes.buffer : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    } finally {
      handle.close();
    }
  }
  const response = await fetch(record.sourceUri);
  if (!response.ok) throw new Error('That video file could not be read safely.');
  const bytes = (await response.arrayBuffer()).slice(start, end);
  if (bytes.byteLength !== length) {
    throw new Error('That video file could not be read safely.');
  }
  return bytes;
}

function uploadVideoPart(
  record: VideoUploadRecord,
  partNumber: number,
  url: string,
  bytes: ArrayBuffer,
  baseBytes: number,
  controller: AbortController,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let lastSavedAt = 0;
    let lastEmittedAt = 0;
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      if (timeout !== undefined) clearTimeout(timeout);
      controller.signal.removeEventListener('abort', abort);
      xhr.upload.onprogress = null;
      xhr.onload = xhr.onerror = xhr.onabort = xhr.ontimeout = null;
      callback();
    };
    const abort = () => {
      finish(() => reject(new Error('upload_aborted')));
      try { xhr.abort(); } catch { /* already settled */ }
    };
    const partTimeoutMs = 10 * 60 * 1000;
    try {
      if (controller.signal.aborted) {
        finish(() => reject(new Error('upload_aborted')));
        return;
      }
      controller.signal.addEventListener('abort', abort, { once: true });
      xhr.open('PUT', url);
      xhr.timeout = partTimeoutMs;
      xhr.setRequestHeader('Content-Type', record.mimeType);
      xhr.upload.onprogress = event => {
        if (settled || !event.lengthComputable || event.total <= 0 || controller.signal.aborted
          || !isCurrentAccount(record.accountId)) return;
        const now = Date.now();
        if (now - lastEmittedAt < 120 && event.loaded < event.total) return;
        const list = recordsByAccount.get(record.accountId);
        if (!list) return;
        const index = list.findIndex(item => item.clientMessageId === record.clientMessageId);
        if (index < 0) return;
        const current = list[index];
        if (!current || current.pausedByUser || current.state === 'cancelled' || current.state === 'done') return;
        const updated: VideoUploadRecord = {
          ...current,
          bytesUploaded: Math.min(record.sourceBytes, Math.max(current.bytesUploaded, baseBytes + event.loaded)),
          state: 'uploading',
          updatedAt: Date.now(),
        };
        if (updated.bytesUploaded === current.bytesUploaded) return;
        lastEmittedAt = now;
        list[index] = updated;
        if (now - lastSavedAt > 3000) {
          lastSavedAt = now;
          void persist(record.accountId); // persist emits once
        } else emit(record.accountId);
      };
      xhr.onload = () => finish(() => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
          return;
        }
        let body: Record<string, unknown> = {};
        try { body = videoResponseObject(JSON.parse(xhr.responseText)); } catch { /* plain error body */ }
        const error = new Error(typeof body.error === 'string' ? body.error : 'Video upload could not continue.') as Error & {
          status?: number;
          code?: string;
          retryable?: boolean;
          receivedParts?: number[];
        };
        error.status = xhr.status;
        error.code = typeof body.code === 'string' ? body.code : undefined;
        error.retryable = body.retryable === true ? true : undefined;
        error.receivedParts = Array.isArray(body.receivedParts) ? body.receivedParts as number[] : undefined;
        reject(error);
      });
      xhr.onerror = () => finish(() => reject(new Error('Video upload will resume automatically.')));
      xhr.onabort = () => finish(() => reject(new Error('upload_aborted')));
      xhr.ontimeout = () => finish(() => reject(new Error('Video upload will resume automatically.')));
      if (controller.signal.aborted) {
        finish(() => reject(new Error('upload_aborted')));
        return;
      }
      // Independent deadline: some native transports never deliver an
      // ontimeout/onabort event, including after an explicit pause.
      timeout = setTimeout(() => {
        finish(() => reject(new Error('Video upload will resume automatically.')));
        try { xhr.abort(); } catch { /* already settled */ }
      }, partTimeoutMs);
      xhr.send(bytes);
    } catch (error) {
      finish(() => reject(error));
    }
  });
}

// Normal foreground upload only. Parts go one by one while the
// app is open. Leaving or closing the app stops this work, and
// opening the app again resumes from the parts already received.
const MAX_EXPIRED_SESSION_RESETS = 1;
const MAX_TOTAL_EXPIRED_RESETS = 3;

async function runForegroundUpload(record: VideoUploadRecord, initialResetCount = 0): Promise<void> {
  if (!isCurrentAccount(record.accountId)) throw new Error('account_changed');
  if (isPermanentVideoUploadFailure(record)) return;
  const controller = new AbortController();
  uploadControllers.set(record.clientMessageId, controller);
  try {
    let current = record;
    let resetCount = initialResetCount;
    const resetUploadIds = new Set<string>();
    while (true) {
      if (isCancelledRecord(await currentRecord(current.accountId, current.clientMessageId))) {
        throw new Error('cancelled');
      }
      const session = await createSession(current, controller.signal);
      const live = await currentRecord(current.accountId, current.clientMessageId);
      if (isCancelledRecord(live)) {
        await deleteUploadSession(current, session.uploadId);
        throw new Error('cancelled');
      }
      // Resuming or resetting starts from the server’s confirmed parts. Each
      // successful new part is unique within this session: count it once.
      let confirmedBytes = receivedVideoBytes(current, session.receivedParts);
      const updated = await updateRecord(current.accountId, current.clientMessageId, {
        uploadId: session.uploadId,
        receivedParts: session.receivedParts,
        bytesUploaded: confirmedBytes,
        state: live!.pausedByUser ? 'paused' : 'uploading',
        error: undefined,
      });
      if (!updated || updated.state === 'cancelled') {
        await deleteUploadSession(current, session.uploadId);
        throw new Error('cancelled');
      }
      current = updated;
      if (current.pausedByUser) return;
      const received = new Set(session.receivedParts);
      let restartedSession = false;
      for (let partNumber = 1; partNumber <= current.partCount; partNumber += 1) {
        if (received.has(partNumber)) continue;
        const beforePart = await currentRecord(current.accountId, current.clientMessageId);
        if (isCancelledRecord(beforePart)) throw new Error('cancelled');
        if (beforePart!.pausedByUser) return;
        if (!isCurrentAccount(current.accountId)) throw new Error('account_changed');
        const bytes = await readVideoPart(current, partNumber);
        if (!isCurrentAccount(current.accountId)) throw new Error('account_changed');
        try {
          await uploadVideoPart(
            current,
            partNumber,
            session.partUrls[partNumber - 1]!,
            bytes,
            confirmedBytes,
            controller,
          );
        } catch (error) {
          const afterPart = await currentRecord(current.accountId, current.clientMessageId);
          if (isCancelledRecord(afterPart)) throw new Error('cancelled');
          if (afterPart!.pausedByUser || controller.signal.aborted) return;
          if (isExpiredVideoSession(error) && current.uploadId) {
            if (resetCount >= MAX_EXPIRED_SESSION_RESETS || resetUploadIds.has(current.uploadId)
              || (afterPart!.expiredSessionResets ?? 0) >= MAX_TOTAL_EXPIRED_RESETS) throw error;
            resetUploadIds.add(current.uploadId);
            resetCount += 1;
            const refreshed = await resetExpiredVideoSession(current);
            if (refreshed) { current = refreshed; restartedSession = true; break; }
          }
          throw error;
        }
        received.add(partNumber);
        confirmedBytes = Math.min(current.sourceBytes, confirmedBytes + Math.max(0, videoPartBytes(current, partNumber)));
        const receivedParts = [...received].sort((a, b) => a - b);
        const next = await updateRecord(current.accountId, current.clientMessageId, {
          receivedParts,
          bytesUploaded: confirmedBytes,
          state: 'uploading',
          error: undefined,
        });
        if (!next || next.state === 'cancelled') throw new Error('cancelled');
        current = next;
        if (current.pausedByUser) return;
      }
      if (restartedSession) continue;
      try {
        await completeOnServer(current, controller.signal);
        return;
      } catch (error) {
        if (isExpiredVideoSession(error) && current.uploadId) {
          if (resetCount >= MAX_EXPIRED_SESSION_RESETS || resetUploadIds.has(current.uploadId)
            || (current.expiredSessionResets ?? 0) >= MAX_TOTAL_EXPIRED_RESETS) throw error;
          resetUploadIds.add(current.uploadId);
          resetCount += 1;
          const refreshed = await resetExpiredVideoSession(current);
          if (refreshed) { current = refreshed; continue; }
        }
        const receivedParts = (error as { receivedParts?: number[] })?.receivedParts;
        if (!receivedParts || current.attempts >= 5) throw error;
        const next = await currentRecord(current.accountId, current.clientMessageId);
        if (!next || next.state === 'cancelled' || next.pausedByUser) throw error;
        current = { ...next, receivedParts, attempts: current.attempts + 1, state: 'uploading' };
      }
    }
  } finally {
    if (uploadControllers.get(record.clientMessageId) === controller) {
      uploadControllers.delete(record.clientMessageId);
    }
  }
}

function isExpiredVideoSession(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const status = errorStatus(error);
  const code = (error as { code?: string }).code;
  if (status === 404 && /video upload not found/i.test(error.message)) return true;
  if (status === 410 && (code === 'upload_expired' || /video upload expired/i.test(error.message))) return true;
  return false;
}

async function resetExpiredVideoSession(record: VideoUploadRecord): Promise<VideoUploadRecord | null> {
  if (!isCurrentAccount(record.accountId) || !record.uploadId) return null;
  const live = await currentRecord(record.accountId, record.clientMessageId);
  if (!live || live.state === 'done' || isCancelledRecord(live) || live.pausedByUser || live.uploadId !== record.uploadId) return null;
  return updateRecord(record.accountId, record.clientMessageId, {
    uploadId: undefined, receivedParts: [], bytesUploaded: 0, state: 'preparing',
    expiredSessionResets: (live.expiredSessionResets ?? 0) + 1,
    permanentFailure: undefined, missingSource: undefined, error: undefined,
  });
}

function startForegroundUpload(record: VideoUploadRecord, initialResetCount = 0): Promise<void> {
  const existing = activeUploads.get(record.clientMessageId);
  if (existing) return existing;
  const job = withUploadSlot(async () => {
    const live = await currentRecord(record.accountId, record.clientMessageId);
    if (!live || live.pausedByUser || live.state === 'done' || live.state === 'cancelled') return;
    if (live.uploadId && normalizeReceivedParts(live.receivedParts, live.partCount).length >= live.partCount) {
      const controller = new AbortController();
      uploadControllers.set(live.clientMessageId, controller);
      try {
        await completeOnServer(live, controller.signal);
        return;
      } catch (error) {
        if (isExpiredVideoSession(error)) {
          if (initialResetCount >= MAX_EXPIRED_SESSION_RESETS
            || (live.expiredSessionResets ?? 0) >= MAX_TOTAL_EXPIRED_RESETS) throw error;
          const refreshed = await resetExpiredVideoSession(live);
          if (refreshed) {
            if (uploadControllers.get(live.clientMessageId) === controller) {
              uploadControllers.delete(live.clientMessageId);
            }
            await runForegroundUpload(refreshed, 1);
          }
          return;
        }
        if (!(error as { receivedParts?: number[] })?.receivedParts) throw error;
        const refreshed = await currentRecord(live.accountId, live.clientMessageId);
        if (!refreshed || refreshed.pausedByUser || refreshed.state === 'cancelled') return;
        if (uploadControllers.get(live.clientMessageId) === controller) {
          uploadControllers.delete(live.clientMessageId);
        }
        await runForegroundUpload(refreshed, initialResetCount);
        return;
      } finally {
        if (uploadControllers.get(live.clientMessageId) === controller) {
          uploadControllers.delete(live.clientMessageId);
        }
      }
    }
    await runForegroundUpload(live, initialResetCount);
  }).catch(error => failRecord(record, error))
    .finally(() => {
      if (activeUploads.get(record.clientMessageId) === job) {
        activeUploads.delete(record.clientMessageId);
      }
      const live = cachedRecord(record.accountId, record.clientMessageId);
      if (live?.state === 'cancelled' && !live.uploadId && !live.messageId) void reconcileCancelledUpload(live);
    });
  activeUploads.set(record.clientMessageId, job);
  return job;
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
  const key = JSON.stringify([input.accountId, input.clientMessageId]);
  if (preparingVideoStarts.has(key)) throw new Error('This video is already being prepared.');
  preparingVideoStarts.add(key);
  try { return await prepareNewVideoUpload(input); }
  finally { preparingVideoStarts.delete(key); }
}

async function prepareNewVideoUpload(input: StartVideoUploadInput): Promise<VideoUploadRecord> {
  if (!isCurrentAccount(input.accountId) || clearedVideoAccounts.has(input.accountId)) throw new Error('Sign in again.');
  const { File, Paths } = await import('expo-file-system');
  const source = new File(input.fileUri);
  const validBytes = (value: unknown): number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
  let knownSourceBytes = 0;
  try { knownSourceBytes = validBytes(source.size); } catch { /* content URI size may be unavailable */ }
  const estimatedBytes = knownSourceBytes || validBytes(input.fileSize);
  if (!estimatedBytes) throw new Error('That video file could not be read safely.');
  if (estimatedBytes > VIDEO_UPLOAD_SOURCE_MAX_BYTES) throw new Error('This video is larger than 500 MB. Please send a smaller video.');
  const available = Number((Paths as unknown as { availableDiskSpace?: number }).availableDiskSpace || 0);
  const needed = Platform.OS === 'ios' ? estimatedBytes * 2 + 100 * 1024 * 1024 : estimatedBytes + 100 * 1024 * 1024;
  if (available > 0 && available < needed) {
    throw new Error('Free some phone storage first. Large video upload needs safe working space.');
  }
  // Prove prior records readable before copying this draft. A
  // storage failure leaves both the previous queue and new draft alone.
  const prior = await hydrateVideoUploads(input.accountId);
  if (!isCurrentAccount(input.accountId) || clearedVideoAccounts.has(input.accountId)) throw new Error('Sign in again.');
  // Do not recopy over a file that a recorded upload or an uncertain
  // native commit may still own.
  if (prior.some(record => record.clientMessageId === input.clientMessageId)
    || opaqueVideoRows.get(input.accountId)?.some(row => row && typeof row === 'object'
      && 'clientMessageId' in row && row.clientMessageId === input.clientMessageId)) {
    throw new Error('This video upload is already saved.');
  }
  if (uncertainVideoRecords.get(input.accountId)?.size) {
    throw new Error('An upload is awaiting storage confirmation. Restart the app and check pending uploads before retrying.');
  }
  const durableUri = await persistQueuedFile(input.fileUri, input.clientMessageId, input.fileName);
  const discardGeneratedCopy = async () => {
    if (durableUri !== input.fileUri) await removeQueuedFile(durableUri);
  };
  if (!isCurrentAccount(input.accountId) || clearedVideoAccounts.has(input.accountId)) {
    await discardGeneratedCopy();
    throw new Error('Sign in again.');
  }
  if (!durableUri.includes('/room-queue/')) {
    throw new Error('Video could not be saved for upload. Free some phone storage and try again.');
  }
  // The actual durable bytes (not picker metadata) define session length
  // and part count. A stale hint used to make the final byte range fail
  // on every retry, or let an oversized file enter the upload queue.
  let sourceBytes = 0;
  try { sourceBytes = validBytes(new File(durableUri).size); } catch { /* unreadable durable copy */ }
  if (!sourceBytes || (knownSourceBytes && sourceBytes !== knownSourceBytes)) {
    await discardGeneratedCopy();
    throw new Error('That video file could not be saved safely. Please select it again.');
  }
  if (sourceBytes > VIDEO_UPLOAD_SOURCE_MAX_BYTES) {
    await discardGeneratedCopy();
    throw new Error('This video is larger than 500 MB. Please send a smaller video.');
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
  if (!isCurrentAccount(input.accountId) || clearedVideoAccounts.has(input.accountId)) {
    await discardGeneratedCopy();
    throw new Error('Sign in again.');
  }
  try {
    await commitNewVideoRecord(record);
  } catch (error) {
    if (error instanceof VideoEnqueueCommitError && error.safeToDiscard) await discardGeneratedCopy();
    throw error;
  }
  if (isCurrentAccount(input.accountId)) void startForegroundUpload(record);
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
  const saved = updateRecord(record.accountId, record.clientMessageId, { state: 'paused', pausedByUser: true });
  uploadControllers.get(record.clientMessageId)?.abort();
  await saved;
}

export async function resumeVideoUpload(record: VideoUploadRecord): Promise<void> {
  if (!isCurrentAccount(record.accountId)) return;
  const cached = cachedRecord(record.accountId, record.clientMessageId);
  const live = cached === undefined
    ? await currentRecord(record.accountId, record.clientMessageId) : cached;
  if (!live || live.state === 'done' || live.state === 'cancelled') return;
  const next = await updateRecord(record.accountId, record.clientMessageId, {
    state: 'preparing',
    pausedByUser: false,
    expiredSessionResets: undefined,
    permanentFailure: undefined,
    missingSource: undefined,
    error: undefined,
  });
  if (!next) return;
  await activeUploads.get(record.clientMessageId)?.catch(() => undefined);
  const ready = await currentRecord(record.accountId, record.clientMessageId);
  if (!ready || ready.state === 'done' || ready.state === 'cancelled' || ready.pausedByUser) return;
  await startForegroundUpload(ready);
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
  // flight, the foreground upload sees the cancelled record when it
  // returns and deletes that session itself.
  const live = await currentRecord(record.accountId, record.clientMessageId);
  const saved = await rememberCancelledUpload(live ?? record);
  uploadControllers.get(record.clientMessageId)?.abort();
  await removeQueuedFile(live?.sourceUri ?? record.sourceUri);
  if (saved) await reconcileCancelledUpload(saved);
}

export async function reconcileVideoUploads(accountId: string): Promise<void> {
  if (!accountId || !isCurrentAccount(accountId) || clearedVideoAccounts.has(accountId)) return;
  if (reconciling) {
    if (reconcilingAccount === accountId) return reconciling;
    return reconciling.catch(() => undefined).then(() => reconcileVideoUploads(accountId));
  }
  reconcilingAccount = accountId;
  reconciling = (async () => {
    // A failed hydration remains retryable on the next foreground
    // or load. Do not launch or persist anything from an unknown queue.
    let records: VideoUploadRecord[];
    try { records = await hydrateVideoUploads(accountId); }
    catch { return; }
    for (const record of records) {
      if (!isCurrentAccount(accountId) || clearedVideoAccounts.has(accountId)) return;
      if (record.state === 'cancelled') { await reconcileCancelledUpload(record); continue; }
      if (record.state === 'done') {
        if (!pendingDoneRemoval.has(record.clientMessageId) || Date.now() - record.updatedAt > 5000) {
          await removeQueuedFile(record.sourceUri);
          await removeRecord(accountId, record.clientMessageId);
        }
        continue;
      }
      if (isPermanentVideoUploadFailure(record)) continue;
      if (record.pausedByUser) continue;
      if (activeUploads.has(record.clientMessageId)) continue;
      try {
        // Hydration is a snapshot. A previous row's slow network
        // operation may have let the user resume, pause or remove this
        // row in the meantime. Do not reconcile an obsolete session.
        if (cachedRecord(accountId, record.clientMessageId) !== record) continue;
        let current = record;
        if (record.uploadId) {
          const status = await api(record.accountId, `/rooms/${record.roomId}/video-uploads/${record.uploadId}`);
          if (!isCurrentAccount(accountId)) return;
          if (cachedRecord(accountId, record.clientMessageId) !== record
            || activeUploads.has(record.clientMessageId)) continue;
          if (status.state === 'complete') {
            const message = status.message as { id?: unknown } | undefined;
            const messageId = typeof message?.id === 'string' && message.id ? message.id
              : typeof status.messageId === 'string' && status.messageId ? status.messageId : undefined;
            await finishRecord(record, messageId);
            continue;
          }
          const receivedParts = normalizeReceivedParts(status.receivedParts, record.partCount);
          const updated = await updateRecord(accountId, record.clientMessageId, {
            receivedParts,
            bytesUploaded: receivedVideoBytes(record, receivedParts),
          });
          if (!updated || updated.pausedByUser) continue;
          current = updated;
          // The same bounded job owns completion as well as part uploads.
        }
        if (activeUploads.has(record.clientMessageId)) continue;
        void startForegroundUpload(current);
      } catch (error) {
        // An old status failure cannot mark a newer in-flight upload
        // failed or schedule a retry over its current session.
        if (cachedRecord(accountId, record.clientMessageId) !== record
          || activeUploads.has(record.clientMessageId)) continue;
        if (error instanceof Error && error.message === 'already_complete') continue;
        if (isExpiredVideoSession(error)) {
          if ((record.expiredSessionResets ?? 0) >= MAX_TOTAL_EXPIRED_RESETS) {
            await failRecord(record, error);
            continue;
          }
          const refreshed = await resetExpiredVideoSession(record);
          if (refreshed) void startForegroundUpload(refreshed, 1);
          continue;
        }
        await failRecord(record, error);
      }
    }
  })().finally(() => { reconciling = null; reconcilingAccount = ''; });
  return reconciling;
}

/**
 * Account deletion clear for video uploads. Records and source
 * files used to survive account deletion on the phone and a
 * foreground upload could keep running for a gone account.
 * Every record is stamped cancelled first so a finish already
 * in flight unsends instead of keeping its message. Uploads
 * abort and retry timers clear. Other accounts keep
 * their uploads untouched.
 */
export async function clearVideoUploadsForAccount(accountId: string): Promise<void> {
  if (!accountId) return;
  clearedVideoAccounts.add(accountId);
  const records = await hydrateVideoUploads(accountId).catch(() => [] as VideoUploadRecord[]);
  for (const record of records) {
    cancelledVideoClientIds.add(record.clientMessageId);
    pendingDoneRemoval.delete(record.clientMessageId);
    const doneTimer = pendingDoneTimers.get(record.clientMessageId);
    if (doneTimer) { clearTimeout(doneTimer); pendingDoneTimers.delete(record.clientMessageId); }
    const cancelKey = cancelledRetryKey(record);
    const cancelRetry = retryTimers.get(cancelKey);
    if (cancelRetry) clearTimeout(cancelRetry);
    retryTimers.delete(cancelKey);
    cancelledRetryAttempts.delete(cancelKey);
    const retry = retryTimers.get(record.clientMessageId);
    if (retry) { clearTimeout(retry); retryTimers.delete(record.clientMessageId); }
  }
  recordsByAccount.set(accountId, []);
  opaqueVideoRows.delete(accountId);
  emit(accountId);
  for (const record of records) uploadControllers.get(record.clientMessageId)?.abort();
  await Promise.all(records.map(record => activeUploads.get(record.clientMessageId)?.catch(() => undefined)));
  await persistChains.get(accountId)?.catch(() => undefined);
  await AsyncStorage.removeItem(storageKey(accountId)).catch(() => undefined);
  const uncertain = uncertainVideoRecords.get(accountId);
  uncertainVideoRecords.delete(accountId);
  const sources = new Set([...records, ...(uncertain?.values() ?? [])].map(record => record.sourceUri));
  await Promise.all([...sources].map(uri => removeQueuedFile(uri)));
}
