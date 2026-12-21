// Streaming upload for queued chat files.
// The native task reads the file itself and sends raw bytes
// with progress so a large document or audio file or queued
// video never sits whole in JavaScript memory. The request
// shape stays the same raw body the server already streams
// to disk. Foreground session keeps queue retry meaning the
// same as the old request instead of a background task that
// keeps retrying while the queue starts another copy.
// Platforms without the native task keep the old whole file
// request as a fallback.
export interface RoomFileUploadMessages {
  failed: string;
  unreachable: string;
  cancelled: string;
  timedOut: string;
}

export interface RoomFileUploadInput {
  url: string;
  fileUri: string;
  headers: Record<string, string>;
  timeoutMs: number;
  messages: RoomFileUploadMessages;
  onProgress: (fraction: number) => void;
}

interface LegacyUploadResult {
  status: number;
  body: string;
}

interface LegacyUploadTask {
  uploadAsync: () => Promise<LegacyUploadResult | undefined | null>;
  cancelAsync: () => Promise<void>;
}

interface LegacyFileSystem {
  createUploadTask?: (
    url: string,
    fileUri: string,
    options: Record<string, unknown>,
    callback: (data: { totalBytesSent: number; totalBytesExpectedToSend: number }) => void,
  ) => LegacyUploadTask;
  FileSystemUploadType?: { BINARY_CONTENT: number };
  FileSystemSessionType?: { FOREGROUND: number };
}

export interface RoomFileUploadDeps {
  loadLegacy?: () => Promise<LegacyFileSystem | null>;
  readFileBytes?: (fileUri: string) => Promise<ArrayBuffer>;
  fileSize?: (fileUri: string) => Promise<number>;
}

function uploadError(message: string, status?: number): Error & { status?: number } {
  return Object.assign(new Error(message), status === undefined ? {} : { status });
}

function parseUploadBody(body: string, status: number, failedMessage: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    if (status >= 200 && status < 300 && parsed.message) return parsed;
    throw uploadError(typeof parsed.error === 'string' && parsed.error ? parsed.error : failedMessage, status);
  } catch (error) {
    if (error instanceof Error && (error as { status?: number }).status !== undefined) throw error;
    throw uploadError(failedMessage, status);
  }
}

async function defaultLoadLegacy(): Promise<LegacyFileSystem | null> {
  return import('expo-file-system/legacy').catch(() => null) as Promise<LegacyFileSystem | null>;
}

async function defaultReadFileBytes(fileUri: string): Promise<ArrayBuffer> {
  const { File } = await import('expo-file-system');
  return new File(fileUri).arrayBuffer();
}

async function defaultFileSize(fileUri: string): Promise<number> {
  const { File } = await import('expo-file-system');
  return new File(fileUri).size ?? 0;
}

function uploadWithRequest(
  input: RoomFileUploadInput,
  readFileBytes: (fileUri: string) => Promise<ArrayBuffer>,
): Promise<Record<string, unknown>> {
  return readFileBytes(input.fileUri).then(bytes => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', input.url);
    xhr.timeout = input.timeoutMs;
    for (const [name, value] of Object.entries(input.headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) input.onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      try {
        resolve(parseUploadBody(xhr.responseText, xhr.status, input.messages.failed));
      } catch (error) {
        reject(error);
      }
    };
    xhr.onerror = () => reject(uploadError(input.messages.unreachable));
    xhr.onabort = () => reject(uploadError(input.messages.cancelled));
    xhr.ontimeout = () => reject(uploadError(input.messages.timedOut));
    xhr.send(bytes);
  }));
}

export async function uploadRoomFile(
  input: RoomFileUploadInput,
  deps: RoomFileUploadDeps = {},
): Promise<Record<string, unknown>> {
  const readFileBytes = deps.readFileBytes ?? defaultReadFileBytes;
  // Only a plain local file can stream through the native task.
  // Web blobs and content links keep the old request path.
  if (!input.fileUri.startsWith('file://')) return uploadWithRequest(input, readFileBytes);
  const legacy = await (deps.loadLegacy ?? defaultLoadLegacy)().catch(() => null);
  if (!legacy?.createUploadTask || !legacy.FileSystemUploadType || !legacy.FileSystemSessionType) {
    return uploadWithRequest(input, readFileBytes);
  }
  const expectedBytes = await (deps.fileSize ?? defaultFileSize)(input.fileUri).catch(() => 0);
  let timedOut = false;
  let task: LegacyUploadTask;
  try {
    task = legacy.createUploadTask(
      input.url,
      input.fileUri,
      {
        httpMethod: 'POST',
        uploadType: legacy.FileSystemUploadType.BINARY_CONTENT,
        sessionType: legacy.FileSystemSessionType.FOREGROUND,
        headers: input.headers,
      },
      data => {
        const total = data.totalBytesExpectedToSend > 0 ? data.totalBytesExpectedToSend : expectedBytes;
        if (total > 0) input.onProgress(Math.min(1, Math.max(0, data.totalBytesSent / total)));
      },
    );
  } catch {
    return uploadWithRequest(input, readFileBytes);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      task.uploadAsync(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          void task.cancelAsync().catch(() => undefined);
          reject(uploadError(input.messages.timedOut));
        }, input.timeoutMs);
      }),
    ]);
    if (!result) throw uploadError(timedOut ? input.messages.timedOut : input.messages.cancelled);
    return parseUploadBody(result.body, result.status, input.messages.failed);
  } catch (error) {
    if (timedOut) throw uploadError(input.messages.timedOut);
    if (error instanceof Error && (error as { status?: number }).status !== undefined) throw error;
    // An older native binary without the upload task fails
    // before any byte is sent so the old request is safe here.
    const detail = error instanceof Error ? `${error.name} ${error.message}` : '';
    if (/unavailability|uploadTaskStartAsync|not available/i.test(detail)) {
      return uploadWithRequest(input, readFileBytes);
    }
    throw uploadError(input.messages.unreachable);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
