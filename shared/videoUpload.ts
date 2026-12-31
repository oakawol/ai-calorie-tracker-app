export const VIDEO_UPLOAD_SOURCE_MAX_BYTES = 500 * 1024 * 1024;
export const VIDEO_UPLOAD_PART_BYTES = 8 * 1024 * 1024;
export const VIDEO_STORED_TARGET_BYTES = 100 * 1024 * 1024;

export type VideoUploadState =
  | 'preparing'
  | 'uploading'
  | 'paused'
  | 'processing'
  | 'failed'
  | 'done'
  | 'cancelled';

export interface VideoUploadRecord {
  accountId: string;
  clientMessageId: string;
  uploadId?: string;
  roomId: string;
  sourceUri: string;
  sourceBytes: number;
  mimeType: string;
  fileName: string;
  caption: string;
  replyTo?: string;
  durationMs: number;
  filter?: string;
  filterIntensity?: number;
  lensStash?: string;
  quality: 'best' | 'compact';
  state: VideoUploadState;
  pausedByUser: boolean;
  bytesUploaded: number;
  receivedParts: number[];
  partCount: number;
  attempts: number;
  expiredSessionResets?: number;
  error?: string;
  messageId?: string;
  createdAt: number;
  updatedAt: number;
}

export function normalizeReceivedParts(parts: unknown, partCount: number): number[] {
  if (!Array.isArray(parts) || !Number.isFinite(partCount) || partCount < 1) return [];
  const limit = Math.floor(partCount);
  const unique = new Set<number>();
  for (const part of parts) {
    if (typeof part !== 'number' || !Number.isInteger(part) || part < 1 || part > limit) continue;
    unique.add(part);
  }
  return [...unique].sort((a, b) => a - b);
}

export function videoUploadPartCount(totalBytes: number): number {
  return Math.max(1, Math.ceil(Math.max(0, totalBytes) / VIDEO_UPLOAD_PART_BYTES));
}

export function videoUploadProgress(record: Pick<VideoUploadRecord, 'bytesUploaded' | 'sourceBytes' | 'state'>): number {
  if (record.state === 'processing' || record.state === 'done') return 1;
  if (!Number.isFinite(record.sourceBytes) || record.sourceBytes <= 0 || !Number.isFinite(record.bytesUploaded)) return 0;
  return Math.min(1, Math.max(0, record.bytesUploaded / record.sourceBytes));
}

export function parseVideoUploadRecords(
  raw: string | null,
  options?: { strictEnvelope?: boolean; preserveUnrecognized?: (row: unknown) => void },
): VideoUploadRecord[] {
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) throw new Error('Not a video upload list.');
    return parsed.filter((item): item is VideoUploadRecord => {
      const record = item as Partial<VideoUploadRecord> | null;
      const readable = record !== null && typeof record === 'object' && typeof record.accountId === 'string'
        && typeof record.clientMessageId === 'string'
        && typeof record.roomId === 'string'
        && typeof record.sourceUri === 'string'
        && typeof record.sourceBytes === 'number'
        && record.sourceBytes > 0
        && record.sourceBytes <= VIDEO_UPLOAD_SOURCE_MAX_BYTES
        && typeof record.mimeType === 'string'
        && typeof record.fileName === 'string';
      if (!readable) options?.preserveUnrecognized?.(item);
      return readable;
    }).map(record => {
      const partCount = record.partCount || videoUploadPartCount(record.sourceBytes);
      return {
        ...record,
        caption: record.caption || '',
        durationMs: record.durationMs || 0,
        quality: record.quality === 'compact' ? 'compact' : 'best',
        state: record.state || 'uploading',
        pausedByUser: record.pausedByUser === true,
        bytesUploaded: Math.min(record.sourceBytes, Math.max(0, record.bytesUploaded || 0)),
        receivedParts: normalizeReceivedParts(record.receivedParts, partCount),
        partCount,
        attempts: record.attempts || 0,
        expiredSessionResets: typeof record.expiredSessionResets === 'number' && Number.isFinite(record.expiredSessionResets)
          ? Math.max(0, Math.floor(record.expiredSessionResets))
          : undefined,
        createdAt: record.createdAt || Date.now(),
        updatedAt: record.updatedAt || Date.now(),
      };
    });
  } catch {
    // A forgiving display/migration parser must not give the durable
    // writer permission to replace an unreadable queue with a new draft.
    if (options?.strictEnvelope) throw new Error('Saved video uploads could not be read. Please try again.');
    return [];
  }
}

// A 401 is not permanent: the session expired, not the video. The
// record stays retryable and resumes after signing in again,
// exactly like a queued message send.
export function isPermanentVideoUploadStatus(status: number | undefined): boolean {
  return status === 400 || status === 403 || status === 404 || status === 409
    || status === 410 || status === 413 || status === 422;
}
