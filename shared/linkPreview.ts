export interface ChatLinkPreview {
  status?: 'loading' | 'ready' | 'fallback';
  url: string;
  finalUrl?: string;
  host: string;
  siteName?: string;
  title?: string;
  description?: string;
  hasImage?: boolean;
  hasFavicon?: boolean;
  fetchedAt?: number;
}

const PRIVATE_HOST = /^(localhost|.*\.(local|internal|home|lan))$/i;

// Balanced bracket trimmer, same rule as the client rich text
// parser and the server: sentence punctuation goes one character
// at a time, a closing bracket balanced inside the link stays,
// and an unbalanced closing bracket goes even when punctuation
// follows it.
export function trimChatLinkTail(candidate: string): string {
  let end = candidate.length;
  while (end > 0) {
    const tail = candidate[end - 1]!;
    if ('.,!?;:\'"”’'.includes(tail)) { end -= 1; continue; }
    const open = tail === ')' ? '(' : tail === ']' ? '[' : tail === '}' ? '{' : null;
    if (!open) break;
    const slice = candidate.slice(0, end);
    const opens = slice.split(open).length - 1;
    const closes = slice.split(tail).length - 1;
    if (closes <= opens) break;
    end -= 1;
  }
  return candidate.slice(0, end);
}

export function firstChatLinkUrl(text: string): string | null {
  const match = String(text || '').match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  const candidate = trimChatLinkTail(match[0]);
  try {
    const parsed = new URL(candidate);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return null;
    const defaultPort = parsed.protocol === 'https:' ? '443' : '80';
    if (parsed.port && parsed.port !== defaultPort) return null;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (!host || PRIVATE_HOST.test(host)) return null;
    if (/^(0|10|127)\./.test(host) || /^169\.254\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^192\.168\./.test(host) ||
        host === '::1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return null;
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

export function loadingChatLinkPreview(text: string): ChatLinkPreview | undefined {
  const url = firstChatLinkUrl(text);
  if (!url) return undefined;
  let host = '';
  try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return undefined; }
  return { status: 'loading', url, host };
}

export function linkPreviewStatus(preview?: ChatLinkPreview | null): 'loading' | 'ready' | 'fallback' | null {
  if (!preview) return null;
  if (preview.status) return preview.status;
  return preview.title ? 'ready' : 'fallback';
}
