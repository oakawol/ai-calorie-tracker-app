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
export async function fetchOpenAiChatCompletions(input: {
  baseUrl: string;
  key: string;
  body: Record<string, unknown>;
  tokenLimit: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<OpenAiChatResult> {
  const send = async (completionName: boolean): Promise<OpenAiChatResult> => {
    const response = await (input.fetchImpl ?? fetch)(`${input.baseUrl}/chat/completions`, {
      method: 'POST',
      signal: input.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${input.key}` },
      body: JSON.stringify(openAiBodyWithTokenLimit(input.body, input.tokenLimit, completionName)),
    });
    // Only a 400 body is read, and only to look for the token
    // field name. Other error bodies stay unread.
    const text = response.ok || response.status === 400
      ? (await response.text()).slice(0, response.ok ? undefined : 65536)
      : '';
    return { ok: response.ok, status: response.status, text };
  };
  const first = await send(false);
  if (first.ok || !openAiNeedsCompletionTokenLimit(first.status, first.text)) return first;
  return send(true);
}
