export const roomVideoSpeeds = [1, 2, 3] as const;

export type RoomVideoSpeed = (typeof roomVideoSpeeds)[number];

export function nextRoomVideoSpeed(speed: RoomVideoSpeed): RoomVideoSpeed {
  if (speed === 1) return 2;
  if (speed === 2) return 3;
  return 1;
}

export function formatRoomVideoTime(seconds: number): string {
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainingSeconds = safeSeconds % 60;
  const secondLabel = String(remainingSeconds).padStart(2, '0');
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${secondLabel}`;
  return `${minutes}:${secondLabel}`;
}

export function roomVideoSeekTime(fraction: number, durationSeconds: number): number {
  const safeFraction = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  const safeDuration = Number.isFinite(durationSeconds) ? Math.max(0, durationSeconds) : 0;
  return safeFraction * safeDuration;
}
