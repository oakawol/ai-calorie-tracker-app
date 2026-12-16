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

export function coachVoiceHeading(state: CoachVoiceState, muted: boolean): string {
  if (muted && state === 'listening') return 'Muted';
  switch (state) {
    case 'connecting': return 'Connecting';
    case 'listening': return 'Listening';
    case 'thinking': return 'Thinking';
    case 'speaking': return 'Speaking';
    case 'reconnecting': return 'Reconnecting';
    case 'permission': return 'Microphone permission needed';
    default: return 'Voice chat paused';
  }
}

export function coachVoiceSubtitle(state: CoachVoiceState, muted: boolean): string {
  if (muted && state === 'listening') return 'Tap the microphone to talk again';
  switch (state) {
    case 'connecting': return 'Starting your voice coach';
    case 'listening': return 'Speak naturally';
    case 'thinking': return 'Understanding you';
    case 'speaking': return 'Talk anytime to interrupt';
    case 'reconnecting': return 'Keeping your conversation safe';
    case 'permission': return 'Allow microphone access to continue';
    default: return 'Tap Retry to talk again';
  }
}

const JOINED_CAPTION_WORDS: Record<string, string> = {
  greatto: 'great to',
  thankyou: 'thank you',
  howcan: 'how can',
  youcan: 'you can',
  wecan: 'we can',
  letus: 'let us',
  yourremaining: 'your remaining',
  remainingprotein: 'remaining protein',
  toreach: 'to reach',
  reachyour: 'reach your',
  youcould: 'you could',
  couldadd: 'could add',
  additems: 'add items',
  itemslike: 'items like',
  proteintoday: 'protein today',
  todaytowards: 'today towards',
  towardyour: 'toward your',
  towardsyour: 'towards your',
  gramgoal: 'gram goal',
  gramstoday: 'grams today',
  readyto: 'ready to',
  chatabout: 'chat about',
  stepsfor: 'steps for',
  hellobrother: 'hello brother',
};

const CAPTION_COMMON_WORDS = new Set([
  'a', 'add', 'already', 'am', 'and', 'are', 'at', 'banana', 'breakfast', 'can', 'could',
  'dal', 'dinner', 'eat', 'fiber', 'for', 'goal', 'gram', 'grams', 'greek', 'had', 'have',
  'i', 'in', 'is', 'item', 'items', 'like', 'lunch', 'meal', 'meals', 'moong', 'of', 'or',
  'paneer', 'protein', 'reach', 'ready', 'remaining', 'snack', 'snacks', 'sugar', 'target', 'the',
  'to', 'today', 'toward', 'towards', 'want', 'water', 'with', 'yogurt', 'you', 'your',
]);

function splitJoinedCaptionWord(word: string): string {
  const lower = word.toLowerCase();
  const known = JOINED_CAPTION_WORDS[lower];
  if (known) return /^[A-Z]/.test(word) ? `${known.charAt(0).toUpperCase()}${known.slice(1)}` : known;
  if (!/^[a-z]{7,}$/.test(lower) || CAPTION_COMMON_WORDS.has(lower)) return word;
  for (let index = 2; index <= lower.length - 2; index += 1) {
    const left = lower.slice(0, index);
    const right = lower.slice(index);
    if (CAPTION_COMMON_WORDS.has(left) && CAPTION_COMMON_WORDS.has(right)) return `${left} ${right}`;
  }
  return word;
}

export function normalizeCaptionSpacing(value: string): string {
  return String(value || '')
    .replace(/\u0000/g, '')
    .replace(/([.!?])(?=[\p{L}\p{N}])/gu, '$1 ')
    .replace(/([,;:])(?=[\p{L}\p{N}])/gu, '$1 ')
    .replace(/(\d)(?=(?:grams?|kgs?|mg|ml|litres?|liters?|kcal|calories|protein|fiber|sugar)\b)/gi, '$1 ')
    .replace(/\b[\p{L}]{7,}\b/gu, word => splitJoinedCaptionWord(word))
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function appendCaption(current: string, fragment: string, typed = false): string {
  if (typed) return normalizeCaptionSpacing(fragment).slice(-500);
  const left = String(current || '');
  const right = String(fragment || '');
  const needsSpace = Boolean(
    left
    && right
    && !/\s$/.test(left)
    && !/^\s/.test(right)
    && (
      /[.!?,:;]$/.test(left)
      || (/[\p{L}\p{N}]$/u.test(left) && /^[A-Z0-9]/u.test(right))
      || (/\d$/.test(left) && /^[\p{L}]/u.test(right))
      || (/[\p{L}]$/u.test(left) && /^\d/u.test(right))
    ),
  );
  return normalizeCaptionSpacing(`${left}${needsSpace ? ' ' : ''}${right}`).slice(-500);
}

export function splitCaptionWords(caption: string): string[] {
  return normalizeCaptionSpacing(caption).split(/\s+/).filter(Boolean);
}

export function nextCaptionWordIndex(
  current: number,
  total: number,
  state: CoachVoiceState,
  complete: boolean,
): number {
  if (total <= 0) return 0;
  if (complete || state === 'listening' || state === 'thinking') {
    return Math.min(current + 1, total + 2);
  }
  if (state === 'speaking') return Math.min(current + 1, total - 1);
  return current;
}

export interface Pcm16Level {
  rms: number;
  peak: number;
}

export function pcm16Level(bytes: Uint8Array): Pcm16Level {
  const samples = Math.floor(bytes.length / 2);
  if (!samples) return { rms: 0, peak: 0 };
  let sum = 0;
  let peak = 0;
  for (let index = 0; index < samples; index += 1) {
    const raw = (bytes[index * 2] ?? 0) | ((bytes[index * 2 + 1] ?? 0) << 8);
    const signed = raw >= 32768 ? raw - 65536 : raw;
    const value = signed / 32768;
    sum += value * value;
    peak = Math.max(peak, Math.abs(value));
  }
  return { rms: Math.sqrt(sum / samples), peak };
}

export function isStrongInterruptLevel(level: Pcm16Level): boolean {
  return level.rms >= 0.16 && level.peak >= 0.42;
}

export function isNormalVoiceLevel(level: Pcm16Level): boolean {
  return level.rms >= 0.025 && level.peak >= 0.09;
}

function pcm16Samples(bytes: Uint8Array): Float32Array {
  const samples = Math.floor(bytes.length / 2);
  const out = new Float32Array(samples);
  for (let index = 0; index < samples; index += 1) {
    const raw = (bytes[index * 2] ?? 0) | ((bytes[index * 2 + 1] ?? 0) << 8);
    out[index] = (raw >= 32768 ? raw - 65536 : raw) / 32768;
  }
  return out;
}

export interface EchoSubtractionResult {
  bytes: Uint8Array;
  echoRemoved: boolean;
  correlation: number;
  residualLevel: Pcm16Level;
}

/**
 * Remove only microphone audio explained by the known AI speaker audio.
 * The best delayed and scaled reference is subtracted. Any normal user
 * sentence remains in the residual and can interrupt at once. No wake
 * word or fixed phrase is involved.
 */
export function subtractEchoReference(mic: Uint8Array, reference: Uint8Array): EchoSubtractionResult {
  const micSamples = pcm16Samples(mic);
  const referenceSamples = pcm16Samples(reference);
  const originalLevel = pcm16Level(mic);
  if (micSamples.length < 160 || referenceSamples.length < micSamples.length || originalLevel.rms < 0.004) {
    return { bytes: mic, echoRemoved: false, correlation: 0, residualLevel: originalLevel };
  }
  let bestOffset = 0;
  let bestGain = 0;
  let bestExplained = 0;
  const maxOffset = referenceSamples.length - micSamples.length;
  for (let offset = 0; offset <= maxOffset; offset += 40) {
    let dot = 0;
    let referenceEnergy = 0;
    let micEnergy = 0;
    for (let index = 0; index < micSamples.length; index += 4) {
      const micValue = micSamples[index] ?? 0;
      const referenceValue = referenceSamples[offset + index] ?? 0;
      dot += micValue * referenceValue;
      referenceEnergy += referenceValue * referenceValue;
      micEnergy += micValue * micValue;
    }
    if (!referenceEnergy || !micEnergy) continue;
    const gain = Math.max(0, Math.min(1.5, dot / referenceEnergy));
    const explained = gain * gain * referenceEnergy / micEnergy;
    if (explained > bestExplained) {
      bestExplained = explained;
      bestOffset = offset;
      bestGain = gain;
    }
  }
  const correlation = Math.sqrt(Math.max(0, Math.min(1, bestExplained)));
  if (correlation < 0.35 || bestGain <= 0) {
    return { bytes: mic, echoRemoved: false, correlation, residualLevel: originalLevel };
  }
  const out = new Uint8Array(micSamples.length * 2);
  let residualEnergy = 0;
  let residualPeak = 0;
  for (let index = 0; index < micSamples.length; index += 1) {
    const residual = Math.max(-1, Math.min(1,
      (micSamples[index] ?? 0) - bestGain * (referenceSamples[bestOffset + index] ?? 0)));
    residualEnergy += residual * residual;
    residualPeak = Math.max(residualPeak, Math.abs(residual));
    const value = Math.round(residual * 32767);
    const raw = value < 0 ? value + 65536 : value;
    out[index * 2] = raw & 255;
    out[index * 2 + 1] = (raw >> 8) & 255;
  }
  return {
    bytes: out,
    echoRemoved: true,
    correlation,
    residualLevel: { rms: Math.sqrt(residualEnergy / micSamples.length), peak: residualPeak },
  };
}

function captionTokens(value: string): string[] {
  return normalizeCaptionSpacing(value).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
}

export function isEchoCaption(userText: string, assistantText: string): boolean {
  const user = captionTokens(userText);
  const assistant = captionTokens(assistantText);
  if (user.length < 2 || assistant.length < 2) return false;
  const userJoined = user.join(' ');
  const assistantJoined = assistant.join(' ');
  if (assistantJoined.includes(userJoined)) return true;
  const assistantSet = new Set(assistant);
  const overlap = user.filter(word => assistantSet.has(word)).length;
  return overlap >= 2 && overlap / user.length >= 0.66;
}

export function mergeTranscriptText(existing: string, next: string): string {
  const left = normalizeCaptionSpacing(existing);
  const right = normalizeCaptionSpacing(next);
  if (!left) return right;
  if (!right || left === right || left.toLowerCase().includes(right.toLowerCase())) return left;
  if (right.toLowerCase().includes(left.toLowerCase())) return right;
  return appendCaption(left, right);
}

export interface CaptionWordVisual {
  opacity: number;
  translateY: number;
  scale: number;
  highlighted: boolean;
}

export function captionWordVisual(age: number): CaptionWordVisual {
  if (age === 0) return { opacity: 1, translateY: 0, scale: 1, highlighted: true };
  if (age < 0) return { opacity: 0.22, translateY: 0, scale: 0.985, highlighted: false };
  const steps = Math.min(age, 5);
  return {
    opacity: Math.max(0, 0.78 - steps * 0.16),
    translateY: -steps * 4,
    scale: 1 - steps * 0.014,
    highlighted: false,
  };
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
