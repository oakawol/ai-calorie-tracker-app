import fs from 'node:fs';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { svgDimensionsSafe } from './server-round18.mjs';
import { svgUseExpansionSafe } from './server-round19.mjs';

const inflateAsync = promisify(zlib.inflate);
const inflateRawAsync = promisify(zlib.inflateRaw);
const yieldToEventLoop = () => new Promise(resolve => setImmediate(resolve));

const ROWS = [
  ['image', 'image/jpeg', 'jpg', 'JPEG', ['jpg', 'jpeg', 'jfif', 'pjpeg']],
  ['image', 'image/png', 'png', 'PNG', ['png']],
  ['image', 'image/webp', 'webp', 'WebP', ['webp']],
  ['image', 'image/heic', 'heic', 'HEIC', ['heic']],
  ['image', 'image/heif', 'heif', 'HEIF', ['heif']],
  ['image', 'image/avif', 'avif', 'AVIF', ['avif']],
  ['image', 'image/gif', 'gif', 'GIF', ['gif']],
  ['image', 'image/tiff', 'tiff', 'TIFF', ['tif', 'tiff']],
  ['image', 'image/bmp', 'bmp', 'BMP', ['bmp', 'dib']],
  ['image', 'image/svg+xml', 'svg', 'SVG', ['svg']],
  ['video', 'video/mp4', 'mp4', 'MP4', ['mp4']],
  ['video', 'video/quicktime', 'mov', 'MOV', ['mov', 'qt']],
  ['video', 'video/x-m4v', 'm4v', 'M4V', ['m4v']],
  ['video', 'video/webm', 'webm', 'WebM', ['webm']],
  ['video', 'video/x-matroska', 'mkv', 'MKV', ['mkv']],
  ['video', 'video/x-msvideo', 'avi', 'AVI', ['avi']],
  ['video', 'video/3gpp', '3gp', '3GP', ['3gp', '3gpp']],
  ['video', 'video/mpeg', 'mpeg', 'MPEG', ['mpeg', 'mpg', 'mpe']],
  ['video', 'video/mp2t', 'ts', 'TS', ['ts', 'mts', 'm2ts']],
  ['audio', 'audio/mpeg', 'mp3', 'MP3', ['mp3']],
  ['audio', 'audio/mp4', 'm4a', 'M4A', ['m4a']],
  ['audio', 'audio/aac', 'aac', 'AAC', ['aac']],
  ['audio', 'audio/wav', 'wav', 'WAV', ['wav', 'wave']],
  ['audio', 'audio/ogg', 'ogg', 'OGG', ['ogg', 'oga']],
  ['audio', 'audio/opus', 'opus', 'Opus', ['opus']],
  ['audio', 'audio/flac', 'flac', 'FLAC', ['flac']],
  ['audio', 'audio/amr', 'amr', 'AMR', ['amr']],
  ['audio', 'audio/aiff', 'aiff', 'AIFF', ['aif', 'aiff']],
  ['audio', 'audio/webm', 'webm', 'WebM audio', ['weba']],
  ['document', 'application/pdf', 'pdf', 'PDF', ['pdf']],
  ['document', 'application/msword', 'doc', 'DOC', ['doc']],
  ['document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx', 'DOCX', ['docx']],
  ['document', 'application/vnd.ms-excel', 'xls', 'XLS', ['xls']],
  ['document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'XLSX', ['xlsx']],
  ['document', 'application/vnd.ms-powerpoint', 'ppt', 'PPT', ['ppt']],
  ['document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx', 'PPTX', ['pptx']],
  ['document', 'text/plain', 'txt', 'TXT', ['txt']],
  ['document', 'application/zip', 'zip', 'ZIP', ['zip']],
  ['document', 'text/csv', 'csv', 'CSV', ['csv']],
  ['document', 'text/markdown', 'md', 'Markdown', ['md', 'markdown']],
  ['document', 'application/rtf', 'rtf', 'RTF', ['rtf']],
  ['document', 'application/vnd.oasis.opendocument.text', 'odt', 'ODT', ['odt']],
  ['document', 'application/vnd.oasis.opendocument.spreadsheet', 'ods', 'ODS', ['ods']],
  ['document', 'application/vnd.oasis.opendocument.presentation', 'odp', 'ODP', ['odp']],
  ['document', 'application/json', 'json', 'JSON', ['json']],
  ['document', 'application/epub+zip', 'epub', 'EPUB', ['epub']],
];

export const ROOM_MEDIA_FORMATS = ROWS.map(([kind, mimeType, extension, label]) => ({ kind, mimeType, extension, label }));
const BY_MIME = new Map(ROOM_MEDIA_FORMATS.map(format => [format.mimeType, format]));
const BY_EXTENSION = new Map();
for (const [kind, mimeType, extension, label, extensions] of ROWS) {
  for (const item of extensions) BY_EXTENSION.set(item, { kind, mimeType, extension, label });
}

const MIME_ALIASES = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/x-ms-bmp': 'image/bmp',
  'video/m4v': 'video/x-m4v',
  'video/x-mpeg': 'video/mpeg',
  'video/mpeg4': 'video/mp4',
  'audio/mp3': 'audio/mpeg',
  'audio/m4a': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/x-aac': 'audio/aac',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
  'audio/x-flac': 'audio/flac',
  'audio/x-aiff': 'audio/aiff',
  'application/x-zip-compressed': 'application/zip',
  'text/rtf': 'application/rtf',
};

export function cleanRoomMediaMimeType(value) {
  const clean = String(value || '').split(';')[0].trim().toLowerCase();
  return MIME_ALIASES[clean] || clean;
}

export function roomMediaExtensionFromName(name) {
  const clean = String(name || '').split(/[?#]/)[0].split(/[\\/]/).pop() || '';
  const dot = clean.lastIndexOf('.');
  return dot > 0 ? clean.slice(dot + 1).trim().toLowerCase() : '';
}

export function roomMediaFormatForMime(mimeType) {
  return BY_MIME.get(cleanRoomMediaMimeType(mimeType)) || null;
}

export function roomMediaFormatForName(name) {
  return BY_EXTENSION.get(roomMediaExtensionFromName(name)) || null;
}

export function classifyRoomMediaFile(mimeType, name) {
  const byName = roomMediaFormatForName(name);
  const byMime = roomMediaFormatForMime(mimeType);
  const extension = roomMediaExtensionFromName(name);
  // WebM and MP4 are both audio and video containers. The mime
  // type decides for those names, exactly as on the client, so a
  // voice.webm or song.mp4 audio file is audio on both sides and
  // a clip with a video mime type stays video.
  if (byMime && ((extension === 'webm' && byMime.mimeType === 'audio/webm')
    || (extension === 'mp4' && byMime.mimeType === 'audio/mp4'))) return byMime;
  if (byName && byMime && byName.kind !== byMime.kind) return byName;
  return byName || byMime;
}

export function roomMediaTypesForKind(kind) {
  return Object.fromEntries(ROOM_MEDIA_FORMATS.filter(format => format.kind === kind).map(format => [format.mimeType, format.extension]));
}

export function roomMediaExtensionForMime(mimeType) {
  return roomMediaFormatForMime(mimeType)?.extension || 'bin';
}

function ascii(buffer, start, length) {
  return buffer.subarray(start, start + length).toString('latin1');
}

function startsWith(buffer, bytes, offset = 0) {
  return buffer.length >= offset + bytes.length && bytes.every((byte, index) => buffer[offset + index] === byte);
}

export function isExecutableSignature(buffer) {
  if (!buffer?.length) return false;
  if (startsWith(buffer, [0x4d, 0x5a])) return true;
  if (startsWith(buffer, [0x7f, 0x45, 0x4c, 0x46])) return true;
  const magic = buffer.readUInt32BE?.(0);
  return [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe].includes(magic);
}

function ftypBrands(buffer) {
  if (buffer.length < 16 || ascii(buffer, 4, 4) !== 'ftyp') return [];
  const size = Math.min(buffer.length, buffer.readUInt32BE(0) || 16);
  const brands = [];
  for (let offset = 8; offset + 4 <= size; offset += 4) brands.push(ascii(buffer, offset, 4));
  return brands;
}

function decodeSvgAttributeEntities(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;/gi, '\t')
    .replace(/&newline;/gi, '\n')
    .replace(/&sol;/gi, '/')
    .replace(/&bsol;/gi, '\\')
    .replace(/&amp;/gi, '&');
}

// One SVG size cap everywhere. The streaming image route reads
// only a 256 KiB head, so it must refuse an SVG bigger than this
// instead of trusting a safe looking head with anything after it.
export const SVG_MAX_BYTES = 256 * 1024;

const SVG_DATA_IMAGE_TYPES = new Set([
  'png', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'heic', 'heif',
  'tiff', 'x-icon', 'vnd.microsoft.icon',
]);

function svgDataImageUnsafe(value) {
  const match = /^data:image\/([a-z0-9.+-]+)((?:;[^,]*)?),(.*)$/is.exec(value);
  if (!match) return /^data:image\//i.test(value);
  const [, subtype, params, payload] = match;
  // A nested SVG is a whole second document inside the first. It
  // never went through this check, so it is refused outright
  // instead of trusting the outer file to vouch for it.
  if (!SVG_DATA_IMAGE_TYPES.has(subtype.toLowerCase())) return true;
  // Raster data stays, but only with a decoded size inside the
  // same cap as the SVG itself.
  if (/;base64(?:;|$)/i.test(`${params};`)) {
    const clean = payload.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return true;
    const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
    const decodedBytes = Math.floor(clean.length * 3 / 4) - padding;
    return decodedBytes > SVG_MAX_BYTES;
  }
  let decoded;
  try { decoded = decodeURIComponent(payload); } catch { return true; }
  return Buffer.byteLength(decoded, 'utf8') > SVG_MAX_BYTES;
}

function svgReferenceUnsafe(rawValue, strictReference = false) {
  const value = decodeSvgAttributeEntities(rawValue)
    .replace(/[\t\n\r]/g, '')
    .replace(/^[\u0000-\u0020]+/, '');
  if (/^(?:javascript:|data:text\/html|data:application\/xhtml\+xml|file:|https?:|[\\/]{2})/i.test(value)) return true;
  if (svgDataImageUnsafe(value)) return true;
  // A reference context, href, src or a CSS url() including a
  // cursor url, may only name a fragment in this document or
  // a safe raster data image. A relative address, x.png,
  // /x.png or ../x.png on an image or feImage, is an external
  // fetch against the serving host and is refused. SMIL
  // values are not strict: a plain colour word stays safe.
  if (strictReference) {
    if (value.startsWith('#')) return false;
    if (/^data:image\//i.test(value)) return false;
    return true;
  }
  return false;
}

// CSS escapes and entities decode before any CSS check, so
// an escaped url, import or cursor reads the same as the
// plain spelling: fill:\\75rl(x.png), @\\69mport and
// cur\\73or:url(x.cur) are all the same fetch.
function decodeCssEscapes(text) {
  return String(text || '')
    .replace(/\\\n/g, '')
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
        ? String.fromCodePoint(code)
        : '\uFFFD';
    })
    .replace(/\\(.)/g, '$1');
}

function stripCssComments(input) {
  const source = String(input || '');
  let out = '';
  let quote = '';
  let unclosed = false;
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') {
        if (i + 1 >= source.length) {
          unclosed = true;
          break;
        }
        out += ch + source[i + 1];
        i += 2;
        continue;
      }
      if (ch === '\n') {
        unclosed = true;
        break;
      }
      out += ch;
      if (ch === quote) quote = '';
      i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      if (end === -1) {
        unclosed = true;
        break;
      }
      out += ' ';
      i = end + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  if (quote) unclosed = true;
  return { text: out, unclosed };
}

function decodeSvgCss(text) {
  return decodeCssEscapes(
    decodeSvgAttributeEntities(text).replace(/\r\n|\r|\f/g, '\n')
  );
}

// SMIL can rewrite an attribute after load. The attribute it
// targets rides in attributeName, and a renderer entity decodes
// that value first, so attributeName="&#104;ref" targets href
// exactly like the plain spelling. Decode before deciding, with
// or without a namespace prefix on the element, the attribute
// name or the target. Animating href, src, action, formaction,
// style or any on* handler is refused outright. The animated
// values themselves (to, from, by, values) are entity decoded
// and checked as references too, so an encoded javascript: or
// external address cannot ride in as an animation value.
function svgSmilUnsafe(text) {
  const elementPattern = /<\s*(?:[A-Za-z_][\w.-]*:)?(animate|set|animateColor|animateMotion|animateTransform)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  for (const match of text.matchAll(elementPattern)) {
    const attrs = match[2] || '';
    const attrValue = name => {
      const found = new RegExp(`(?:^|\\s)(?:[A-Za-z_][\\w.-]*:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>]+))`, 'i').exec(attrs);
      return found ? (found[1] ?? found[2] ?? found[3] ?? '') : null;
    };
    const rawTarget = attrValue('attributeName');
    if (rawTarget !== null) {
      const target = decodeSvgAttributeEntities(rawTarget).trim().toLowerCase();
      const local = target.split(':').pop();
      if (['href', 'src', 'action', 'formaction', 'style'].includes(local) || /^on[a-z]+$/.test(local)) return true;
    }
    for (const name of ['to', 'from', 'by', 'values']) {
      const raw = attrValue(name);
      if (raw === null) continue;
      for (const piece of decodeSvgAttributeEntities(raw).split(';')) {
        if (svgReferenceUnsafe(piece.trim())) return true;
      }
    }
  }
  return false;
}

// CSS image functions can carry a plain string address with no
// url() around it, image-set("https://...") inside a style
// element or attribute, so the url() check never saw it. The
// whole function is refused, with CSS escapes and entities
// decoded first so image\-set reads the same way. A plain
// image() with a relative or external string address is the
// same fetch: image("x.png"), image(x.png) and
// image(url(x.png)) are refused, while an internal fragment
// or a safe raster data image stays.
function svgCssImageFunctionUnsafe(text) {
  const decoded = decodeSvgCss(text).toLowerCase();
  if (/(?:^|[^a-z0-9_-])(?:-webkit-)?(?:image-set|cross-fade)\s*\(/.test(decoded)) return true;
  for (const match of decoded.matchAll(/(?:^|[^a-z0-9_-])image\s*\(/g)) {
    const rest = decoded.slice(match.index + match[0].length).trimStart();
    const quoted = /^"([^"]*)"|^'([^']*)'/.exec(rest);
    const urlArg = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\)/.exec(rest);
    const bare = /^([^\s,)]+)/.exec(rest);
    const address = quoted ? (quoted[1] ?? quoted[2] ?? '')
      : urlArg ? (urlArg[1] ?? urlArg[2] ?? urlArg[3] ?? '').trim()
        : bare ? bare[1] : '';
    if (!address || address.startsWith('#')) continue;
    if (/^data:image\//i.test(address)) {
      if (svgDataImageUnsafe(address)) return true;
      continue;
    }
    // A bare colour word is a CSS colour image, not an address.
    if (!quoted && !urlArg && /^[a-z]+$/.test(address)) continue;
    return true;
  }
  return false;
}

export function isSafeSvg(buffer) {
  if (buffer.length > SVG_MAX_BYTES) return false;
  const text = buffer.toString('utf8');
  // Canvas cap: 20000 a side and 100 megapixels, same as raster
  // images. A huge declared canvas must never reach the preview
  // rasteriser, however small the file itself is.
  if (!svgDimensionsSafe(text)) return false;
  // Nested <use> clones can expand a tiny file into millions of
  // nodes for the preview rasteriser. Cap the expanded total and
  // keep references inside the document.
  if (!svgUseExpansionSafe(text)) return false;
  const clean = text.replace(/^\uFEFF/, '').trimStart();
  // Local names decide, with or without a namespace prefix. A
  // prefixed script, foreignObject or animate is the same element
  // to a renderer as the plain spelling, so every check below
  // allows one prefix before the local name.
  if (!/^(?:<\?xml[\s\S]{0,500}?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<(?:[A-Za-z_][\w.-]*:)?svg(?:\s|>)/i.test(clean)) return false;
  if (/<!ENTITY|<!DOCTYPE[^>]*(?:\[|SYSTEM|PUBLIC)/i.test(text)) return false;
  if (/<\s*(?:[A-Za-z_][\w.-]*:)?(?:script|foreignObject|iframe|object|embed|audio|video|link|meta|base)\b/i.test(text)) return false;
  // An event handler after a slash, <svg/onload=...>, is the
  // same attribute to a renderer as one after a space.
  if (/(?:^|[\s/"'`])(?:[A-Za-z_][\w.-]*:)?on[a-z]+\s*=/i.test(text)) return false;
  if (svgCssImageFunctionUnsafe(text)) return false;
  if (svgSmilUnsafe(text)) return false;
  const attributePattern = /(?:href|src|action|formaction|poster|background|cite|longdesc|ping|data)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+))/gi;
  for (const match of text.matchAll(attributePattern)) {
    if (svgReferenceUnsafe(match[1] ?? match[2] ?? match[3] ?? '', true)) return false;
  }
  // CSS checks run on quote-aware comment-stripped, escape-decoded
  // text so escaped or commented url()/@import and unclosed url(
  // cannot slip past. A cursor url is a url() like any other.
  const urlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*(?:\)|(?=<\/style)|$)/gi;
  const cssSegments = [];
  let badCss = false;
  const pushCssSegment = rawCss => {
    const preprocessed = decodeSvgAttributeEntities(rawCss).replace(/\r\n|\r|\f/g, '\n');
    const stripped = stripCssComments(preprocessed);
    if (stripped.unclosed) {
      badCss = true;
      return;
    }
    cssSegments.push(decodeCssEscapes(stripped.text));
  };
  const styleBlockPattern = /<(?:[A-Za-z_][\w.-]*:)?style\b(?:[^>"']|"[^"]*"|'[^']*')*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?style\s*>/gi;
  let remaining = text.replace(styleBlockPattern, (_, body) => {
    const cleanBody = body.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
    if (cleanBody.includes('<![CDATA[')) badCss = true;
    else pushCssSegment(cleanBody);
    return ' ';
  });
  if (badCss) return false;
  if (/<(?:[A-Za-z_][\w.-]*:)?style\b(?:[^>"']|"[^"]*"|'[^']*')*(?<!\/)>/i.test(remaining)) return false;
  remaining = remaining.replace(/<[A-Za-z_][\w.:-]*\b(?:[^>"']|"[^"]*"|'[^']*')*>/g, tag =>
    tag.replace(/(^|[\s/])(?:[A-Za-z_][\w.-]*:)?style\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+))/gi, (_, prefix, dq, sq, uq) => {
      pushCssSegment(dq ?? sq ?? uq ?? '');
      return prefix;
    }));
  if (badCss) return false;
  cssSegments.push(decodeSvgCss(remaining));
  for (const cssText of cssSegments) {
    for (const match of cssText.matchAll(urlPattern)) {
      if (svgReferenceUnsafe((match[1] ?? match[2] ?? match[3] ?? '').trim(), true)) return false;
    }
    if (/@import\b/i.test(cssText)) return false;
  }
  return true;
}

function isTextBuffer(buffer) {
  if (!buffer.length || buffer.includes(0)) return false;
  const sample = buffer.subarray(0, Math.min(buffer.length, 65536));
  let controls = 0;
  for (const byte of sample) {
    if (byte < 9 || (byte > 13 && byte < 32)) controls += 1;
  }
  return controls / sample.length < 0.01;
}

function signatureKinds(buffer) {
  const kinds = new Set();
  if (!buffer?.length || isExecutableSignature(buffer)) return kinds;
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) kinds.add('image/jpeg');
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) kinds.add('image/png');
  if (ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 4) === 'WEBP') kinds.add('image/webp');
  if (['GIF87a', 'GIF89a'].includes(ascii(buffer, 0, 6))) kinds.add('image/gif');
  if (startsWith(buffer, [0x49, 0x49, 0x2a, 0x00]) || startsWith(buffer, [0x4d, 0x4d, 0x00, 0x2a])) kinds.add('image/tiff');
  if (ascii(buffer, 0, 2) === 'BM' && buffer.length >= 26) kinds.add('image/bmp');
  if (isSafeSvg(buffer)) kinds.add('image/svg+xml');

  const brands = ftypBrands(buffer);
  if (brands.length) {
    if (brands.some(brand => ['avif', 'avis'].includes(brand))) kinds.add('image/avif');
    if (brands.some(brand => ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs'].includes(brand))) kinds.add('image/heic');
    if (brands.some(brand => ['mif1', 'mif2', 'msf1', 'heif'].includes(brand))) kinds.add('image/heif');
    if (brands.some(brand => brand.startsWith('3gp') || brand.startsWith('3g2'))) kinds.add('video/3gpp');
    if (brands.includes('qt  ')) kinds.add('video/quicktime');
    if (brands.some(brand => ['M4V ', 'M4VH', 'M4VP'].includes(brand))) kinds.add('video/x-m4v');
    if (brands.some(brand => ['M4A ', 'M4B ', 'F4A ', 'F4B '].includes(brand))) kinds.add('audio/mp4');
    if (brands.some(brand => ['isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'avc1', 'mp41', 'mp42', 'dash', 'mp4v'].includes(brand))) {
      kinds.add('video/mp4');
      kinds.add('audio/mp4');
    }
  }

  if (startsWith(buffer, [0x1a, 0x45, 0xdf, 0xa3])) {
    const head = buffer.subarray(0, Math.min(buffer.length, 8192)).toString('latin1').toLowerCase();
    if (head.includes('matroska')) kinds.add('video/x-matroska');
    else if (head.includes('webm')) {
      kinds.add('video/webm');
      kinds.add('audio/webm');
    } else {
      kinds.add('video/x-matroska');
      kinds.add('video/webm');
      kinds.add('audio/webm');
    }
  }
  if (ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 4) === 'AVI ') kinds.add('video/x-msvideo');
  if (startsWith(buffer, [0x00, 0x00, 0x01, 0xba]) || startsWith(buffer, [0x00, 0x00, 0x01, 0xb3])) kinds.add('video/mpeg');
  if (buffer.length >= 377 && buffer[0] === 0x47 && buffer[188] === 0x47 && buffer[376] === 0x47) kinds.add('video/mp2t');
  if (buffer.length >= 389 && buffer[4] === 0x47 && buffer[196] === 0x47 && buffer[388] === 0x47) kinds.add('video/mp2t');

  if (ascii(buffer, 0, 3) === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0 && (buffer[1] & 0x06) !== 0)) kinds.add('audio/mpeg');
  if (buffer[0] === 0xff && (buffer[1] & 0xf6) === 0xf0) kinds.add('audio/aac');
  if (ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 4) === 'WAVE') kinds.add('audio/wav');
  if (ascii(buffer, 0, 4) === 'OggS') {
    const head = buffer.subarray(0, Math.min(buffer.length, 8192)).toString('latin1');
    if (head.includes('OpusHead')) kinds.add('audio/opus');
    else kinds.add('audio/ogg');
  }
  if (ascii(buffer, 0, 4) === 'fLaC') kinds.add('audio/flac');
  if (ascii(buffer, 0, 6) === '#!AMR\n' || ascii(buffer, 0, 9) === '#!AMR-WB\n') kinds.add('audio/amr');
  if (ascii(buffer, 0, 4) === 'FORM' && ['AIFF', 'AIFC'].includes(ascii(buffer, 8, 4))) kinds.add('audio/aiff');

  if (ascii(buffer, 0, 5) === '%PDF-') kinds.add('application/pdf');
  if (startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    kinds.add('application/msword');
    kinds.add('application/vnd.ms-excel');
    kinds.add('application/vnd.ms-powerpoint');
  }
  if (startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) || startsWith(buffer, [0x50, 0x4b, 0x05, 0x06]) || startsWith(buffer, [0x50, 0x4b, 0x07, 0x08])) {
    for (const format of ROOM_MEDIA_FORMATS.filter(item => item.kind === 'document' && ['docx', 'xlsx', 'pptx', 'zip', 'odt', 'ods', 'odp', 'epub'].includes(item.extension))) {
      kinds.add(format.mimeType);
    }
  }
  const textHead = buffer.subarray(0, Math.min(buffer.length, 4096)).toString('utf8').trimStart();
  if (textHead.startsWith('{\\rtf')) kinds.add('application/rtf');
  else if (isTextBuffer(buffer)) {
    kinds.add('text/plain');
    kinds.add('text/csv');
    kinds.add('text/markdown');
    kinds.add('application/json');
  }
  return kinds;
}

export function detectRoomMediaFormat(buffer, declaredMimeType, fileName, expectedKind = null) {
  if (!buffer?.length || isExecutableSignature(buffer)) return null;
  const signatures = signatureKinds(buffer);
  const declared = roomMediaFormatForMime(declaredMimeType);
  const named = roomMediaFormatForName(fileName);
  const candidates = [named, declared].filter(Boolean);
  for (const candidate of candidates) {
    if (expectedKind && candidate.kind !== expectedKind) continue;
    if (signatures.has(candidate.mimeType)) return candidate;
  }
  if (named || declared) return null;
  const detected = [...signatures].map(mimeType => BY_MIME.get(mimeType)).filter(Boolean)
    .filter(format => !expectedKind || format.kind === expectedKind);
  if (detected.length === 1) return detected[0];
  if (detected.length > 1 && !named && !declared) {
    const preferred = ['video/mp4', 'audio/mp4', 'video/webm', 'application/zip', 'text/plain'];
    return detected.find(format => preferred.includes(format.mimeType)) || detected[0];
  }
  return null;
}

export function roomMediaSignatureOk(buffer, mimeType, fileName = '') {
  const format = roomMediaFormatForMime(mimeType);
  if (!format) return false;
  return detectRoomMediaFormat(buffer, mimeType, fileName || `file.${format.extension}`, format.kind)?.mimeType === format.mimeType;
}

export function readRoomMediaHead(filePath, maxBytes = 262144) {
  const handle = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(maxBytes);
    const bytes = fs.readSync(handle, buffer, 0, maxBytes, 0);
    return buffer.subarray(0, bytes);
  } finally {
    fs.closeSync(handle);
  }
}

export async function readRoomMediaHeadAsync(filePath, maxBytes = 262144) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(maxBytes);
    const { bytesRead } = await handle.read(buffer, 0, maxBytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

function findEndOfCentralDirectory(buffer) {
  const min = Math.max(0, buffer.length - 65557);
  for (let offset = buffer.length - 22; offset >= min; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  return -1;
}

export function zipEntries(buffer, maxEntries = 500) {
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) return null;
  const count = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (count > maxEntries || centralOffset + centralSize > buffer.length) return null;
  const entries = [];
  let offset = centralOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) return null;
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd + extraLength + commentLength > buffer.length) return null;
    const name = buffer.subarray(nameStart, nameEnd).toString('utf8').replace(/\\/g, '/');
    totalUncompressed += uncompressedSize;
    entries.push({ name, flags, method, compressedSize, uncompressedSize, localOffset });
    offset = nameEnd + extraLength + commentLength;
  }
  return { entries, totalUncompressed };
}

export const DOCUMENT_PREVIEW_TIME_BUDGET_MS = 1500;
export const DOCUMENT_PREVIEW_DECOMPRESSED_MAX_BYTES = 8 * 1024 * 1024;
export const DOCUMENT_PREVIEW_ENTRY_MAX_BYTES = 2 * 1024 * 1024;

function makeDocumentPreviewBudget(options = {}) {
  const timeBudgetMs = Number.isFinite(Number(options.timeBudgetMs))
    ? Math.max(0, Number(options.timeBudgetMs)) : DOCUMENT_PREVIEW_TIME_BUDGET_MS;
  const maxBytes = Number.isFinite(Number(options.decompressedMaxBytes))
    ? Math.max(0, Number(options.decompressedMaxBytes)) : DOCUMENT_PREVIEW_DECOMPRESSED_MAX_BYTES;
  return {
    deadline: Date.now() + timeBudgetMs,
    remainingBytes: maxBytes,
    exhausted: false,
    check(bytes = 0) {
      if (this.exhausted || Date.now() >= this.deadline || bytes > this.remainingBytes) {
        this.exhausted = true;
        return false;
      }
      return true;
    },
    spend(bytes) {
      this.remainingBytes = Math.max(0, this.remainingBytes - Math.max(0, Number(bytes) || 0));
      if (this.remainingBytes <= 0) this.exhausted = true;
    },
  };
}

function zipEntryData(buffer, entry, maxBytes = DOCUMENT_PREVIEW_ENTRY_MAX_BYTES) {
  if (!entry || entry.uncompressedSize > maxBytes || (entry.method === 0 && entry.compressedSize > maxBytes) || entry.flags & 1) return null;
  const offset = entry.localOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) return null;
  const nameLength = buffer.readUInt16LE(offset + 26);
  const extraLength = buffer.readUInt16LE(offset + 28);
  const start = offset + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > buffer.length) return null;
  const data = buffer.subarray(start, end);
  try {
    if (entry.method === 0) return Buffer.from(data);
    if (entry.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: maxBytes });
  } catch {
    return null;
  }
  return null;
}

async function zipEntryDataAsync(buffer, entry, maxBytes = DOCUMENT_PREVIEW_ENTRY_MAX_BYTES) {
  if (!entry || entry.uncompressedSize > maxBytes || (entry.method === 0 && entry.compressedSize > maxBytes) || entry.flags & 1) return null;
  const offset = entry.localOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) return null;
  const nameLength = buffer.readUInt16LE(offset + 26);
  const extraLength = buffer.readUInt16LE(offset + 28);
  const start = offset + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > buffer.length) return null;
  const data = buffer.subarray(start, end);
  try {
    if (entry.method === 0) return Buffer.from(data);
    if (entry.method === 8) return await inflateRawAsync(data, { maxOutputLength: maxBytes });
  } catch {
    return null;
  }
  return null;
}

const ZIP_DOCUMENT_EXTENSIONS = new Set(['docx', 'xlsx', 'pptx', 'zip', 'odt', 'ods', 'odp', 'epub']);
const REQUIRED_ZIP_ENTRIES = {
  docx: ['[Content_Types].xml', 'word/document.xml'],
  xlsx: ['[Content_Types].xml', 'xl/workbook.xml'],
  pptx: ['[Content_Types].xml', 'ppt/presentation.xml'],
  odt: ['mimetype', 'content.xml'],
  ods: ['mimetype', 'content.xml'],
  odp: ['mimetype', 'content.xml'],
  epub: ['mimetype', 'META-INF/container.xml'],
};

function unsafeZipEntryName(name) {
  return !name || name.startsWith('/') || name.split('/').includes('..') || /^[a-z]:/i.test(name);
}

function validateRoomDocumentHead(head, format) {
  if (isExecutableSignature(head)) return { ok: false, error: 'That file type is not allowed.' };
  if (!roomMediaSignatureOk(head, format.mimeType, `file.${format.extension}`)) {
    return { ok: false, error: 'That document does not match its file type. Please send the original file again.' };
  }
  return { ok: true };
}

function validateRoomZipBuffer(buffer, format) {
  const zip = zipEntries(buffer);
  if (!zip) return { ok: false, error: 'That document package could not be read safely.' };
  if (zip.totalUncompressed > 250 * 1024 * 1024) return { ok: false, error: 'That document expands too much to open safely.' };
  if (zip.entries.some(entry => entry.method === 0 && entry.compressedSize !== entry.uncompressedSize)) {
    return { ok: false, error: 'That document package could not be read safely.' };
  }
  if (zip.entries.some(entry => unsafeZipEntryName(entry.name) || entry.flags & 1)) {
    return { ok: false, error: 'That document package is not safe to open.' };
  }
  if (zip.entries.some(entry => /(?:^|\/)vbaProject\.bin$/i.test(entry.name))) {
    return { ok: false, error: 'Documents with macros are not allowed.' };
  }
  const names = new Set(zip.entries.map(entry => entry.name));
  const required = REQUIRED_ZIP_ENTRIES[format.extension] || [];
  if (required.some(name => !names.has(name))) {
    return { ok: false, error: 'That document does not match its file type. Please send the original file again.' };
  }
  return { ok: true };
}

export function validateRoomDocumentFile(filePath, format) {
  const stat = fs.statSync(filePath);
  if (!stat.size) return { ok: false, error: 'That document is empty.' };
  const head = readRoomMediaHead(filePath, 262144);
  const headCheck = validateRoomDocumentHead(head, format);
  if (!headCheck.ok) return headCheck;
  if (ZIP_DOCUMENT_EXTENSIONS.has(format.extension)) {
    return validateRoomZipBuffer(fs.readFileSync(filePath), format);
  }
  if (format.extension === 'json') {
    try { JSON.parse(fs.readFileSync(filePath, 'utf8')); }
    catch { return { ok: false, error: 'That JSON file could not be read.' }; }
  }
  return { ok: true };
}

export async function validateRoomDocumentFileAsync(filePath, format, preloadedHead = null) {
  const stat = await fs.promises.stat(filePath);
  if (!stat.size) return { ok: false, error: 'That document is empty.' };
  const head = preloadedHead || await readRoomMediaHeadAsync(filePath, 262144);
  const headCheck = validateRoomDocumentHead(head, format);
  if (!headCheck.ok) return headCheck;
  if (ZIP_DOCUMENT_EXTENSIONS.has(format.extension)) {
    const buffer = await fs.promises.readFile(filePath);
    await yieldToEventLoop();
    return validateRoomZipBuffer(buffer, format);
  }
  if (format.extension === 'json') {
    const text = await fs.promises.readFile(filePath, 'utf8');
    await yieldToEventLoop();
    try { JSON.parse(text); }
    catch { return { ok: false, error: 'That JSON file could not be read.' }; }
  }
  return { ok: true };
}

function decodeXmlEntities(text) {
  return String(text || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Math.min(0x10ffff, Number(code) || 32)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Math.min(0x10ffff, Number.parseInt(code, 16) || 32)));
}

function xmlToText(xml) {
  return decodeXmlEntities(String(xml || '')
    .replace(/<w:tab\b[^>]*\/>/gi, '\t')
    .replace(/<\/(?:w:p|a:p|text:p|text:h|row|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanPreviewText(text, maxChars = 16000) {
  const clean = String(text || '').replace(/\u0000/g, '').replace(/\r\n?/g, '\n').trim();
  return { text: clean.slice(0, maxChars), truncated: clean.length > maxChars };
}

function findNextPdfStream(raw, fromPos, budget) {
  let searchPos = fromPos;
  while (searchPos < raw.length) {
    if (!budget.check(1)) return null;
    const marker = raw.indexOf('stream', searchPos);
    if (marker < 0) return null;
    if (marker >= 3 && raw.slice(marker - 3, marker) === 'end') {
      searchPos = marker + 6;
      continue;
    }
    let start = -1;
    if (raw[marker + 6] === '\n') start = marker + 7;
    else if (raw[marker + 6] === '\r' && raw[marker + 7] === '\n') start = marker + 8;
    else {
      searchPos = marker + 6;
      continue;
    }
    let endSearch = start;
    while (endSearch < raw.length) {
      if (!budget.check(1)) return null;
      const endMarker = raw.indexOf('endstream', endSearch);
      if (endMarker < 0) return null;
      if (endMarker > start && raw[endMarker - 1] === '\n') {
        const end = endMarker >= start + 2 && raw[endMarker - 2] === '\r' ? endMarker - 2 : endMarker - 1;
        return { marker, start, end, nextPos: endMarker + 9 };
      }
      endSearch = endMarker + 9;
    }
    return null;
  }
  return null;
}

function pdfStreamHasFilter(raw, marker) {
  const dictStart = raw.lastIndexOf('<<', marker);
  const dictHeader = dictStart >= 0 && marker - dictStart <= 4096
    ? raw.slice(dictStart, marker)
    : raw.slice(Math.max(0, marker - 512), marker);
  return /\/Filter\b/.test(dictHeader);
}

function looksLikeZlibStream(buffer) {
  return buffer.length >= 2 && buffer[0] === 0x78
    && (buffer[1] === 0x01 || buffer[1] === 0x5e || buffer[1] === 0x9c || buffer[1] === 0xda);
}

function appendPdfTextPieces(text, pieces, totalLength, maxLength = 24000) {
  for (const item of text.matchAll(/\((?:\\.|[^\\)]){1,500}\)\s*Tj/g)) {
    const value = item[0].slice(1, item[0].lastIndexOf(')')).replace(/\\([()\\])/g, '$1');
    pieces.push(value);
    totalLength += value.length + 1;
    if (totalLength >= maxLength) return totalLength;
  }
  for (const item of text.matchAll(/\[([\s\S]{0,2000}?)\]\s*TJ/g)) {
    for (const part of item[1].matchAll(/\((?:\\.|[^\\)]){1,500}\)/g)) {
      const value = part[0].slice(1, -1).replace(/\\([()\\])/g, '$1');
      pieces.push(value);
      totalLength += value.length + 1;
      if (totalLength >= maxLength) return totalLength;
    }
  }
  return totalLength;
}

function pdfPreview(buffer, budget) {
  const raw = buffer.toString('latin1');
  const warnings = [];
  if (/\/(?:JavaScript|JS|OpenAction|Launch|EmbeddedFile)\b/.test(raw)) warnings.push('This PDF contains active content. It is shown as text only.');
  const pageCount = (raw.match(/\/Type\s*\/Page\b/g) || []).length;
  const title = raw.match(/\/Title\s*\(([^)]{1,200})\)/)?.[1]?.replace(/\\([()\\])/g, '$1') || '';
  const pieces = [];
  let totalLength = 0;
  let pos = 0;
  let streams = 0;
  while (streams < 80 && totalLength < 24000) {
    if (!budget.check(1)) break;
    const found = findNextPdfStream(raw, pos, budget);
    if (!found) break;
    pos = found.nextPos;
    streams += 1;
    let content = Buffer.from(raw.slice(found.start, found.end), 'latin1');
    const outputCap = Math.min(DOCUMENT_PREVIEW_ENTRY_MAX_BYTES, budget.remainingBytes);
    const hasFilter = pdfStreamHasFilter(raw, found.marker);
    if (hasFilter || looksLikeZlibStream(content)) {
      try {
        content = zlib.inflateSync(content, { maxOutputLength: outputCap });
      } catch {
        budget.spend(Math.min(content.length, outputCap));
        continue;
      }
    }
    if (content.length > outputCap) content = content.subarray(0, outputCap);
    budget.spend(content.length);
    totalLength = appendPdfTextPieces(content.toString('latin1'), pieces, totalLength);
  }
  const cleaned = cleanPreviewText(pieces.join(' ').replace(/\s+/g, ' '));
  if (budget.exhausted) warnings.push('Preview stopped at the safe time or size limit.');
  return { title, pageCount: pageCount || undefined, warnings, ...cleaned, truncated: cleaned.truncated || budget.exhausted };
}

function legacyOfficePreview(buffer, budget) {
  const pieces = [];
  if (!budget.check(1)) {
    return { text: '', truncated: true, warnings: ['Preview stopped at the safe time or size limit.'] };
  }
  const scan = buffer.subarray(0, Math.min(buffer.length, 4 * 1024 * 1024));
  budget.spend(scan.length);
  const asciiText = scan.toString('latin1').match(/[\x20-\x7e]{5,}/g) || [];
  const utf16 = budget.check(1)
    ? scan.toString('utf16le').match(/[\x20-\x7e\u00a0-\u024f\u0900-\u097f]{5,}/g) || [] : [];
  for (const item of [...utf16, ...asciiText]) {
    const clean = item.replace(/\s+/g, ' ').trim();
    if (clean.length >= 5 && !/^(?:Microsoft|Office|Word|Excel|PowerPoint|Root Entry|SummaryInformation|DocumentSummaryInformation)/i.test(clean)) pieces.push(clean);
    if (pieces.join('\n').length > 24000) break;
  }
  const cleaned = cleanPreviewText([...new Set(pieces)].slice(0, 240).join('\n'));
  return {
    ...cleaned,
    truncated: cleaned.truncated || budget.exhausted || scan.length < buffer.length,
    warnings: budget.exhausted ? ['Preview stopped at the safe time or size limit.'] : [],
  };
}

function zipDocumentPreview(buffer, format, budget) {
  const zip = zipEntries(buffer);
  if (!zip) return { text: '', truncated: false, entries: [], warnings: ['This package could not be previewed safely.'] };
  const entries = zip.entries.filter(entry => !entry.name.endsWith('/')).slice(0, 200)
    .map(entry => ({ name: entry.name.slice(0, 180), bytes: entry.uncompressedSize }));
  const wanted = {
    docx: [/^word\/document\.xml$/],
    xlsx: [/^xl\/sharedStrings\.xml$/, /^xl\/worksheets\/sheet\d+\.xml$/],
    pptx: [/^ppt\/slides\/slide\d+\.xml$/],
    odt: [/^content\.xml$/],
    ods: [/^content\.xml$/],
    odp: [/^content\.xml$/],
    epub: [/\.(?:xhtml|html|htm)$/i],
    zip: [],
  }[format.extension] || [];
  const pieces = [];
  for (const entry of zip.entries) {
    if (!wanted.some(pattern => pattern.test(entry.name))) continue;
    const entryCap = Math.min(DOCUMENT_PREVIEW_ENTRY_MAX_BYTES, budget.remainingBytes);
    if (!budget.check(1) || entry.uncompressedSize > entryCap) {
      budget.exhausted = true;
      break;
    }
    const data = zipEntryData(buffer, entry, entryCap);
    if (!data) continue;
    budget.spend(data.length);
    const text = xmlToText(data.toString('utf8'));
    if (text) pieces.push(text);
    if (budget.exhausted) break;
    if (pieces.join('\n\n').length > 24000) break;
  }
  const cleaned = cleanPreviewText(pieces.join('\n\n'));
  return {
    ...cleaned,
    truncated: cleaned.truncated || budget.exhausted,
    entries,
    warnings: budget.exhausted ? ['Preview stopped at the safe time or size limit.'] : [],
  };
}

export function roomDocumentPreviewFromBuffer(buffer, format, fileName, options = {}) {
  const base = {
    kind: 'document',
    format: format.label,
    fileName,
    bytes: buffer.length,
    safePreview: true,
    entries: [],
    warnings: [],
    title: '',
    text: '',
    truncated: false,
  };
  const budget = makeDocumentPreviewBudget(options);
  if (format.extension === 'pdf') return { ...base, ...pdfPreview(buffer, budget) };
  if (['doc', 'xls', 'ppt'].includes(format.extension)) return { ...base, ...legacyOfficePreview(buffer, budget) };
  if (['docx', 'xlsx', 'pptx', 'zip', 'odt', 'ods', 'odp', 'epub'].includes(format.extension)) {
    return { ...base, ...zipDocumentPreview(buffer, format, budget) };
  }
  const textBuffer = buffer.subarray(0, Math.min(buffer.length, 256 * 1024));
  let text = textBuffer.toString('utf8');
  if (format.extension === 'rtf') {
    text = text.replace(/\\par[d]?\b/g, '\n').replace(/\\'[0-9a-f]{2}/gi, ' ')
      .replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '');
  }
  if (format.extension === 'json' && textBuffer.length === buffer.length) {
    try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* validation already ran */ }
  }
  const cleaned = cleanPreviewText(text);
  return { ...base, ...cleaned, truncated: cleaned.truncated || textBuffer.length < buffer.length };
}

export function roomDocumentPreview(filePath, format, fileName, options = {}) {
  const buffer = fs.readFileSync(filePath);
  return roomDocumentPreviewFromBuffer(buffer, format, fileName, options);
}

async function pdfPreviewAsync(buffer, budget) {
  const raw = buffer.toString('latin1');
  const warnings = [];
  if (/\/(?:JavaScript|JS|OpenAction|Launch|EmbeddedFile)\b/.test(raw)) warnings.push('This PDF contains active content. It is shown as text only.');
  const pageCount = (raw.match(/\/Type\s*\/Page\b/g) || []).length;
  const title = raw.match(/\/Title\s*\(([^)]{1,200})\)/)?.[1]?.replace(/\\([()\\])/g, '$1') || '';
  const pieces = [];
  let totalLength = 0;
  let pos = 0;
  let streams = 0;
  while (streams < 80 && totalLength < 24000) {
    if (!budget.check(1)) break;
    const found = findNextPdfStream(raw, pos, budget);
    if (!found) break;
    pos = found.nextPos;
    streams += 1;
    let content = Buffer.from(raw.slice(found.start, found.end), 'latin1');
    const outputCap = Math.min(DOCUMENT_PREVIEW_ENTRY_MAX_BYTES, budget.remainingBytes);
    const hasFilter = pdfStreamHasFilter(raw, found.marker);
    if (hasFilter || looksLikeZlibStream(content)) {
      try {
        content = await inflateAsync(content, { maxOutputLength: outputCap });
      } catch {
        budget.spend(Math.min(content.length, outputCap));
        if (streams % 8 === 0) await yieldToEventLoop();
        continue;
      }
    }
    if (content.length > outputCap) content = content.subarray(0, outputCap);
    budget.spend(content.length);
    totalLength = appendPdfTextPieces(content.toString('latin1'), pieces, totalLength);
    if (streams % 8 === 0) await yieldToEventLoop();
  }
  const cleaned = cleanPreviewText(pieces.join(' ').replace(/\s+/g, ' '));
  if (budget.exhausted) warnings.push('Preview stopped at the safe time or size limit.');
  return { title, pageCount: pageCount || undefined, warnings, ...cleaned, truncated: cleaned.truncated || budget.exhausted };
}

async function zipDocumentPreviewAsync(buffer, format, budget) {
  const zip = zipEntries(buffer);
  if (!zip) return { text: '', truncated: false, entries: [], warnings: ['This package could not be previewed safely.'] };
  const entries = zip.entries.filter(entry => !entry.name.endsWith('/')).slice(0, 200)
    .map(entry => ({ name: entry.name.slice(0, 180), bytes: entry.uncompressedSize }));
  const wanted = {
    docx: [/^word\/document\.xml$/],
    xlsx: [/^xl\/sharedStrings\.xml$/, /^xl\/worksheets\/sheet\d+\.xml$/],
    pptx: [/^ppt\/slides\/slide\d+\.xml$/],
    odt: [/^content\.xml$/],
    ods: [/^content\.xml$/],
    odp: [/^content\.xml$/],
    epub: [/\.(?:xhtml|html|htm)$/i],
    zip: [],
  }[format.extension] || [];
  const pieces = [];
  for (const entry of zip.entries) {
    if (!wanted.some(pattern => pattern.test(entry.name))) continue;
    const entryCap = Math.min(DOCUMENT_PREVIEW_ENTRY_MAX_BYTES, budget.remainingBytes);
    if (!budget.check(1) || entry.uncompressedSize > entryCap) {
      budget.exhausted = true;
      break;
    }
    const data = await zipEntryDataAsync(buffer, entry, entryCap);
    if (!data) continue;
    budget.spend(data.length);
    const text = xmlToText(data.toString('utf8'));
    if (text) pieces.push(text);
    if (budget.exhausted) break;
    if (pieces.join('\n\n').length > 24000) break;
    await yieldToEventLoop();
  }
  const cleaned = cleanPreviewText(pieces.join('\n\n'));
  return {
    ...cleaned,
    truncated: cleaned.truncated || budget.exhausted,
    entries,
    warnings: budget.exhausted ? ['Preview stopped at the safe time or size limit.'] : [],
  };
}

export async function roomDocumentPreviewFromBufferAsync(buffer, format, fileName, options = {}) {
  const base = {
    kind: 'document',
    format: format.label,
    fileName,
    bytes: buffer.length,
    safePreview: true,
    entries: [],
    warnings: [],
    title: '',
    text: '',
    truncated: false,
  };
  const budget = makeDocumentPreviewBudget(options);
  if (format.extension === 'pdf') return { ...base, ...(await pdfPreviewAsync(buffer, budget)) };
  if (['doc', 'xls', 'ppt'].includes(format.extension)) {
    await yieldToEventLoop();
    return { ...base, ...legacyOfficePreview(buffer, budget) };
  }
  if (ZIP_DOCUMENT_EXTENSIONS.has(format.extension)) {
    return { ...base, ...(await zipDocumentPreviewAsync(buffer, format, budget)) };
  }
  const textBuffer = buffer.subarray(0, Math.min(buffer.length, 256 * 1024));
  let text = textBuffer.toString('utf8');
  if (format.extension === 'rtf') {
    text = text.replace(/\\par[d]?\b/g, '\n').replace(/\\'[0-9a-f]{2}/gi, ' ')
      .replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '');
  }
  if (format.extension === 'json' && textBuffer.length === buffer.length) {
    try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* validation already ran */ }
  }
  const cleaned = cleanPreviewText(text);
  return { ...base, ...cleaned, truncated: cleaned.truncated || textBuffer.length < buffer.length };
}
