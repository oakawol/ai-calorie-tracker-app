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

export function firstChatLinkUrl(text: string): string | null {
  const match = String(text || '').match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  let candidate = match[0];
  for (;;) {
    const trimmed = candidate.replace(/[)\].,!?;:'"”’]+$/g, '');
    if (trimmed === candidate) break;
    if (candidate.endsWith(')') &&
        (candidate.match(/\(/g) || []).length >= (candidate.match(/\)/g) || []).length) break;
    candidate = trimmed;
  }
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
