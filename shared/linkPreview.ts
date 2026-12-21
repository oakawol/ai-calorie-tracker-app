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
// parser, the room library link list and the server: sentence
// punctuation goes one character at a time, a closing bracket
// balanced inside the link stays, and an unbalanced closing
// bracket goes even when punctuation follows it. Bracket counts
// are taken once, so a long tail of brackets or punctuation
// trims in one pass instead of recounting the whole link for
// every character. Markdown emphasis tails and an unmatched
// opening bracket at the very end are sentence wrapping too.
const LINK_BRACKET_PAIRS: Record<string, string> = {
  ')': '(', ']': '[', '}': '{',
  '）': '（', '］': '［', '｝': '｛',
  '】': '【', '〉': '〈', '》': '《', '」': '「', '』': '『',
};
const LINK_OPENERS = new Set(Object.values(LINK_BRACKET_PAIRS));
const LINK_CLOSER_FOR: Record<string, string> = Object.fromEntries(
  Object.entries(LINK_BRACKET_PAIRS).map(([close, open]) => [open, close]),
);
const LINK_SENTENCE_TAIL = new Set(
  '.,!?;:\'"”’»›…。！？；：、।؟،·`~*\\|'.split(''),
);

export function trimChatLinkTail(candidate: string): string {
  const counts = new Map<string, number>();
  for (const char of candidate) {
    if (LINK_OPENERS.has(char) || LINK_BRACKET_PAIRS[char]) {
      counts.set(char, (counts.get(char) ?? 0) + 1);
    }
  }
  let end = candidate.length;
  while (end > 0) {
    const tail = candidate[end - 1]!;
    if (LINK_SENTENCE_TAIL.has(tail)) { end -= 1; continue; }
    const open = LINK_BRACKET_PAIRS[tail];
    if (open) {
      if ((counts.get(tail) ?? 0) <= (counts.get(open) ?? 0)) break;
      counts.set(tail, (counts.get(tail) ?? 0) - 1);
      end -= 1;
      continue;
    }
    if (LINK_OPENERS.has(tail)) {
      const close = LINK_CLOSER_FOR[tail]!;
      if ((counts.get(tail) ?? 0) <= (counts.get(close) ?? 0)) break;
      counts.set(tail, (counts.get(tail) ?? 0) - 1);
      end -= 1;
      continue;
    }
    break;
  }
  return candidate.slice(0, end);
}

// One eligibility gate for every chat link surface. Rich
// text links and preview links must agree on what may open.
export function eligibleChatLinkUrl(candidate: string): string | null {
  try {
    const parsed = new URL(candidate);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return null;
    const defaultPort = parsed.protocol === 'https:' ? '443' : '80';
    if (parsed.port && parsed.port !== defaultPort) return null;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (!host || PRIVATE_HOST.test(host)) return null;
    // Private ranges only match IP shaped hosts. A plain
    // prefix test blocked real hostnames like fda.gov and
    // fcbarcelona.com and 10.example.com. CGNAT shared
    // space and every IPv4 mapped form stay out too. That
    // matches the server gate for mapped addresses.
    if (/^(0|10|127)\.\d+\.\d+\.\d+$/.test(host) || /^169\.254\.\d+\.\d+$/.test(host) ||
        /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host) || /^192\.168\.\d+\.\d+$/.test(host) ||
        host === '::1' || host.startsWith('::ffff:') || host.startsWith('fe80:') ||
        (host.includes(':') && /^f[cd][0-9a-f]{0,2}:/.test(host))) return null;
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

export function firstChatLinkUrl(text: string): string | null {
  // First eligible link wins. An ineligible first link, a
  // local address, credentials or a nonstandard port, used
  // to block the preview for a public second link in the
  // same message.
  for (const match of String(text || '').matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    const eligible = eligibleChatLinkUrl(trimChatLinkTail(match[0]));
    if (eligible) return eligible;
  }
  return null;
}

export function loadingChatLinkPreview(text: string): ChatLinkPreview | undefined {
  const url = firstChatLinkUrl(text);
  if (!url) return undefined;
  let host = '';
  try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return undefined; }
  return { status: 'loading', url, host };
}

// Identity of one preview generation for image caching. An edit
// to a new link, or a refetch of the same link, changes this.
export function linkPreviewImageVersion(preview?: ChatLinkPreview | null): string {
  if (!preview) return '';
  return [preview.url || '', preview.finalUrl || '', preview.fetchedAt || 0].join('|');
}

export function linkPreviewStatus(preview?: ChatLinkPreview | null): 'loading' | 'ready' | 'fallback' | null {
  if (!preview) return null;
  if (preview.status) return preview.status;
  return preview.title ? 'ready' : 'fallback';
}
