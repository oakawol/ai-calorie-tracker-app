import { androidRecordingStopFailed } from './roomRecording';

/** A paused Android recorder is still prepared; Expo requires stop() to release it. */
export async function stopCoachDictation(
  recorder: { readonly isRecording: boolean; getStatus(): { canRecord: boolean }; stop(): Promise<unknown> },
  restorePlayback: () => Promise<void>,
): Promise<void> {
  try {
    if (recorder.isRecording || recorder.getStatus().canRecord) {
      const result = await recorder.stop();
      if (androidRecordingStopFailed(result)) throw new Error('Native recording stop failed');
    }
  } finally {
    await restorePlayback().catch(() => undefined);
  }
}

/** Stop a prepared recorder even if cancellation occurred before record(). */
export async function startCoachDictation(
  recorder: { prepareToRecordAsync(): Promise<void>; recordForDuration(seconds: number): void; stop(): Promise<unknown>; readonly isRecording: boolean; getStatus(): { canRecord: boolean } },
  enableRecording: () => Promise<void>,
  restorePlayback: () => Promise<void>,
  stillCurrent: () => boolean,
  recording?: { prepare: () => Promise<void>; discardPrepared: () => Promise<void> },
): Promise<boolean> {
  let started = false;
  let preparing = false;
  try {
    await enableRecording();
    if (!stillCurrent()) return false;
    preparing = true;
    await (recording ? recording.prepare() : recorder.prepareToRecordAsync());
    if (!stillCurrent()) return false;
    recorder.recordForDuration(180);
    started = true;
    return true;
  } finally {
    if (!started) {
      await stopCoachDictation(recorder, restorePlayback).catch(() => undefined);
      if (preparing && recording) await recording.discardPrepared().catch(() => undefined);
    }
  }
}

/** A take is private and disposable once its bytes have been read.
 * Cleanup after the read also handles conversion/read failures. */
export async function consumeCoachDictationAudio<T>(
  uri: string, read: (uri: string) => Promise<T>, discard: (uri: string) => Promise<void>,
): Promise<T> {
  try { return await read(uri); }
  finally { await discard(uri).catch(() => undefined); }
}

/** A released Expo shared native object can throw from any getter. The
 * caller still owns its last captured URI and can clean it safely. */
export function readCoachDictationUri(recorder: { readonly uri?: string | null }, fallback: string | null = null): string | null {
  try { return recorder.uri ?? fallback; } catch { return fallback; }
}
