import {
  openAiBodyWithTokenLimit,
  openAiNeedsCompletionTokenLimit,
} from '../../shared/openAiContent';

export interface OpenAiChatResult {
  ok: boolean;
  status: number;
  text: string;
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

async function readBoundedText(response: Response, maxChars: number): Promise<string> {
  const contentLengthHeader = response.headers?.get?.('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxChars * 4) {
      try { void response.body?.cancel?.()?.catch?.(() => undefined); } catch { /* Ignore cancel errors. */ }
      return '';
    }
  }
  const reader = response.body?.getReader?.();
  if (!reader || typeof TextDecoder === 'undefined') {
    const raw = await response.text();
    return raw.length > maxChars ? raw.slice(0, maxChars) : raw;
  }
  const decoder = new TextDecoder('utf-8');
  let result = '';
  let cancelled = false;
  try {
    while (result.length < maxChars) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        result += decoder.decode(value, { stream: true });
        if (result.length >= maxChars) {
          result = result.slice(0, maxChars);
          cancelled = true;
          try { void reader.cancel?.()?.catch?.(() => undefined); } catch { /* Ignore cancel errors. */ }
          break;
        }
      }
    }
    if (!cancelled && result.length < maxChars) {
      result += decoder.decode();
    }
  } finally {
    if (!cancelled) {
      try { reader.releaseLock?.(); } catch { /* Lock already released. */ }
    }
  }
  return result.length > maxChars ? result.slice(0, maxChars) : result;
}

export async function fetchOpenAiChatCompletions(input: {
  baseUrl: string;
  key: string;
  body: Record<string, unknown>;
  tokenLimit: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  maxChars?: number;
}): Promise<OpenAiChatResult> {
  const maxOkChars = typeof input.maxChars === 'number' && Number.isFinite(input.maxChars) && input.maxChars > 0
    ? Math.floor(input.maxChars)
    : DEFAULT_MAX_RESPONSE_CHARS;
  const assertActive = () => { if (input.signal?.aborted) throw new Error('Request cancelled.'); };
  const send = async (completionName: boolean): Promise<OpenAiChatResult> => {
    assertActive();
    const response = await (input.fetchImpl ?? fetch)(`${input.baseUrl}/chat/completions`, {
      method: 'POST',
      signal: input.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${input.key}` },
      body: JSON.stringify(openAiBodyWithTokenLimit(input.body, input.tokenLimit, completionName)),
    });
    assertActive();
    // Only a 400 body is read, and only to look for the token
    // field name. Other error bodies stay unread.
    const text = response.ok
      ? await readBoundedText(response, maxOkChars)
      : response.status === 400
        ? await readBoundedText(response, MAX_ERROR_CHARS)
        : '';
    // A transport that ignored abort while reading a body must not
    // trigger a second billable request or return a cancelled result.
    assertActive();
    return { ok: response.ok, status: response.status, text };
  };
  const first = await send(false);
  if (first.ok || !openAiNeedsCompletionTokenLimit(first.status, first.text)) return first;
  return send(true);
}
