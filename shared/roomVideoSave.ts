import { classifyRoomMediaFile } from './roomMediaFormats';

export interface RoomVideoSaveProgress {
  writtenBytes: number;
  totalBytes: number;
  fraction: number;
}

export function roomVideoExtension(mimeType?: string, fileName?: string): string {
  const format = classifyRoomMediaFile(mimeType, fileName);
  return format?.kind === 'video' ? format.extension : 'mp4';
}

export function roomVideoQualityLabel(width?: number, height?: number): string {
  const shortSide = Math.min(width || 0, height || 0);
  if (shortSide >= 2000) return '2160p';
  if (shortSide >= 1300) return '1440p';
  if (shortSide >= 1000) return '1080p';
  if (shortSide >= 680) return '720p';
  if (shortSide >= 440) return '480p';
  if (shortSide >= 320) return '360p';
  if (width && height) return `${Math.round(width)} x ${Math.round(height)}`;
  return 'Original quality';
}

export function roomVideoSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'Size unknown';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Compact chat badge: original video size where available, without codec
 * details or decimal precision. Omit unavailable size rather than saying 0 KB. */
export function roomVideoChatSizeLabel(message: { originalBytes?: number; bytes: number }): string {
  const valid = (value: number | undefined): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0;
  const bytes = valid(message.originalBytes) ? message.originalBytes : message.bytes;
  if (!valid(bytes)) return '';
  if (bytes < 1024) return `${Math.max(1, Math.round(bytes))} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
}

export function roomVideoChatBadgeLabel(message: { originalBytes?: number; bytes: number; durationMs: number }): string {
  const duration = roomVideoDurationLabel(Number.isFinite(message.durationMs) ? message.durationMs : 0);
  const size = roomVideoChatSizeLabel(message);
  return size ? `${duration} · ${size}` : duration;
}

export function roomVideoDurationLabel(durationMs: number): string {
  const total = Math.max(0, Math.round((durationMs || 0) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function roomVideoFullLabel(message: {
  width?: number;
  height?: number;
  bytes: number;
  originalBytes?: number;
  durationMs: number;
}): string {
  return `${roomVideoQualityLabel(message.width, message.height)} · ${roomVideoSizeLabel(message.originalBytes ?? message.bytes)} · ${roomVideoDurationLabel(message.durationMs)}`;
}

export function roomVideoSaveProgress(writtenBytes: number, totalBytes: number, fallbackTotal = 0): RoomVideoSaveProgress {
  const total = totalBytes > 0 ? totalBytes : Math.max(0, fallbackTotal);
  const written = Math.max(0, writtenBytes || 0);
  return {
    writtenBytes: written,
    totalBytes: total,
    fraction: total > 0 ? Math.min(1, written / total) : 0,
  };
}
