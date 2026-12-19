import { roomMediaFormatsForKind } from './roomMediaFormats';

// Chat room photos keep their original bytes end to end.
// The bubble shows a separate thumbnail made on the server.
// Full view can use a safe preview. Gallery save uses the original file.
export const ROOM_IMAGE_MAX_BYTES = 25 * 1024 * 1024;

export const ROOM_IMAGE_EXTENSIONS: Record<string, string> = Object.fromEntries(
  roomMediaFormatsForKind('image').map(format => [format.mimeType, format.extension]),
);

const MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/x-jpeg': 'image/jpeg',
  'image/x-png': 'image/png',
  'image/x-ms-bmp': 'image/bmp',
  'image/heic-sequence': 'image/heic',
  'image/heif-sequence': 'image/heif',
  'image/avif-sequence': 'image/avif',
};

const EXTENSION_MIME_TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', pjpeg: 'image/jpeg',
  png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  heic: 'image/heic', heif: 'image/heif', avif: 'image/avif',
  tif: 'image/tiff', tiff: 'image/tiff', bmp: 'image/bmp', dib: 'image/bmp',
  svg: 'image/svg+xml',
};

function cleanMimeType(mimeType: string | null | undefined): string {
  return String(mimeType || '').split(';')[0]!.trim().toLowerCase();
}

export function normalizeRoomImageMimeType(mimeType: string | null | undefined): string | null {
  const clean = cleanMimeType(mimeType);
  if (ROOM_IMAGE_EXTENSIONS[clean]) return clean;
  return MIME_ALIASES[clean] ?? null;
}

function extensionFromName(value: string | null | undefined): string {
  let path = String(value || '').split('?')[0]!.split('#')[0]!;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the raw path when it is not valid URI text.
  }
  const name = path.split(/[\\/]/).pop() || '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).trim().toLowerCase() : '';
}

export function roomImageMimeTypeFromName(value: string | null | undefined): string | null {
  return EXTENSION_MIME_TYPES[extensionFromName(value)] ?? null;
}

export function roomImageMimeType(mimeType: string | null | undefined, uri: string | null | undefined): string | null {
  return normalizeRoomImageMimeType(mimeType) ?? roomImageMimeTypeFromName(uri);
}

function ascii(bytes: ArrayLike<number>, start: number, length: number): string {
  let value = '';
  for (let index = start; index < start + length && index < bytes.length; index += 1) {
    value += String.fromCharCode(bytes[index] ?? 0);
  }
  return value;
}

function isoBrandMimeType(brand: string): string | null {
  if (brand === 'avif' || brand === 'avis') return 'image/avif';
  if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs'].includes(brand)) return 'image/heic';
  if (['mif1', 'mif2', 'msf1'].includes(brand)) return 'image/heif';
  return null;
}

// The file signature wins over every label that came with the file.
// This keeps a JPEG previewable even when an older record says HEIC.
export function detectRoomImageMimeType(bytes: ArrayLike<number> | null | undefined): string | null {
  if (!bytes || bytes.length < 4) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (
    bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return 'image/png';
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'image/webp';
  if (bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(ascii(bytes, 0, 6))) return 'image/gif';
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00)
    || (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
  ) return 'image/tiff';
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
  const textHead = ascii(bytes, 0, Math.min(bytes.length, 256)).replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (textHead.startsWith('<svg') || (textHead.startsWith('<?xml') && textHead.includes('<svg'))) return 'image/svg+xml';
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') {
    const declaredSize = ((bytes[0] ?? 0) * 0x1000000)
      + ((bytes[1] ?? 0) * 0x10000)
      + ((bytes[2] ?? 0) * 0x100)
      + (bytes[3] ?? 0);
    const boxEnd = declaredSize >= 16 ? Math.min(bytes.length, declaredSize) : bytes.length;
    const major = isoBrandMimeType(ascii(bytes, 8, 4));
    if (major) return major;
    for (let offset = 16; offset + 4 <= boxEnd; offset += 4) {
      const compatible = isoBrandMimeType(ascii(bytes, offset, 4));
      if (compatible) return compatible;
    }
  }
  return null;
}

export function resolveRoomImageMimeType(options: {
  bytes?: ArrayLike<number> | null;
  mimeType?: string | null;
  fileName?: string | null;
  uri?: string | null;
}): string | null {
  return detectRoomImageMimeType(options.bytes)
    ?? normalizeRoomImageMimeType(options.mimeType)
    ?? roomImageMimeTypeFromName(options.fileName)
    ?? roomImageMimeTypeFromName(options.uri);
}

export function isSupportedRoomImageMimeType(mimeType: string | null | undefined): boolean {
  return normalizeRoomImageMimeType(mimeType) !== null;
}

export function roomImageFormatLabel(mimeType: string | null | undefined): string | null {
  const normalized = normalizeRoomImageMimeType(mimeType);
  if (!normalized) return null;
  const labels: Record<string, string> = {
    'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP',
    'image/heic': 'HEIC', 'image/heif': 'HEIF', 'image/avif': 'AVIF',
    'image/gif': 'GIF', 'image/tiff': 'TIFF', 'image/bmp': 'BMP',
    'image/svg+xml': 'SVG',
  };
  return labels[normalized] ?? normalized.split('/')[1]!.toUpperCase();
}

export function roomImageExtension(mimeType: string | null | undefined, fileName?: string | null): string {
  const resolved = resolveRoomImageMimeType({ mimeType, fileName });
  return resolved ? ROOM_IMAGE_EXTENSIONS[resolved]! : 'jpg';
}

export function roomImageNeedsSafePreview(mimeType: string | null | undefined): boolean {
  const normalized = normalizeRoomImageMimeType(mimeType);
  return normalized !== null && ['image/tiff', 'image/bmp', 'image/svg+xml', 'image/avif'].includes(normalized);
}

// Camera formats can carry EXIF or container rotation that phone image
// views do not apply consistently. Fullscreen display uses the server
// preview with rotation baked into pixels. Download still uses original.
export function roomImageUsesOrientedPreview(mimeType: string | null | undefined): boolean {
  const normalized = normalizeRoomImageMimeType(mimeType);
  return normalized !== null && [
    'image/jpeg', 'image/heic', 'image/heif',
    'image/tiff', 'image/bmp', 'image/svg+xml', 'image/avif',
  ].includes(normalized);
}

export function roomImageSizeLabel(bytes: number): string {
  if (!bytes || bytes < 1024) return 'HD';
  if (bytes < 1024 * 1024) return `HD · ${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `HD · ${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function isRoomStickerImage(message: { mimeType?: string; originalMimeType?: string; width?: number; height?: number; fileName?: string }): boolean {
  if (String(message.fileName || '').toLowerCase().includes('sticker')) return true;
  const mimeType = normalizeRoomImageMimeType(message.originalMimeType || message.mimeType);
  if (!mimeType || !['image/png', 'image/webp', 'image/gif'].includes(mimeType)) return false;
  const width = message.width ?? 0;
  const height = message.height ?? 0;
  const longest = Math.max(width, height);
  if (!longest || longest > 1024 || !width || !height) return false;
  const ratio = width / height;
  return ratio >= 0.5 && ratio <= 2;
}

export function roomImageFullLabel(message: { bytes?: number; originalBytes?: number; width?: number; height?: number }): string {
  const parts = ['HD'];
  const bytes = message.originalBytes ?? message.bytes ?? 0;
  if (bytes >= 1024 * 1024) parts.push(`${(bytes / 1024 / 1024).toFixed(1)} MB`);
  else if (bytes >= 1024) parts.push(`${Math.max(1, Math.round(bytes / 1024))} KB`);
  if ((message.width ?? 0) > 0 && (message.height ?? 0) > 0) parts.push(`${message.width} × ${message.height}`);
  return parts.join(' · ');
}

// Chat photo bubble size from the real photo shape, capped so a wide
// screenshot stays wide and a tall photo cannot take the whole screen.
// The box always keeps the exact photo aspect. Clamping the aspect made
// tall screenshots sit inside a wider box with black side gaps.
export function chatImageBubbleSize(
  width: number | null | undefined,
  height: number | null | undefined,
): { width: number; height: number } {
  const maxWidth = 264;
  const maxHeight = 330;
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 236, height: 236 };
  }
  const aspect = width / height;
  if (aspect >= maxWidth / maxHeight) {
    return { width: maxWidth, height: Math.max(1, Math.round(maxWidth / aspect)) };
  }
  return { width: Math.max(1, Math.round(maxHeight * aspect)), height: maxHeight };
}
