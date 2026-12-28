import { runUntilInterrupted } from './requestDeadline';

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
  fileExists?: (fileUri: string) => Promise<boolean>;
}

const MISSING_LOCAL_FILE_MESSAGE = 'That queued file is no longer on this phone.';

function isMissingLocalFileError(error: unknown): boolean {
  const detail = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '');
  return /enoent|no such file|file does not exist|file not found|missing file|queued file is no longer on this phone|couldn't be opened.*no such file|failed to find.*file/i.test(detail);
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

async function defaultFileExists(fileUri: string): Promise<boolean> {
  const { File } = await import('expo-file-system');
  return new File(fileUri).exists !== false;
}

async function uploadWithRequest(
  input: RoomFileUploadInput,
  readFileBytes: (fileUri: string) => Promise<ArrayBuffer>,
  signal: AbortSignal,
  check: () => void,
): Promise<Record<string, unknown>> {
  check();
  const bytes = await readFileBytes(input.fileUri).catch(error => {
    if (isMissingLocalFileError(error)) throw uploadError(MISSING_LOCAL_FILE_MESSAGE);
    throw error;
  });
  // A local/content URI reader can resolve after the queue has already retried.
  check();
  const xhr = new XMLHttpRequest();
  const abort = () => { try { xhr.abort(); } catch { /* already closed */ } };
  try {
    return await new Promise<Record<string, unknown>>((resolve, reject) => {
      xhr.open('POST', input.url);
      xhr.timeout = input.timeoutMs;
      for (const [name, value] of Object.entries(input.headers)) xhr.setRequestHeader(name, value);
      xhr.upload.onprogress = event => {
        if (!signal.aborted && event.lengthComputable && event.total > 0) input.onProgress(event.loaded / event.total);
      };
      xhr.onload = () => {
        try {
          check();
          resolve(parseUploadBody(xhr.responseText, xhr.status, input.messages.failed));
        } catch (error) {
          reject(error);
        }
      };
      xhr.onerror = () => reject(uploadError(input.messages.unreachable));
      xhr.onabort = () => reject(uploadError(input.messages.cancelled));
      xhr.ontimeout = () => reject(uploadError(input.messages.timedOut));
      signal.addEventListener('abort', abort, { once: true });
      xhr.send(bytes);
    });
  } finally {
    signal.removeEventListener('abort', abort);
    xhr.upload.onprogress = null;
  }
}

export async function uploadRoomFile(
  input: RoomFileUploadInput,
  deps: RoomFileUploadDeps = {},
): Promise<Record<string, unknown>> {
  // One deadline covers metadata lookup, local byte reads, native dispatch,
  // and compatibility fallback; switching transports never restarts it.
  return runUntilInterrupted((signal, check) => uploadWithTransport(input, deps, signal, check),
    input.timeoutMs, undefined, input.messages.timedOut);
}

async function uploadWithTransport(
  input: RoomFileUploadInput,
  deps: RoomFileUploadDeps,
  signal: AbortSignal,
  check: () => void,
): Promise<Record<string, unknown>> {
  const readFileBytes = deps.readFileBytes ?? defaultReadFileBytes;
  const fallback = () => uploadWithRequest(input, readFileBytes, signal, check);
  if (!input.fileUri.startsWith('file://')) return fallback();
  const legacy = await (deps.loadLegacy ?? defaultLoadLegacy)().catch(() => null);
  check();
  if (!legacy?.createUploadTask || !legacy.FileSystemUploadType || !legacy.FileSystemSessionType) {
    return fallback();
  }
  let expectedBytes: number | undefined;
  if (deps.fileExists) {
    const exists = await deps.fileExists(input.fileUri).catch(() => true);
    if (!exists) throw uploadError(MISSING_LOCAL_FILE_MESSAGE);
  } else if (deps.fileSize) {
    expectedBytes = await deps.fileSize(input.fileUri).catch(() => 0);
    check();
    if (expectedBytes <= 0) {
      const exists = await defaultFileExists(input.fileUri).catch(() => true);
      if (!exists) throw uploadError(MISSING_LOCAL_FILE_MESSAGE);
    }
  } else {
    const exists = await defaultFileExists(input.fileUri).catch(() => true);
    if (!exists) throw uploadError(MISSING_LOCAL_FILE_MESSAGE);
  }
  check();
  if (expectedBytes === undefined) {
    expectedBytes = await (deps.fileSize ?? defaultFileSize)(input.fileUri).catch(() => 0);
  }
  check();
  let active = true;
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
        if (!active || signal.aborted) return;
        const total = data.totalBytesExpectedToSend > 0 ? data.totalBytesExpectedToSend : expectedBytes;
        if (total > 0) input.onProgress(Math.min(1, Math.max(0, data.totalBytesSent / total)));
      },
    );
  } catch (error) {
    if (isMissingLocalFileError(error)) throw uploadError(MISSING_LOCAL_FILE_MESSAGE);
    return fallback();
  }
  const abort = () => {
    try { void task.cancelAsync().catch(() => undefined); } catch { /* already closed */ }
  };
  let result: LegacyUploadResult | undefined | null;
  try {
    signal.addEventListener('abort', abort, { once: true });
    result = await task.uploadAsync();
    check();
  } catch (error) {
    active = false;
    signal.removeEventListener('abort', abort);
    check();
    if (error instanceof Error && (error as { status?: number }).status !== undefined) throw error;
    if (isMissingLocalFileError(error)) throw uploadError(MISSING_LOCAL_FILE_MESSAGE);
    // An older native binary without the upload task fails
    // before any byte is sent so the old request is safe here.
    const detail = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '');
    if (/unavailability|uploadTaskStartAsync|not available/i.test(detail)) {
      return fallback();
    }
    throw uploadError(input.messages.unreachable);
  } finally {
    active = false;
    signal.removeEventListener('abort', abort);
  }
  if (!result) throw uploadError(input.messages.cancelled);
  return parseUploadBody(result.body, result.status, input.messages.failed);
}
