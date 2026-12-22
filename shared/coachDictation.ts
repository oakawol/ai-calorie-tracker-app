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
): Promise<boolean> {
  let started = false;
  try {
    await enableRecording();
    if (!stillCurrent()) return false;
    await recorder.prepareToRecordAsync();
    if (!stillCurrent()) return false;
    recorder.recordForDuration(180);
    started = true;
    return true;
  } finally {
    if (!started) await stopCoachDictation(recorder, restorePlayback).catch(() => undefined);
  }
}
