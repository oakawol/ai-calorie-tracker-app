import { initializeCoachVoiceAudio, type CoachVoiceAudioMode, type CoachVoiceInitializeResult } from './coachVoice';
import { chatVoiceMode } from './voicePlaybackRate';

type LiveCaptureDeps = {
  requestPermission: () => Promise<{ granted: boolean }>;
  setAudioMode: (mode: CoachVoiceAudioMode) => Promise<void>;
  initialize: () => Promise<unknown>;
  interrupt: () => void;
  tearDown: () => unknown;
  restorePlayback: () => Promise<void>;
  stillCurrent: () => boolean;
};

export type LiveVoiceCapture = {
  ready: Promise<CoachVoiceInitializeResult | 'cancelled'>;
  isCurrent: () => boolean;
  close: () => Promise<void>;
};

/** A native streaming voice generation uses the same global Expo capture
 * lease as recorded dictation and Social. Close interrupts immediately,
 * then waits for any issued native initialization/AudioMode work before
 * tearing down the captured engine, restoring playback, and releasing.
 * Late permission results never initialize a cancelled generation. */
export function beginLiveVoiceCapture(deps: LiveCaptureDeps): LiveVoiceCapture | null {
  if (!deps.stillCurrent()) return null;
  const lease = chatVoiceMode.beginCapture();
  if (!lease) return null;
  let closed = false;
  let modeIssued = false;
  let initializeIssued = false;
  let closeJob: Promise<void> | null = null;
  const isCurrent = () => !closed && deps.stillCurrent();
  // Permission and old-playback waits do not configure this capture's engine.
  // Abandon those waits on close, but never release an issued native transition early.
  let abandonPreflight!: (result: 'cancelled') => void;
  const preflightClosed = new Promise<'cancelled'>(resolve => { abandonPreflight = resolve; });
  const initializing = (async (): Promise<CoachVoiceInitializeResult | 'cancelled'> => {
    await lease.ready;
    if (!isCurrent()) return 'cancelled';
    const result = await initializeCoachVoiceAudio({
      requestPermission: async () => {
        if (!isCurrent()) return { granted: false };
        const permission = await deps.requestPermission();
        return isCurrent() ? permission : { granted: false };
      },
      setAudioMode: async mode => {
        if (!isCurrent()) throw new Error('Voice capture cancelled.');
        modeIssued = true;
        await deps.setAudioMode(mode);
      },
      initialize: async () => {
        if (!isCurrent()) return false;
        initializeIssued = true;
        return deps.initialize();
      },
    });
    return isCurrent() ? result : 'cancelled';
  })();
  const setup = Promise.race([initializing, preflightClosed]);
  const close = () => {
    if (closeJob) return closeJob;
    closed = true;
    if (!modeIssued) abandonPreflight('cancelled');
    if (initializeIssued) {
      try { deps.interrupt(); } catch { /* engine may not be ready */ }
    }
    closeJob = (async () => {
      try {
        await setup.catch(() => undefined);
        if (initializeIssued) {
          try { await deps.tearDown(); } catch { /* attempted engine release */ }
        }
        if (modeIssued) {
          try { await deps.restorePlayback(); } catch { /* release even if restore failed */ }
        }
      } finally {
        chatVoiceMode.endCapture(lease.token);
      }
    })();
    return closeJob;
  };
  const ready = setup.then(async result => {
    if (result !== 'ready' || !isCurrent()) {
      const outcome = isCurrent() ? result : 'cancelled';
      await close();
      return outcome;
    }
    return result;
  }, async error => {
    const cancelled = !isCurrent();
    await close();
    if (cancelled) return 'cancelled' as const;
    throw error;
  });
  return { ready, isCurrent, close };
}
