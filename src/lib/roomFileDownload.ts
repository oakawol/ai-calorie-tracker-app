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
      const { File } = await import('expo-file-system');
      const file = new File(fileUri);
      const byteLength = file.size ?? 0;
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
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { headers, signal: controller.signal });
    if (!response.ok) throw new Error(unavailableMessage);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const contentType = response.headers.get('content-type');
    return {
      bytes,
      byteLength: bytes.length,
      header: bytes.slice(0, 4096),
      mimeType: contentType ? contentType.split(';')[0] || null : null,
    };
  } finally {
    clearTimeout(timer);
  }
}
