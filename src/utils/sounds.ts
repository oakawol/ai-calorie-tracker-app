import { Platform } from 'react-native';
import { soundGain } from '../../shared/appSettingsLogic';

let soundEnabled = true;
let soundVolume = 0.7;
let webAudioContext: AudioContext | null = null;
let webAudioCloseArmed = false;

export function setSoundEnabled(enabled: boolean): void {
  soundEnabled = enabled;
}
export function setSoundSettings(enabled: boolean, volume: number): void {
  soundEnabled = enabled;
  soundVolume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.7;
}
export function isSoundEnabled(): boolean {
  return soundEnabled && soundVolume > 0;
}

async function playNative(kind: 'pop' | 'chime', gain: number): Promise<void> {
  const audio = await import('expo-audio').catch(() => null);
  if (!audio || typeof audio.createAudioPlayer !== 'function') return;
  const source = kind === 'pop'
    ? require('../../assets/sounds/pop.wav')
    : require('../../assets/sounds/chime.wav');
  const player = audio.createAudioPlayer(source);
  let released = false;
  let subscription: { remove: () => void } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cleanup = () => {
    if (released) return;
    released = true;
    if (timer !== undefined) clearTimeout(timer);
    try { subscription?.remove(); } catch { /* Listener already released. */ }
    try { player.remove(); } catch { /* Player already released. */ }
  };
  try {
    if (typeof player.addListener === 'function') {
      subscription = player.addListener('playbackStatusUpdate', status => {
        if (status?.didJustFinish) cleanup();
      });
    }
    timer = setTimeout(cleanup, 3000);
    player.volume = gain;
    player.play();
  } catch {
    cleanup();
  }
}

function playWeb(kind: 'pop' | 'chime', gain: number): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!webAudioContext || webAudioContext.state === 'closed') {
      webAudioContext = new AudioCtx();
    }
    const ctx = webAudioContext;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    if (!webAudioCloseArmed) {
      webAudioCloseArmed = true;
      window.addEventListener('pagehide', () => {
        const closing = webAudioContext;
        webAudioContext = null;
        webAudioCloseArmed = false;
        if (closing && closing.state !== 'closed') void closing.close().catch(() => undefined);
      }, { once: true });
    }
    const notes = kind === 'pop' ? [660] : [523.25, 659.25, 783.99];
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const node = ctx.createGain();
      const start = ctx.currentTime + index * 0.09;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      node.gain.setValueAtTime(Math.max(0.0001, gain * 0.18), start);
      node.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      osc.connect(node);
      node.connect(ctx.destination);
      osc.onended = () => { osc.disconnect(); node.disconnect(); };
      osc.start(start);
      osc.stop(start + 0.17);
    });
  } catch {
    // Ignore audio context restrictions.
  }
}

async function play(kind: 'pop' | 'chime'): Promise<void> {
  const gain = soundGain(soundEnabled, soundVolume);
  if (gain <= 0) return;
  if (Platform.OS === 'web') playWeb(kind, gain);
  else await playNative(kind, gain).catch(() => undefined);
}

/** Gentle pop after a meal is saved. Volume follows App Settings. */
export async function playPopSound(): Promise<void> {
  await play('pop');
}

/** Gentle chime after a real goal or streak win. Volume follows App Settings. */
export async function playCelebrationChime(): Promise<void> {
  await play('chime');
}
