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

/** A permission sheet can resolve during iOS's transient inactive state.
 * Never start a microphone while backgrounded or after the room was left. */
export async function waitForRoomRecordingForeground(
  isActive: () => boolean,
  stillCurrent: () => boolean,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
): Promise<boolean> {
  for (let attempt = 0; attempt < 11; attempt++) {
    if (!stillCurrent()) return false;
    if (isActive()) return true;
    if (attempt < 10) await wait(50);
  }
  return false;
}

/** Expo SDK55 Android may resolve stop() with a status Bundle even on
 * MediaRecorder.stop() failure; no URL is present on that terminal status. */
export function androidRecordingStopFailed(status: unknown): boolean {
  return Boolean(status && typeof status === 'object'
    && 'canRecord' in status && status.canRecord === false
    && 'isRecording' in status && status.isRecording === false
    && 'durationMillis' in status && typeof status.durationMillis === 'number'
    && (!('url' in status) || typeof status.url !== 'string' || !status.url));
}

type RoomRecorderForStop = { stop(): Promise<unknown>; readonly uri: string | null };

export async function stopRoomRecording(
  recorder: RoomRecorderForStop,
  restorePlayback: () => Promise<void>,
): Promise<{ uri: string | null; failed: boolean }> {
  // Expo can release the native object between stop and the final URI read.
  // Keep a usable pre-stop URL for cleanup without trusting it as a success.
  let uri: string | null = null;
  let failed = false;
  try { uri = recorder.uri; } catch { /* URL may only exist after stopping */ }
  try {
    const status = await recorder.stop();
    // SDK55 Android returns a status Bundle from stop(), even though the
    // Expo TS declaration says Promise<void>. On a native stop error the
    // Bundle omits its URL and the error event is queued asynchronously.
    // The recorder property's old URI alone cannot establish success.
    if (androidRecordingStopFailed(status)) failed = true;
  } catch { failed = true; }
  try { uri = recorder.uri ?? uri; } catch { failed = true; }
  try { await restorePlayback(); } catch { /* native audio interrupted */ }
  return { uri, failed };
}

/** iOS's getStatus() reflects Expo's wrapper state, whereas the recorder
 * property reads AVAudioRecorder.isRecording. Require both to confirm start. */
export function readRoomRecordingStartStatus(
  recorder: { readonly isRecording: boolean; getStatus(): { isRecording: boolean; canRecord: boolean; mediaServicesDidReset?: boolean } },
): { isRecording: boolean; canRecord: boolean } {
  const status = recorder.getStatus();
  return { isRecording: status.isRecording && recorder.isRecording, canRecord: status.canRecord && !status.mediaServicesDidReset };
}
