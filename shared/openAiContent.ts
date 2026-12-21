export const MAX_OPENAI_MODEL_LENGTH = 200;

/**
 * OpenAI compatible providers return message content either as one
 * string or as an array of parts. A photo answer in array form is
 * still the answer. Only text parts join. Image, audio and other
 * parts never become nutrition text.
 */
export function openAiContentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(part => {
    if (!part || typeof part !== 'object' || Array.isArray(part)) return '';
    const record = part as Record<string, unknown>;
    if (record.type !== undefined && record.type !== 'text' && record.type !== 'output_text') return '';
    return typeof record.text === 'string' ? record.text : '';
  }).join('');
}

/** True when the provider stopped because the token room ran out. */
export function openAiRanOutOfTokens(choice: unknown): boolean {
  if (!choice || typeof choice !== 'object' || Array.isArray(choice)) return false;
  const record = choice as Record<string, unknown>;
  return record.finish_reason === 'length' || record.finishReason === 'length';
}

/**
 * Some newer provider models reject the old token limit name and
 * ask for the completion token name instead. The error body is
 * only checked for those two field names. It is never shown.
 */
export function openAiNeedsCompletionTokenLimit(status: number, bodyText: string): boolean {
  if (status !== 400) return false;
  const text = bodyText.toLowerCase();
  return text.includes('max_completion_tokens')
    && (text.includes('max_tokens') || text.includes('unsupported')
      || text.includes('unrecognized') || text.includes('unknown parameter'));
}

/** The same request body with the token limit name the provider asked for. */
export function openAiBodyWithTokenLimit(
  body: Record<string, unknown>,
  limit: number,
  completionName: boolean,
): Record<string, unknown> {
  const next = { ...body };
  delete next.max_tokens;
  delete next.max_completion_tokens;
  if (completionName) next.max_completion_tokens = limit;
  else next.max_tokens = limit;
  return next;
}

/** Text from one chat completion body, plus the stop reason. */
export function openAiReplyText(payload: unknown): { text: string; ranOut: boolean } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { text: '', ranOut: false };
  }
  const choices = (payload as Record<string, unknown>).choices;
  const first = Array.isArray(choices) ? choices[0] : null;
  if (!first || typeof first !== 'object' || Array.isArray(first)) {
    return { text: '', ranOut: false };
  }
  const message = (first as Record<string, unknown>).message;
  const content = message && typeof message === 'object' && !Array.isArray(message)
    ? (message as Record<string, unknown>).content
    : undefined;
  return { text: openAiContentText(content).trim(), ranOut: openAiRanOutOfTokens(first) };
}
