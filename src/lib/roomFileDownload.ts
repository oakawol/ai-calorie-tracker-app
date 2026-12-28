import { runUntilInterrupted } from './requestDeadline';

// Streaming download for chat media files.
// The native task writes straight to a temp file so a large
// video or original photo never sits whole in JavaScript
// memory. Web and platforms without the native task keep the
// old whole file read as a fallback.
export interface RoomFileDownload {
  bytes?: Uint8Array;
  fileUri?: string;
  byteLength: number;
  header: Uint8Array;
  mimeType: string | null;
  temporary?: boolean;
}

interface LegacyDownloadResult {
  status: number;
  headers?: Record<string, string>;
}

interface LegacyDownloadTask {
  downloadAsync: () => Promise<LegacyDownloadResult | undefined | null>;
  cancelAsync: () => Promise<void>;
}

interface LegacyFileSystem {
  cacheDirectory?: string | null;
  createDownloadResumable?: (
    url: string,
    fileUri: string,
    options?: { headers?: Record<string, string> },
  ) => LegacyDownloadTask;
  deleteAsync?: (uri: string, options?: { idempotent?: boolean }) => Promise<void>;
}

// These callers request a complete media file, never a byte range. A proxy
// may still send 206. Accept it only when the range covers the whole object,
// and verify the downloaded byte length below before publishing a cache URI.
function fullRangeSize(value: string | null | undefined, unavailableMessage: string): number {
  const match = /^bytes\s+0-(\d+)\/(\d+)$/i.exec(value?.trim() || '');
  const total = Number(match?.[2]);
  if (!match || !Number.isSafeInteger(total) || total <= 0 || Number(match[1]) !== total - 1) {
    throw new Error(unavailableMessage);
  }
  return total;
}

// A native bridge may report success after an incomplete write. A 200
// Content-Length describes the bytes we save only without content encoding;
// compressed transfers can legitimately have a different decoded length.
function declaredWholeSize(length: string | null | undefined, encoding: string | null | undefined): number | null {
  if (encoding?.trim() && encoding.trim().toLowerCase() !== 'identity') return null;
  const value = length?.trim();
  if (!value || !/^\d+$/.test(value)) return null;
  const size = Number(value);
  return Number.isSafeInteger(size) ? size : null;
}

// Gallery downloads use the same native HTTP metadata as cached media. Do not
// trust a possibly transformed transfer length for decoded bytes written to disk.
export function declaredRoomDownloadSize(headers?: Record<string, string>): number | null {
  let length: string | undefined;
  let encoding: string | undefined;
  for (const [key, value] of Object.entries(headers ?? {})) {
    if (key.toLowerCase() === 'content-length') length = value;
    else if (key.toLowerCase() === 'content-encoding') encoding = value;
  }
  return declaredWholeSize(length, encoding);
}

let roomDownloadSequence = 0;

export async function downloadRoomFile(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  unavailableMessage: string,
): Promise<RoomFileDownload> {
  const legacy = await import('expo-file-system/legacy').catch(() => null) as LegacyFileSystem | null;
  if (legacy?.cacheDirectory && legacy.createDownloadResumable) {
    const fileUri = `${legacy.cacheDirectory}room-download-${Date.now()}-${++roomDownloadSequence}-${Math.random().toString(36).slice(2)}`;
    const task = legacy.createDownloadResumable(url, fileUri, { headers });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let downloadJob: Promise<LegacyDownloadResult | undefined | null> | null = null;
    let settled = false;
    const deleteTemporary = async () => {
      try { await legacy.deleteAsync?.(fileUri, { idempotent: true }); }
      catch { /* best effort cleanup of this attempt's private file */ }
    };
    try {
      downloadJob = task.downloadAsync();
      void downloadJob.then(() => { settled = true; }, () => { settled = true; });
      const result = await Promise.race([
        downloadJob,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            // Native cancellation can reject, throw, or finish late.
            // None of these may delay the user-facing deadline.
            try { void task.cancelAsync().catch(() => undefined); } catch { /* native task may already be gone */ }
            reject(new Error(unavailableMessage));
          }, timeoutMs);
        }),
      ]);
      if (!result || result.status < 200 || result.status >= 300) {
        throw new Error(unavailableMessage);
      }
      const required = result.status === 206
        ? fullRangeSize(Object.entries(result.headers ?? {}).find(([key]) => key.toLowerCase() === 'content-range')?.[1], unavailableMessage)
        : result.status === 200 ? declaredRoomDownloadSize(result.headers) : null;
      const { File } = await import('expo-file-system');
      const file = new File(fileUri);
      const byteLength = file.size ?? 0;
      if (required !== null && byteLength !== required) throw new Error(unavailableMessage);
      let header = new Uint8Array();
      try {
        const handle = file.open();
        try { header = handle.readBytes(4096); } finally { handle.close(); }
      } catch { /* format falls back to the label */ }
      const contentType = result.headers?.['content-type'] || result.headers?.['Content-Type'] || null;
      return {
        fileUri,
        temporary: true,
        byteLength,
        header,
        mimeType: contentType ? contentType.split(';')[0] || null : null,
      };
    } catch (error) {
      // Delete the current partial file now, then only if abandoned
      // native work is still outstanding, delete again after its actual
      // settlement. A failed/late cancel can create the file after the
      // first cleanup. The unique URI ensures neither cleanup can touch
      // a concurrent retry's successful download.
      void deleteTemporary();
      if (downloadJob && !settled) void downloadJob.then(deleteTemporary, deleteTemporary);
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return runUntilInterrupted(async (signal, check) => {
    const response = await fetch(url, { headers, signal });
    let consumed = false;
    try {
      // A bridge can resolve headers or an in-flight read even after abort.
      // Never start reading an obsolete large video or return its bytes.
      check();
      if (!response.ok) throw new Error(unavailableMessage);
      const encoding = response.headers.get('content-encoding');
      // Cross-origin browser responses can expose Content-Length while hiding
      // Content-Encoding. Without an explicit identity we cannot compare them.
      const sizeVisible = response.type !== 'cors' || !!encoding;
      const required = response.status === 206 ? fullRangeSize(response.headers.get('content-range'), unavailableMessage)
        : response.status === 200 && sizeVisible ? declaredWholeSize(response.headers.get('content-length'), encoding) : null;
      const body = await response.arrayBuffer();
      consumed = true;
      check();
      const bytes = new Uint8Array(body);
      if (required !== null && bytes.byteLength !== required) throw new Error(unavailableMessage);
      const contentType = response.headers.get('content-type');
      return {
        bytes,
        byteLength: bytes.length,
        header: bytes.slice(0, 4096),
        mimeType: contentType ? contentType.split(';')[0] || null : null,
      };
    } finally {
      if (!consumed) {
        try { void response.body?.cancel().catch(() => undefined); } catch { /* bridge may already have closed its stream */ }
      }
    }
  }, timeoutMs, undefined, unavailableMessage);
}
