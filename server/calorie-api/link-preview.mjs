import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import dns from 'node:dns/promises';
import net from 'node:net';

// Chat link preview fetching. Every outbound request goes through the
// public address check below. DNS is resolved first, every answer must
// be public, and the socket connects to that validated address while
// TLS still verifies the real host name. Redirects repeat the check.

export const LINK_PREVIEW_HTML_MAX_BYTES = 512 * 1024;
export const LINK_PREVIEW_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const LINK_PREVIEW_FAVICON_MAX_BYTES = 256 * 1024;
export const LINK_PREVIEW_TIMEOUT_MS = 6000;
export const LINK_PREVIEW_MAX_REDIRECTS = 3;

// Balanced bracket trimmer, same rule as the client rich text
// parser, the room library link list and the link preview
// library: sentence punctuation goes one character at a time,
// a closing bracket balanced inside the URL stays (for example
// a Wikipedia title in brackets), and an unbalanced closing
// bracket goes even when punctuation follows it. Bracket counts
// are taken once, so a long tail trims in one pass. Markdown
// emphasis tails and an unmatched opening bracket at the very
// end are sentence wrapping too.
const LINK_BRACKET_PAIRS = {
  ')': '(', ']': '[', '}': '{',
  '）': '（', '］': '［', '｝': '｛',
  '】': '【', '〉': '〈', '》': '《', '」': '「', '』': '『',
};
const LINK_OPENERS = new Set(Object.values(LINK_BRACKET_PAIRS));
const LINK_CLOSER_FOR = Object.fromEntries(
  Object.entries(LINK_BRACKET_PAIRS).map(([close, open]) => [open, close]),
);
const LINK_SENTENCE_TAIL = new Set(
  '.,!?;:\'"”’»›…。！？；：、।؟،·`~*\\|'.split(''),
);

export function trimLinkUrlTail(candidate) {
  const counts = new Map();
  for (const char of candidate) {
    if (LINK_OPENERS.has(char) || LINK_BRACKET_PAIRS[char]) {
      counts.set(char, (counts.get(char) || 0) + 1);
    }
  }
  let end = candidate.length;
  while (end > 0) {
    const tail = candidate[end - 1];
    if (LINK_SENTENCE_TAIL.has(tail)) { end -= 1; continue; }
    const open = LINK_BRACKET_PAIRS[tail];
    if (open) {
      if ((counts.get(tail) || 0) <= (counts.get(open) || 0)) break;
      counts.set(tail, (counts.get(tail) || 0) - 1);
      end -= 1;
      continue;
    }
    if (LINK_OPENERS.has(tail)) {
      const close = LINK_CLOSER_FOR[tail];
      if ((counts.get(tail) || 0) <= (counts.get(close) || 0)) break;
      counts.set(tail, (counts.get(tail) || 0) - 1);
      end -= 1;
      continue;
    }
    break;
  }
  return candidate.slice(0, end);
}

export function extractFirstLinkUrl(text) {
  // First eligible link wins, same rule as the client. An
  // ineligible first link, a local address, credentials or
  // a nonstandard port, used to block the preview for a
  // public second link in the same message.
  for (const match of String(text || '').matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    const candidate = trimLinkUrlTail(match[0]);
    try {
      const parsed = new URL(candidate);
      if (!['http:', 'https:'].includes(parsed.protocol)) continue;
      const url = parsed.toString();
      if (!linkUrlMayBePublic(url)) continue;
      return url;
    } catch {
      continue;
    }
  }
  return null;
}

export function normalizeLinkUrl(value) {
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if ((parsed.protocol === 'https:' && parsed.port === '443') ||
        (parsed.protocol === 'http:' && parsed.port === '80')) parsed.port = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

// The address a card opens keeps its fragment. Fetching
// and cache keys use the plain form above since a fragment
// never reaches the site. Only the opening browser uses it.
export function normalizeLinkOpenUrl(value) {
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    parsed.hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if ((parsed.protocol === 'https:' && parsed.port === '443') ||
        (parsed.protocol === 'http:' && parsed.port === '80')) parsed.port = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

// One fetched preview can serve many messages sharing one
// page. Each message keeps its own shared address and its
// fragment rides onto the final address when the redirect
// named no fragment of its own.
export function mergeLinkPreviewForMessage(current, preview) {
  if (!preview || typeof preview !== 'object') return preview;
  const ownUrl = normalizeLinkOpenUrl(current?.url || '');
  if (!ownUrl) return preview;
  const own = new URL(ownUrl);
  const merged = { ...preview, url: ownUrl };
  if (preview.finalUrl) {
    const finalUrl = normalizeLinkOpenUrl(preview.finalUrl);
    if (finalUrl) {
      const finalParsed = new URL(finalUrl);
      if (!finalParsed.hash && own.hash) finalParsed.hash = own.hash;
      merged.finalUrl = finalParsed.toString();
    }
  }
  return merged;
}

export function linkHostLabel(value) {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    return '';
  }
}

export function isPrivateIpAddress(address) {
  const kind = net.isIP(address);
  if (kind === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0 && c === 0) ||
      (a === 192 && b === 0 && c === 2) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113) ||
      a >= 224;
  }
  if (kind === 6) {
    const lower = address.toLowerCase().split('%')[0];
    if (lower === '::' || lower === '::1' ||
      lower.startsWith('64:ff9b:') || lower.startsWith('100:') ||
      lower.startsWith('2001:db8:') || lower.startsWith('2001:10:') ||
      /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || lower.startsWith('ff')) return true;
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return true;
    const expandIpv6 = value => {
      let work = value;
      const tailV4 = work.match(/:(\d+\.\d+\.\d+\.\d+)$/);
      if (tailV4) {
        const octets = tailV4[1].split('.').map(Number);
        if (octets.length !== 4 || octets.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
        const hi = ((octets[0] << 8) | octets[1]).toString(16);
        const lo = ((octets[2] << 8) | octets[3]).toString(16);
        work = work.slice(0, tailV4.index) + `:${hi}:${lo}`;
      }
      const halves = work.split('::');
      if (halves.length > 2) return null;
      const left = halves[0] ? halves[0].split(':') : [];
      const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
      const missing = 8 - left.length - right.length;
      if (halves.length === 2 ? missing < 0 : missing !== 0) return null;
      const groups = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right];
      if (groups.length !== 8) return null;
      const parsed = groups.map(g => parseInt(g, 16));
      return parsed.some(n => !Number.isInteger(n) || n < 0 || n > 0xffff) ? null : parsed;
    };
    const groups = expandIpv6(lower);
    if (!groups) return true;
    const isAllZero = groups.every(g => g === 0);
    const isLoopback = groups.slice(0, 7).every(g => g === 0) && groups[7] === 1;
    if (isAllZero || isLoopback) return true;
    const isIpv4Mapped = groups.slice(0, 5).every(g => g === 0) && groups[5] === 0xffff;
    if (isIpv4Mapped) return true;
    // Only global unicast space may pass. Special ranges inside it stay blocked.
    if ((groups[0] & 0xe000) !== 0x2000) return true;
    if (groups[0] === 0x2001 && (groups[1] === 0x0db8 || groups[1] === 0x0000
      || (groups[1] & 0xfff0) === 0x0010 || (groups[1] & 0xfff0) === 0x0020
      || groups[1] === 0x0002)) return true;
    if (groups[0] === 0x2002) return true;
    if (groups[0] === 0x3fff && (groups[1] & 0xf000) === 0) return true;
    if (groups[0] === 0x5f00) return true;
    return false;
  }
  return true;
}

// Fast synchronous gate used before a loading card is created. DNS
// answers are still checked at fetch time.
export function linkUrlMayBePublic(value) {
  let parsed;
  try { parsed = new URL(value); } catch { return false; }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return false;
  const defaultPort = parsed.protocol === 'https:' ? '443' : '80';
  if (parsed.port && parsed.port !== defaultPort) return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || (host === 'localhost' || host.endsWith('.localhost')) || host.endsWith('.local') ||
      host.endsWith('.internal') || host.endsWith('.home') || host.endsWith('.lan')) return false;
  if (net.isIP(host) && isPrivateIpAddress(host)) return false;
  return true;
}

// Returns null for anything that must never be fetched: credentials in
// the URL, nonstandard ports, local names, private addresses.
export async function resolvePublicLinkTarget(value, lookup = dns.lookup, deadlineAt = 0) {
  let parsed;
  try { parsed = new URL(value); } catch { return null; }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return null;
  const defaultPort = parsed.protocol === 'https:' ? '443' : '80';
  if (parsed.port && parsed.port !== defaultPort) return null;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || (host === 'localhost' || host.endsWith('.localhost')) || host.endsWith('.local') ||
      host.endsWith('.internal') || host.endsWith('.home') || host.endsWith('.lan')) return null;
  if (net.isIP(host)) {
    return isPrivateIpAddress(host) ? null : { parsed, address: host, family: net.isIP(host) };
  }
  let records;
  try {
    const pending = lookup(host, { all: true, verbatim: true });
    records = deadlineAt
      ? await Promise.race([pending, new Promise((resolve, reject) => {
        const wait = Math.max(0, deadlineAt - Date.now());
        const timer = setTimeout(() => reject(new Error('preview deadline')), wait);
        timer.unref?.();
        pending.then(() => clearTimeout(timer), () => clearTimeout(timer));
      })])
      : await pending;
  } catch { return null; }
  if (!records?.length || records.some(record => isPrivateIpAddress(record.address))) return null;
  return { parsed, address: records[0].address, family: records[0].family };
}

export function decodeHtmlText(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeCodePoint(code) {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return ' ';
  try { return String.fromCodePoint(code); } catch { return ' '; }
}

export function cleanPreviewText(value, maxChars) {
  const clean = decodeHtmlText(String(value || '').replace(/<[^>]*>/g, ' '));
  return clean.slice(0, maxChars).trim();
}

// One attribute value, quote aware: a double quoted value may
// carry apostrophes (an og:title like It's here) and a single
// quoted value may carry double quotes. The old [^"'] capture
// stopped at the first apostrophe and cut the title there.
function attributeValue(tag, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = tag.match(new RegExp(
    `(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i',
  ));
  return match ? (match[1] ?? match[2] ?? '') : null;
}

function metaContent(html, key) {
  const tags = html.match(/<meta\b(?:[^>\"']|\"[^\"]*\"|'[^']*')*>/gi) || [];
  for (const tag of tags) {
    const property = attributeValue(tag, 'property') ?? attributeValue(tag, 'name');
    if (!property || property.toLowerCase() !== key.toLowerCase()) continue;
    const content = attributeValue(tag, 'content');
    if (content !== null) return decodeHtmlText(content);
  }
  return '';
}

function linkHref(html, relPattern) {
  const tags = html.match(/<link\b(?:[^>\"']|\"[^\"]*\"|'[^']*')*>/gi) || [];
  for (const tag of tags) {
    const rel = attributeValue(tag, 'rel') || '';
    if (!relPattern.test(rel)) continue;
    const href = attributeValue(tag, 'href');
    if (href) return decodeHtmlText(href);
  }
  return '';
}

function absoluteHttpUrl(value, base) {
  if (!value) return '';
  try {
    const parsed = new URL(value, base);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

// Parses OpenGraph first, then Twitter Card, then plain title and
// description. Returns null when the page gives no usable title, so
// the caller can settle into the clean domain fallback instead of
// inventing text.
export function parseLinkPreviewHtml(html, finalUrl) {
  const head = String(html || '').slice(0, LINK_PREVIEW_HTML_MAX_BYTES);
  const title = cleanPreviewText(
    metaContent(head, 'og:title') ||
    metaContent(head, 'twitter:title') ||
    head.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '',
    200,
  );
  if (!title) return null;
  const description = cleanPreviewText(
    metaContent(head, 'og:description') ||
    metaContent(head, 'twitter:description') ||
    metaContent(head, 'description'),
    300,
  );
  const siteName = cleanPreviewText(metaContent(head, 'og:site_name'), 80);
  const imageUrl = absoluteHttpUrl(
    metaContent(head, 'og:image') || metaContent(head, 'og:image:url') ||
    metaContent(head, 'twitter:image') || metaContent(head, 'twitter:image:src'),
    finalUrl,
  );
  const faviconUrl = absoluteHttpUrl(
    linkHref(head, /(^|\s)(apple-touch-icon|icon|shortcut icon)(\s|$)/i) || '/favicon.ico',
    finalUrl,
  );
  return {
    title,
    description: description || undefined,
    siteName: siteName || undefined,
    imageUrl: imageUrl || undefined,
    faviconUrl: faviconUrl || undefined,
  };
}

function requestPinned(target, { maxBytes, accept, timeoutMs, stopAtHeadEnd = false }) {
  const { parsed, address, family } = target;
  const bareHost = parsed.hostname.replace(/^\[|\]$/g, '');
  const transport = parsed.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = error => { if (!settled) { settled = true; reject(error); } };
    const req = transport.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: `${parsed.pathname}${parsed.search}`,
      method: 'GET',
      headers: {
        Host: parsed.host,
        Accept: accept,
        'Accept-Encoding': 'gzip, identity',
        'User-Agent': 'OakawolChatPreview/1.0 (+https://oakawol.online/calorie-tracker/)',
        Connection: 'close',
      },
      lookup: (_hostname, options, callback) => {
        if (options && options.all) callback(null, [{ address, family }]);
        else callback(null, address, family);
      },
      servername: net.isIP(bareHost) ? undefined : bareHost,
      timeout: timeoutMs,
    }, response => {
      const chunks = [];
      let total = 0;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve({
          status: response.statusCode || 0,
          headers: response.headers,
          body: Buffer.concat(chunks),
          truncated: total > maxBytes,
        });
      };
      const isGzip = String(response.headers['content-encoding'] || '').toLowerCase().includes('gzip');
      const stream = isGzip
        ? response.pipe(zlib.createGunzip())
        : response;
      let tail = '';
      stream.on('data', chunk => {
        total += chunk.length;
        const keep = maxBytes - (total - chunk.length);
        if (keep > 0) chunks.push(keep < chunk.length ? chunk.subarray(0, keep) : chunk);
        let headDone = false;
        if (stopAtHeadEnd) {
          const probe = tail + chunk.toString('latin1').toLowerCase();
          headDone = probe.includes('</head>');
          tail = probe.slice(-7);
        }
        if (total > maxBytes || headDone) {
          finish();
          if (isGzip) { response.unpipe(stream); stream.destroy(); }
          req.destroy();
        }
      });
      stream.on('end', finish);
      stream.on('error', () => (total > 0 ? finish() : fail(new Error('preview stream failed'))));
      response.on('error', () => (total > 0 ? finish() : fail(new Error('preview response failed'))));
    });
    const deadlineTimer = setTimeout(() => req.destroy(new Error('preview deadline')), Math.max(1, timeoutMs));
    deadlineTimer.unref?.();
    req.on('close', () => clearTimeout(deadlineTimer));
    req.on('timeout', () => req.destroy(new Error('preview timeout')));
    req.on('error', fail);
    req.end();
  });
}

// Follows redirects by hand so every hop passes the public address
// check again. Throws an error with temporary=true for failures that
// are worth one retry, such as a network error or a 5xx answer.
export async function fetchPublicLinkResource(value, options = {}) {
  const {
    maxBytes = LINK_PREVIEW_HTML_MAX_BYTES,
    accept = 'text/html,application/xhtml+xml',
    timeoutMs = LINK_PREVIEW_TIMEOUT_MS,
    stopAtHeadEnd = false,
    lookup,
    request = requestPinned,
    deadlineAt = 0,
  } = options;
  let target = value;
  const deadline = deadlineAt || Date.now() + timeoutMs;
  for (let hop = 0; hop <= LINK_PREVIEW_MAX_REDIRECTS; hop += 1) {
    if (Date.now() >= deadline) {
      const error = new Error('link fetch deadline');
      error.temporary = true;
      throw error;
    }
    const resolved = await resolvePublicLinkTarget(target, lookup, deadline);
    if (!resolved && Date.now() >= deadline) {
      const error = new Error('link fetch deadline');
      error.temporary = true;
      throw error;
    }
    if (!resolved) {
      const error = new Error('link target is not public');
      error.permanent = true;
      throw error;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) { const error = new Error('link fetch deadline'); error.temporary = true; throw error; }
    let response;
    try {
      response = await request(resolved, { maxBytes, accept, timeoutMs: remaining, stopAtHeadEnd });
    } catch (cause) {
      const error = new Error('link fetch failed');
      error.temporary = true;
      error.cause = cause;
      throw error;
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers?.location;
      if (!location || hop === LINK_PREVIEW_MAX_REDIRECTS) {
        const error = new Error('link redirect failed');
        error.permanent = true;
        throw error;
      }
      try {
        target = new URL(location, resolved.parsed).toString();
      } catch {
        const error = new Error('link redirect failed');
        error.permanent = true;
        throw error;
      }
      continue;
    }
    return { ...response, finalUrl: resolved.parsed.toString() };
  }
  const error = new Error('link redirect failed');
  error.permanent = true;
  throw error;
}

const IMAGE_SIGNATURES = [
  { mimeType: 'image/jpeg', extension: 'jpg', test: b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mimeType: 'image/png', extension: 'png', test: b => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mimeType: 'image/webp', extension: 'webp', test: b => b.length > 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
  { mimeType: 'image/gif', extension: 'gif', test: b => b.length > 6 && ['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString()) },
  { mimeType: 'image/avif', extension: 'avif', test: b => b.length > 12 && b.subarray(4, 8).toString() === 'ftyp' && /avif|avis/.test(b.subarray(8, 12).toString()) },
  { mimeType: 'image/x-icon', extension: 'ico', test: b => b.length > 4 && b[0] === 0 && b[1] === 0 && (b[2] === 1 || b[2] === 2) && b[3] === 0 },
];

export function detectLinkPreviewImage(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  const found = IMAGE_SIGNATURES.find(item => item.test(buffer));
  return found ? { mimeType: found.mimeType, extension: found.extension } : null;
}

// Downloads one preview image or favicon through the same public
// address check. SVG is rejected on purpose because it can carry
// script. Returns null instead of throwing so a broken image never
// breaks the text card.
export async function fetchLinkPreviewImage(value, { favicon = false, lookup, request, deadlineAt = 0 } = {}) {
  if (!value) return null;
  try {
    const response = await fetchPublicLinkResource(value, {
      maxBytes: favicon ? LINK_PREVIEW_FAVICON_MAX_BYTES : LINK_PREVIEW_IMAGE_MAX_BYTES,
      accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/x-icon,*/*;q=0.5',
      lookup,
      request,
      deadlineAt,
    });
    if (response.status < 200 || response.status >= 300 || response.truncated) return null;
    const detected = detectLinkPreviewImage(response.body);
    if (!detected) return null;
    if (!favicon && detected.mimeType === 'image/x-icon') return null;
    return { buffer: response.body, ...detected, finalUrl: response.finalUrl };
  } catch {
    return null;
  }
}

function youtubeVideoId(parsed) {
  const host = parsed.hostname.toLowerCase().replace(/^www\.|^m\./, '');
  if (host === 'youtu.be') return parsed.pathname.slice(1).split('/')[0] || '';
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (parsed.pathname === '/watch') return parsed.searchParams.get('v') || '';
    const match = parsed.pathname.match(/^\/(shorts|live|embed)\/([\w-]{6,})/);
    if (match) return match[2];
  }
  return '';
}

// Full preview data for one public URL. YouTube uses its public
// oEmbed answer for a clean title, channel and thumbnail. Everything
// else reads page metadata. Returns null when nothing usable came
// back. Throws with temporary=true for retryable failures.
export async function fetchLinkPreviewData(value, { lookup, request, deadlineAt = Date.now() + LINK_PREVIEW_TIMEOUT_MS } = {}) {
  const normalized = normalizeLinkUrl(value);
  if (!normalized) return null;
  const parsed = new URL(normalized);
  const videoId = youtubeVideoId(parsed);
  if (/^[\w-]{6,20}$/.test(videoId)) {
    try {
      const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(normalized)}&format=json`;
      const response = await fetchPublicLinkResource(oembed, {
        maxBytes: 64 * 1024,
        accept: 'application/json',
        lookup,
        request,
        deadlineAt,
      });
      if (response.status >= 200 && response.status < 300) {
        const data = JSON.parse(response.body.toString('utf8'));
        const title = cleanPreviewText(data.title, 200);
        if (title) {
          return {
            url: normalized,
            finalUrl: normalized,
            host: linkHostLabel(normalized),
            siteName: 'YouTube',
            title,
            description: cleanPreviewText(data.author_name, 120) || undefined,
            imageUrl: absoluteHttpUrl(data.thumbnail_url, normalized) || undefined,
            faviconUrl: 'https://www.youtube.com/favicon.ico',
          };
        }
      }
    } catch (error) {
      if (error?.temporary) throw error;
    }
  }
  const response = await fetchPublicLinkResource(normalized, {
    maxBytes: LINK_PREVIEW_HTML_MAX_BYTES,
    accept: 'text/html,application/xhtml+xml',
    stopAtHeadEnd: true,
    lookup,
    request,
    deadlineAt,
  });
  if (response.status >= 500) {
    const error = new Error('link site answered with a server error');
    error.temporary = true;
    throw error;
  }
  if (response.status < 200 || response.status >= 300) return null;
  const type = String(response.headers?.['content-type'] || '').toLowerCase();
  if (type && !type.includes('text/html') && !type.includes('application/xhtml+xml')) return null;
  const parsedPreview = parseLinkPreviewHtml(response.body.toString('utf8'), response.finalUrl);
  if (!parsedPreview) return null;
  return {
    url: normalized,
    finalUrl: response.finalUrl,
    host: linkHostLabel(response.finalUrl),
    ...parsedPreview,
  };
}

export function fallbackLinkPreview(value) {
  const normalized = normalizeLinkOpenUrl(value) || value;
  return {
    status: 'fallback',
    url: normalized,
    host: linkHostLabel(normalized),
  };
}

export function loadingLinkPreview(value) {
  const normalized = normalizeLinkOpenUrl(value) || value;
  return {
    status: 'loading',
    url: normalized,
    host: linkHostLabel(normalized),
  };
}
