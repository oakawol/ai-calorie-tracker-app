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
