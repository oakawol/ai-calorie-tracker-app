const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    out += BASE64[a >> 2];
    out += BASE64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? BASE64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? BASE64[c & 63] : '=';
  }
  return out;
}

export function base64ToBytes(value: string): Uint8Array {
  const clean = value.replace(/[^A-Za-z0-9+/=]/g, '');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const a = BASE64.indexOf(clean[i] ?? 'A');
    const b = BASE64.indexOf(clean[i + 1] ?? 'A');
    const cRaw = clean[i + 2] ?? '=';
    const dRaw = clean[i + 3] ?? '=';
    const c = cRaw === '=' ? 0 : BASE64.indexOf(cRaw);
    const d = dRaw === '=' ? 0 : BASE64.indexOf(dRaw);
    out.push(((a << 2) | (b >> 4)) & 255);
    if (cRaw !== '=') out.push((((b & 15) << 4) | (c >> 2)) & 255);
    if (dRaw !== '=') out.push((((c & 3) << 6) | d) & 255);
  }
  return new Uint8Array(out);
}

export type CoachVoiceState = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'reconnecting' | 'error' | 'permission';

export function coachVoiceStatus(state: CoachVoiceState, muted: boolean): string {
  if (muted && state === 'listening') return 'Muted';
  switch (state) {
    case 'connecting': return 'Connecting';
    case 'listening': return 'Listening';
    case 'thinking': return 'Thinking';
    case 'speaking': return 'Speaking · Talk anytime to interrupt';
    case 'reconnecting': return 'Reconnecting';
    case 'permission': return 'Microphone permission needed';
    default: return 'Voice chat paused';
  }
}

export function appendCaption(current: string, fragment: string, typed = false): string {
  const next = typed ? fragment.trim() : `${current}${fragment}`;
  return next.replace(/\s+/g, ' ').trim().slice(-500);
}

export const COACH_VOICE_FRESH_BUILD_MESSAGE =
  'Voice chat needs the fresh app build. Install the new IPA or APK over this app, then tap Voice again.';
export const COACH_VOICE_START_FAILED_MESSAGE =
  'Voice chat could not start on this phone. Tap Retry. If it keeps closing, install the fresh IPA or APK over this app.';

/**
 * The two way audio package calls requireNativeModule at import time. That
 * throws inside the package on a native build that predates the module, so
 * the optional check must run before the package is ever loaded. A missing
 * module is a normal old build state, not a crash.
 */
export function loadCoachVoiceNativeAudio<T>(
  requireOptionalNativeModule: (moduleName: string) => unknown,
  loadPackage: () => T,
): T | null {
  try {
    if (!requireOptionalNativeModule('ExpoTwoWayAudio')) return null;
    return loadPackage();
  } catch {
    return null;
  }
}

export interface CoachVoiceAudioMode {
  allowsRecording: boolean;
  playsInSilentMode: boolean;
  interruptionMode: 'doNotMix';
  shouldRouteThroughEarpiece: boolean;
}

export type CoachVoiceInitializeResult = 'ready' | 'permission-denied' | 'initialize-failed';

/**
 * Permission first, then the expo audio session mode, then native
 * initialize. The native engine sets its voice chat session last, so no
 * later step can reset the category under a running engine. A false
 * initialize result is a hard failure: the caller must not start recording
 * or open the socket.
 */
export async function initializeCoachVoiceAudio(deps: {
  requestPermission: () => Promise<{ granted: boolean }>;
  setAudioMode: (mode: CoachVoiceAudioMode) => Promise<void>;
  initialize: () => Promise<unknown>;
}): Promise<CoachVoiceInitializeResult> {
  const permission = await deps.requestPermission();
  if (!permission.granted) return 'permission-denied';
  await deps.setAudioMode({
    allowsRecording: true,
    playsInSilentMode: true,
    interruptionMode: 'doNotMix',
    shouldRouteThroughEarpiece: false,
  });
  const initialized = await deps.initialize();
  return initialized === true ? 'ready' : 'initialize-failed';
}
