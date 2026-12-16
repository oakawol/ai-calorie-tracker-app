export interface RoomVideoSaveProgress {
  writtenBytes: number;
  totalBytes: number;
  fraction: number;
}

export function roomVideoExtension(mimeType?: string, fileName?: string): string {
  const fromName = fileName?.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase();
  if (fromName && ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', '3gp'].includes(fromName)) return fromName;
  if (mimeType?.includes('quicktime')) return 'mov';
  if (mimeType?.includes('webm')) return 'webm';
  if (mimeType?.includes('x-m4v')) return 'm4v';
  if (mimeType?.includes('3gpp')) return '3gp';
  if (mimeType?.includes('x-matroska')) return 'mkv';
  if (mimeType?.includes('x-msvideo')) return 'avi';
  return 'mp4';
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
  durationMs: number;
}): string {
  return `${roomVideoQualityLabel(message.width, message.height)} · ${roomVideoSizeLabel(message.bytes)} · ${roomVideoDurationLabel(message.durationMs)}`;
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
