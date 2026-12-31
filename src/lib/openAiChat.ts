import {
  openAiBodyWithTokenLimit,
  openAiNeedsCompletionTokenLimit,
} from '../../shared/openAiContent';

export interface OpenAiChatResult {
  ok: boolean;
  status: number;
  text: string;
  tooLarge?: boolean;
}

/**
 * One chat completion request for a user provider. The old token
 * limit name goes first because most compatible providers accept
 * it. Only a plain provider error naming the completion token
 * field earns one retry with that name, so a bad key, model or
 * photo is never billed twice. The error body is read only for
 * that field name check and is never shown or logged.
 */
const DEFAULT_MAX_RESPONSE_CHARS = 262144;
const MAX_ERROR_CHARS = 65536;

// A discarded response may still be receiving bytes, even when fetch
// ignored AbortSignal. Never wait for native cancellation to settle.
export function discardResponseBody(response: Response): void {
  try { void response.body?.cancel?.()?.catch?.(() => undefined); } catch { /* already closed */ }
}

async function readBoundedText(response: Response, maxChars: number, signal?: AbortSignal): Promise<string | null> {
  const contentLengthHeader = response.headers?.get?.('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxChars * 4) {
      discardResponseBody(response);
      return null;
    }
  }
  // getReader() locks the response; keep it unread for the text() fallback.
  const reader = typeof TextDecoder === 'undefined' ? undefined : response.body?.getReader?.();
  if (!reader) {
    const raw = await response.text();
    return raw.length > maxChars ? raw.slice(0, maxChars) : raw;
  }
  const decoder = new TextDecoder('utf-8');
  let result = '';
  let cancelled = false;
  let released = false;
  const release = () => {
    if (released) return;
    try { reader.releaseLock?.(); released = true; } catch { /* try again in finally */ }
  };
  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    try { void reader.cancel?.()?.catch?.(() => undefined); } catch { /* already closed */ }
    release();
  };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    if (signal?.aborted) cancel();
    while (!cancelled && result.length < maxChars) {
      const { done, value } = await reader.read();
      if (cancelled || done) break;
      if (value) {
        // A transport may put the whole response in one chunk. Decode small
        // views, not a multi-MiB string we would immediately truncate.
        for (let offset = 0; offset < value.byteLength; offset += 16384) {
          const view = value.byteLength <= 16384 ? value : value.subarray(offset, offset + 16384);
          result += decoder.decode(view, { stream: true });
          if (result.length >= maxChars) {
            result = result.slice(0, maxChars);
            cancel();
            break;
          }
        }
      }
    }
    if (!cancelled && result.length < maxChars) {
      result += decoder.decode();
    }
  } finally {
    signal?.removeEventListener('abort', cancel);
    release();
  }
  return result.length > maxChars ? result.slice(0, maxChars) : result;
}

// Read one character beyond the scan cap: a valid JSON prefix in an
// oversized reply must not be accepted as the full provider response.
export async function readScannerReply(response: Response, signal: AbortSignal): Promise<string> {
  const text = await readBoundedText(response, DEFAULT_MAX_RESPONSE_CHARS + 1, signal);
  if (text === null || text.length > DEFAULT_MAX_RESPONSE_CHARS) throw new RangeError('Scanner reply is too large.');
  return text;
}

export class OpenAiRequestSizeError extends Error {}

export async function fetchOpenAiChatCompletions(input: {
  baseUrl: string;
  key: string;
  body: Record<string, unknown>;
  tokenLimit: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  maxChars?: number;
  maxRequestChars?: number;
}): Promise<OpenAiChatResult> {
  const maxOkChars = typeof input.maxChars === 'number' && Number.isFinite(input.maxChars) && input.maxChars > 0
    ? Math.floor(input.maxChars)
    : DEFAULT_MAX_RESPONSE_CHARS;
  const assertActive = () => { if (input.signal?.aborted) throw new Error('Request cancelled.'); };
  const send = async (completionName: boolean): Promise<OpenAiChatResult> => {
    assertActive();
    const body = JSON.stringify(openAiBodyWithTokenLimit(input.body, input.tokenLimit, completionName));
    if (input.maxRequestChars !== undefined && body.length > input.maxRequestChars) {
      throw new OpenAiRequestSizeError('Request is too large.');
    }
    const response = await (input.fetchImpl ?? fetch)(`${input.baseUrl}/chat/completions`, {
      method: 'POST',
      signal: input.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${input.key}` },
      body,
    });
    if (input.signal?.aborted) {
      discardResponseBody(response);
      assertActive();
    }
    // Only a 400 body is read, and only to look for the token
    // field name. Other error bodies stay unread.
    let text = '';
    let tooLarge = false;
    if (response.ok || response.status === 400) {
      // An error prefix is enough to identify the legacy token field; a
      // success must be the complete JSON, never a valid-looking prefix.
      const bounded = await readBoundedText(response, response.ok ? maxOkChars + 1 : MAX_ERROR_CHARS, input.signal);
      if (response.ok && (bounded === null || bounded.length > maxOkChars)) {
        tooLarge = true;
      } else {
        text = bounded ?? '';
      }
    } else {
      discardResponseBody(response);
    }
    // A transport that ignored abort while reading a body must not
    // trigger a second billable request or return a cancelled result.
    assertActive();
    return tooLarge
      ? { ok: response.ok, status: response.status, text, tooLarge: true }
      : { ok: response.ok, status: response.status, text };
  };
  const first = await send(false);
  if (first.ok || !openAiNeedsCompletionTokenLimit(first.status, first.text)) return first;
  return send(true);
}
