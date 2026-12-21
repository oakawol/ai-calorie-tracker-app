/** Native recorder status can briefly throw during an audio session
 * interruption. Never call it in React render or an unguarded interval.
 */
export const ROOM_RECORDING_LIMIT_MS = 300000;
export const ROOM_RECORDING_INTERVAL_MS = 80;
export interface RoomRecordingSample {
  durationMillis: number;
  metering?: number;
  available: boolean;
}
export function sampleRoomRecording(
  getStatus: () => { durationMillis?: number; metering?: number } | null | undefined,
  previousDuration: number,
  deltaMs: number,
  paused: boolean,
): RoomRecordingSample {
  const previous = Number.isFinite(previousDuration) ? Math.max(0, previousDuration) : 0;
  const fallback = Math.min(ROOM_RECORDING_LIMIT_MS, previous + (!paused && Number.isFinite(deltaMs) ? Math.max(0, deltaMs) : 0));
  try {
    const status = getStatus();
    if (!status || typeof status.durationMillis !== 'number' || !Number.isFinite(status.durationMillis) || status.durationMillis < 0) {
      return { durationMillis: fallback, available: false };
    }
    return {
      durationMillis: Math.min(ROOM_RECORDING_LIMIT_MS, Math.max(previous, status.durationMillis)),
      metering: typeof status.metering === 'number' && Number.isFinite(status.metering) ? status.metering : undefined,
      available: true,
    };
  } catch {
    return { durationMillis: fallback, available: false };
  }
}

/** Recording/preview is not a keyboard composer. An old iOS keyboard event
 * must not leave the larger recording dock consuming the entire chat.
 */
export function roomComposerBottomInset(
  platform: string, keyboardOpen: boolean, keyboardHeight: number,
  safeAreaBottom: number, voiceControls: boolean,
): number {
  const safeBottom = Math.max(14, (Number.isFinite(safeAreaBottom) ? safeAreaBottom : 0) + 8);
  if (voiceControls || !keyboardOpen) return safeBottom;
  const height = Number.isFinite(keyboardHeight) ? Math.max(0, keyboardHeight) : 0;
  return platform === 'android' ? 12 : height + 12;
}


// Expo start() is void. Give native status a short grace window to catch
// failed starts without treating a transient false/throw as terminal.
export async function confirmRoomRecordingStart(
  getStatus: () => { isRecording?: boolean; canRecord?: boolean; durationMillis?: number },
  stillCurrent: () => boolean,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
): Promise<boolean> {
  for (let attempt = 0; attempt < 6; attempt++) {
    if (!stillCurrent()) return false;
    try {
      const status = getStatus();
      if (status?.isRecording === true && status.canRecord !== false) return true;
    } catch { /* transient native status error; retry after grace */ }
    if (attempt < 5) await wait(100);
  }
  return false;
}
