import { androidRecordingStopFailed } from './roomRecording';

// The Expo audio session is global on iOS: restoring playback mode
// from an old recorder stops *all* native recorders. Coach and meal
// dictation must own the same capture lease as Social chat.
import { chatVoiceMode } from './voicePlaybackRate';

type CoachRecorder = {
  readonly isRecording: boolean;
  getStatus(): { canRecord: boolean };
  stop(): Promise<unknown>;
};
type DictationLease = {
  token: symbol;
  cancelled: boolean;
  settled: Promise<void>;
  settle: () => void;
  stopJob?: Promise<void>;
};
const dictationLeases = new WeakMap<CoachRecorder, DictationLease>();

/** A paused Android recorder is still prepared; Expo requires stop() to release it. */
export async function stopCoachDictation(
  recorder: CoachRecorder,
  restorePlayback: () => Promise<void>,
): Promise<void> {
  const owned = dictationLeases.get(recorder);
  if (owned?.stopJob) return owned.stopJob;
  if (owned) owned.cancelled = true;
  const epoch = chatVoiceMode.epoch();
  const job = (async () => {
    // A reset may arrive while prepare/enable is still pending.
    // Never release a capture lease until that native work settles.
    if (owned) await owned.settled;
    try {
      if (recorder.isRecording || recorder.getStatus().canRecord) {
        const result = await recorder.stop();
        if (androidRecordingStopFailed(result)) throw new Error('Native recording stop failed');
      }
    } finally {
      if (owned && dictationLeases.get(recorder) === owned) {
        try { await restorePlayback(); } catch { /* release ownership even if native restore fails */ }
        finally {
          dictationLeases.delete(recorder);
          chatVoiceMode.endCapture(owned.token);
        }
      } else if (!owned) {
        // An already-cleaned/stale recorder can finish after another
        // screen has started recording. A playback transition is
        // allowed only if the original epoch is still free.
        await chatVoiceMode.configurePlayback(epoch, restorePlayback).catch(() => undefined);
      }
    }
  })();
  if (owned) owned.stopJob = job;
  return job;
}

/** Stop a prepared recorder even if cancellation occurred before record(). */
export async function startCoachDictation(
  recorder: CoachRecorder & { prepareToRecordAsync(): Promise<void>; recordForDuration(seconds: number): void },
  enableRecording: () => Promise<void>,
  restorePlayback: () => Promise<void>,
  stillCurrent: () => boolean,
  recording?: { prepare: () => Promise<void>; discardPrepared: () => Promise<void> },
): Promise<boolean> {
  if (!stillCurrent()) return false;
  if (dictationLeases.has(recorder)) throw new Error('Another recording is active. Please try again.');
  const capture = chatVoiceMode.beginCapture();
  if (!capture) throw new Error('Another recording is active. Please try again.');
  let settle!: () => void;
  const settled = new Promise<void>(resolve => { settle = resolve; });
  const owned: DictationLease = { token: capture.token, cancelled: false, settled, settle };
  dictationLeases.set(recorder, owned);
  const current = () => !owned.cancelled && stillCurrent();
  let started = false;
  let preparing = false;
  try {
    await capture.ready;
    if (!current()) return false;
    await enableRecording();
    if (!current()) return false;
    preparing = true;
    await (recording ? recording.prepare() : recorder.prepareToRecordAsync());
    if (!current()) return false;
    recorder.recordForDuration(180);
    started = true;
    return true;
  } finally {
    owned.settle();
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
