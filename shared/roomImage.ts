// Chat room photos keep their original bytes end to end.
// The bubble shows a separate thumbnail made on the server.
// Full view and gallery save always use the original file.
export const ROOM_IMAGE_MAX_BYTES = 25 * 1024 * 1024;

export const ROOM_IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/avif': 'avif',
};

const EXTENSION_MIME_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  avif: 'image/avif',
};

export function roomImageMimeType(mimeType: string | null | undefined, uri: string | null | undefined): string | null {
  const clean = String(mimeType || '').split(';')[0]!.trim().toLowerCase();
  if (ROOM_IMAGE_EXTENSIONS[clean]) return clean;
  const path = String(uri || '').split('?')[0]!.split('#')[0]!;
  const extension = path.includes('.') ? path.slice(path.lastIndexOf('.') + 1).toLowerCase() : '';
  return EXTENSION_MIME_TYPES[extension] ?? null;
}

export function roomImageExtension(mimeType: string | null | undefined): string {
  return ROOM_IMAGE_EXTENSIONS[String(mimeType || '').toLowerCase()] ?? 'jpg';
}

export function roomImageSizeLabel(bytes: number): string {
  if (!bytes || bytes < 1024) return 'HD';
  if (bytes < 1024 * 1024) return `HD · ${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `HD · ${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function isRoomStickerImage(message: { mimeType?: string; width?: number; height?: number; fileName?: string }): boolean {
  if (String(message.fileName || '').toLowerCase().includes('sticker')) return true;
  const mimeType = String(message.mimeType || '').split(';')[0]!.trim().toLowerCase();
  if (!['image/png', 'image/webp', 'image/gif'].includes(mimeType)) return false;
  const width = message.width ?? 0;
  const height = message.height ?? 0;
  const longest = Math.max(width, height);
  if (!longest || longest > 1024 || !width || !height) return false;
  const ratio = width / height;
  return ratio >= 0.5 && ratio <= 2;
}

export function roomImageFullLabel(message: { bytes?: number; width?: number; height?: number }): string {
  const parts = ['HD'];
  const bytes = message.bytes ?? 0;
  if (bytes >= 1024 * 1024) parts.push(`${(bytes / 1024 / 1024).toFixed(1)} MB`);
  else if (bytes >= 1024) parts.push(`${Math.max(1, Math.round(bytes / 1024))} KB`);
  if ((message.width ?? 0) > 0 && (message.height ?? 0) > 0) parts.push(`${message.width} × ${message.height}`);
  return parts.join(' · ');
}
