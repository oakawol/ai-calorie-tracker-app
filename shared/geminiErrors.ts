/**
 * Gemini failures that a retry or a fallback model cannot fix.
 * A rejected key stays rejected, an empty quota stays empty and a
 * dead connection stays dead for the next model on the same host.
 * Retrying only bills the user again and hides the exact reason
 * behind a generic failure, so callers stop at once and show the
 * original message. Transient failures and unreadable answers keep
 * their existing retry and fallback paths.
 */
export type GeminiStopKind = 'auth' | 'quota' | 'connection';

export interface GeminiStopError extends Error {
  geminiStopKind: GeminiStopKind;
}

export function geminiStopError(kind: GeminiStopKind, message: string): GeminiStopError {
  const error = new Error(message) as GeminiStopError;
  error.geminiStopKind = kind;
  return error;
}

export function isGeminiStopError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const kind = (error as { geminiStopKind?: unknown }).geminiStopKind;
  if (kind === 'auth' || kind === 'quota' || kind === 'connection') return true;
  // Plain errors from older paths still stop the retry. The wording
  // is our own fixed copy, never upstream text.
  const message = error instanceof Error ? error.message : '';
  return /could not authorize|rejected this key|quota is unavailable|Could not reach/i.test(message);
}

/** Auth and quota answers stop a model loop. Other answers may fall back. */
export function geminiStatusStopsRetry(status: number): boolean {
  return status === 400 || status === 401 || status === 403 || status === 429;
}
