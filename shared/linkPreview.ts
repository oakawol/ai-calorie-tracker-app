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

const PRIVATE_HOST = /^(localhost|.*\.(localhost|local|internal|home|lan))$/i;

// This gate mirrors the server private address gate. Benchmark
// and documentation and multicast space stays out with local
// and reserved space. Only IP shaped hosts use these ranges so
// a public hostname that starts with the same letters still
// opens. IPv6 must sit in global unicast space outside every
// special range the server blocks.
function privateIpv4Host(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4 || parts.some(part => !/^\d+$/.test(part))) return false;
  const octets = parts.map(Number);
  if (octets.some(octet => octet > 255)) return false;
  const [a, b, c] = octets as [number, number, number, number];
  return a === 0 || a === 10 || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0 && c === 0)
    || (a === 192 && b === 0 && c === 2)
    || (a === 192 && b === 88 && c === 99)
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51 && c === 100)
    || (a === 203 && b === 0 && c === 113)
    || a >= 224;
}

function expandIpv6Host(host: string): number[] | null {
  let work = host.split('%')[0] ?? '';
  const tailV4 = work.match(/:(\d+\.\d+\.\d+\.\d+)$/);
  if (tailV4) {
    const octets = tailV4[1]!.split('.').map(Number);
    if (octets.some(octet => octet > 255)) return null;
    const hi = ((octets[0]! << 8) | octets[1]!).toString(16);
    const lo = ((octets[2]! << 8) | octets[3]!).toString(16);
    work = `${work.slice(0, tailV4.index)}:${hi}:${lo}`;
  }
  const halves = work.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if (halves.length === 2 ? missing < 0 : missing !== 0) return null;
  const groups = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right];
  if (groups.length !== 8 || groups.some(group => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return groups.map(group => parseInt(group, 16));
}

function privateIpHost(host: string): boolean {
  if (privateIpv4Host(host)) return true;
  if (!host.includes(':')) return false;
  const groups = expandIpv6Host(host);
  if (!groups) return true;
  const first = groups[0]!;
  const second = groups[1]!;
  if (groups.every(group => group === 0)) return true;
  if (groups.slice(0, 7).every(group => group === 0) && groups[7] === 1) return true;
  if (groups.slice(0, 5).every(group => group === 0) && groups[5] === 0xffff) return true;
  if ((first & 0xe000) !== 0x2000) return true;
  if (first === 0x2001 && (second === 0x0db8 || second === 0x0000
    || (second & 0xfff0) === 0x0010 || (second & 0xfff0) === 0x0020
    || second === 0x0002)) return true;
  if (first === 0x3fff && (second & 0xf000) === 0) return true;
  return first === 0x5f00;
}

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
    if (privateIpHost(host)) return null;
    // The fragment stays. It names the section or screen
    // the sender shared and only the opening browser uses
    // it. Preview fetching strips it on the server side.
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
  return url ? loadingLinkPreviewForUrl(url) : undefined;
}

function loadingLinkPreviewForUrl(url: string): ChatLinkPreview | undefined {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return undefined; }
  return { status: 'loading', url, host };
}

// The address a preview card opens. Stored previews from
// before fragment keeping lost the shared section. The
// message text still carries it so a matching base address
// lends its fragment back to the card open address. A
// fragment on the final address always wins on its own.
export function linkPreviewOpenUrl(
  preview: Pick<ChatLinkPreview, 'url' | 'finalUrl'> | null | undefined,
  text: string,
): string | null {
  if (!preview) return null;
  const open = eligibleChatLinkUrl(preview.finalUrl || '')
    || eligibleChatLinkUrl(preview.url || '');
  if (!open) return null;
  try {
    const openParsed = new URL(open);
    if (openParsed.hash) return open;
    const shared = firstChatLinkUrl(text);
    if (!shared) return open;
    const sharedParsed = new URL(shared);
    if (!sharedParsed.hash) return open;
    const bases = [preview.url, preview.finalUrl]
      .map(value => eligibleChatLinkUrl(value || ''))
      .filter(Boolean)
      .map(value => {
        const parsed = new URL(value as string);
        parsed.hash = '';
        return parsed.toString();
      });
    sharedParsed.hash = '';
    if (!bases.includes(sharedParsed.toString())) return open;
    openParsed.hash = new URL(shared).hash;
    return openParsed.toString();
  } catch {
    return open;
  }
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

// A ready card already shown for the same link can serve a
// queued resend of that link. The queued bubble then keeps the
// ready height instead of resetting to the loading height. The
// shared address keeps its fragment on the reused card.
export function cachedReadyChatLinkPreview(
  text: string,
  candidates: Iterable<ChatLinkPreview | null | undefined>,
): ChatLinkPreview | undefined {
  const shared = firstChatLinkUrl(text);
  return shared ? cachedReadyForUrl(shared, candidates) : undefined;
}

// Do not project the whole message history onto an array of cards for every
// optimistic send/restore. A plain text needs no history; a link stops at the
// first eligible ready card from this conversation.
export function queuedChatLinkPreview(
  text: string,
  roomId: string,
  history: readonly { roomId: string; linkPreview?: ChatLinkPreview | null }[],
): ChatLinkPreview | undefined {
  const shared = firstChatLinkUrl(text);
  if (!shared) return undefined;
  function* roomPreviews() {
    for (const row of history) if (row.roomId === roomId) yield row.linkPreview;
  }
  return cachedReadyForUrl(shared, roomPreviews()) ?? loadingLinkPreviewForUrl(shared);
}

function cachedReadyForUrl(
  shared: string,
  candidates: Iterable<ChatLinkPreview | null | undefined>,
): ChatLinkPreview | undefined {
  const baseOf = (value: string): string => {
    const parsed = new URL(value);
    parsed.hash = '';
    return parsed.toString();
  };
  const sharedBase = baseOf(shared);
  for (const candidate of candidates) {
    if (!candidate || linkPreviewStatus(candidate) !== 'ready') continue;
    const bases = [candidate.url, candidate.finalUrl]
      .map(value => eligibleChatLinkUrl(value || ''))
      .filter((value): value is string => Boolean(value))
      .map(baseOf);
    if (!bases.includes(sharedBase)) continue;
    const reused: ChatLinkPreview = { ...candidate, status: 'ready', url: shared };
    if (reused.finalUrl) {
      const finalUrl = eligibleChatLinkUrl(reused.finalUrl);
      if (finalUrl) {
        const parsed = new URL(finalUrl);
        if (!parsed.hash) parsed.hash = new URL(shared).hash;
        reused.finalUrl = parsed.toString();
      }
    }
    return reused;
  }
  return undefined;
}
