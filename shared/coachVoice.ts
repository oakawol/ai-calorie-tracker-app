export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const clean = value.replace(/[^A-Za-z0-9+/=]/g, '');
  if (!clean) return new Uint8Array();
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    out[index] = binary.charCodeAt(index);
  }
  return out;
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
export const COACH_VOICE_TWO_WAY_AUDIO_MISSING_MESSAGE =
  'Voice audio is missing from this app build. Install the fresh IPA or APK over this app, then tap Voice again.';
export const COACH_VOICE_EXPO_AUDIO_MISSING_MESSAGE =
  'Phone audio is missing from this app build. Install the fresh IPA or APK over this app, then tap Voice again.';
export const COACH_VOICE_PACKAGE_IMPORT_FAILED_MESSAGE =
  'Voice audio could not load on this phone. Tap Retry. If it stays paused, install the fresh IPA or APK over this app.';
export const COACH_VOICE_PACKAGE_SHAPE_INVALID_MESSAGE =
  'Voice audio loaded with missing controls on this phone. Tap Retry. If it stays paused, install the fresh IPA or APK over this app.';
export const COACH_VOICE_START_FAILED_MESSAGE =
  'Voice chat could not start on this phone. Tap Retry. If it keeps closing, install the fresh IPA or APK over this app.';

export type CoachVoiceNativeLoadResult<T> =
  | { status: 'ready'; audio: T }
  | { status: 'two-way-audio-missing' }
  | { status: 'expo-audio-missing' }
  | { status: 'package-import-failed' }
  | { status: 'package-shape-invalid' };

export function coachVoiceNativeLoadMessage<T>(result: CoachVoiceNativeLoadResult<T>): string {
  switch (result.status) {
    case 'two-way-audio-missing': return COACH_VOICE_TWO_WAY_AUDIO_MISSING_MESSAGE;
    case 'expo-audio-missing': return COACH_VOICE_EXPO_AUDIO_MISSING_MESSAGE;
    case 'package-import-failed': return COACH_VOICE_PACKAGE_IMPORT_FAILED_MESSAGE;
    case 'package-shape-invalid': return COACH_VOICE_PACKAGE_SHAPE_INVALID_MESSAGE;
    default: return '';
  }
}

function loadCoachVoicePackage<T>(
  requireOptionalNativeModule: (moduleName: string) => unknown,
  moduleName: string,
  missingStatus: 'two-way-audio-missing' | 'expo-audio-missing',
  loadPackage: () => T,
  validatePackage: (audio: T) => boolean,
): CoachVoiceNativeLoadResult<T> {
  let nativeModule: unknown;
  try {
    nativeModule = requireOptionalNativeModule(moduleName);
  } catch {
    return { status: missingStatus };
  }
  if (!nativeModule) return { status: missingStatus };
  let audio: T;
  try {
    audio = loadPackage();
  } catch {
    return { status: 'package-import-failed' };
  }
  try {
    if (!validatePackage(audio)) return { status: 'package-shape-invalid' };
  } catch {
    return { status: 'package-shape-invalid' };
  }
  return { status: 'ready', audio };
}

export function loadCoachVoiceNativeAudio<T>(
  requireOptionalNativeModule: (moduleName: string) => unknown,
  loadPackage: () => T,
  validatePackage: (audio: T) => boolean = () => true,
): CoachVoiceNativeLoadResult<T> {
  return loadCoachVoicePackage(
    requireOptionalNativeModule,
    'ExpoTwoWayAudio',
    'two-way-audio-missing',
    loadPackage,
    validatePackage,
  );
}

export function loadCoachVoiceExpoAudio<T>(
  requireOptionalNativeModule: (moduleName: string) => unknown,
  loadPackage: () => T,
  validatePackage: (audio: T) => boolean = () => true,
): CoachVoiceNativeLoadResult<T> {
  return loadCoachVoicePackage(
    requireOptionalNativeModule,
    'ExpoAudio',
    'expo-audio-missing',
    loadPackage,
    validatePackage,
  );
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
