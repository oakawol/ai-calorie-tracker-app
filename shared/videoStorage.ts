export interface VideoStorageStatus {
  configured: boolean;
  usedBytes: number;
  reservedBytes: number;
  freeBytes: number;
  stopBytes: number;
  alertLevel: 'warning' | 'high' | 'stop' | null;
  alertLabel: string | null;
  cloudVideos: number;
  serverVideos: number;
}

function finiteNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function parseVideoStorageStatus(value: unknown): VideoStorageStatus | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const freeBytes = finiteNumber(raw.freeBytes) || 10_000_000_000;
  const stopBytes = finiteNumber(raw.stopBytes) || 9_500_000_000;
  const alertLevel = raw.alertLevel === 'warning' || raw.alertLevel === 'high' || raw.alertLevel === 'stop'
    ? raw.alertLevel
    : null;
  return {
    configured: raw.configured === true,
    usedBytes: finiteNumber(raw.usedBytes),
    reservedBytes: finiteNumber(raw.reservedBytes),
    freeBytes,
    stopBytes,
    alertLevel,
    alertLabel: typeof raw.alertLabel === 'string' ? raw.alertLabel : null,
    cloudVideos: Math.floor(finiteNumber(raw.cloudVideos)),
    serverVideos: Math.floor(finiteNumber(raw.serverVideos)),
  };
}

export function videoStorageSizeLabel(bytes: number): string {
  const gb = Math.max(0, bytes) / 1_000_000_000;
  if (gb >= 0.1) return `${gb.toFixed(gb >= 10 ? 0 : 2)} GB`;
  const mb = Math.max(0, bytes) / 1_000_000;
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}

export function videoStorageFraction(status: VideoStorageStatus): number {
  if (!status.freeBytes) return 0;
  return Math.min(1, Math.max(0, status.usedBytes / status.freeBytes));
}

export function videoStorageDetail(status: VideoStorageStatus | null): string {
  if (!status) return 'Checking video storage.';
  if (!status.configured) {
    return 'Videos stay on the private server until Cloudflare video storage is connected. Photos stay on the private server.';
  }
  if (status.alertLevel === 'stop') {
    return 'Cloud video storage is near the free limit. New videos stay on the private server.';
  }
  if (status.alertLevel === 'high') {
    return 'Cloud video storage is getting full. New videos will move to the private server near the free limit.';
  }
  if (status.alertLevel === 'warning') {
    return 'Cloud video storage has passed the first free limit alert.';
  }
  return 'Videos use private Cloudflare storage. Photos stay on the private server.';
}

export function trustedVideoSourceUrl(value: unknown, apiUrl: string): string | null {
  if (typeof value !== 'string' || !value) return null;
  try {
    const url = new URL(value);
    const api = new URL(apiUrl);
    if (url.protocol !== 'https:') return null;
    if (url.hostname === api.hostname) return url.toString();
    if (/(^|\.)r2\.cloudflarestorage\.com$/i.test(url.hostname)) return url.toString();
    return null;
  } catch {
    return null;
  }
}
