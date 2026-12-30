export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  if (!value) return new Uint8Array();
  let binary: string;
  try {
    binary = atob(value);
  } catch {
    const clean = value.replace(/[^A-Za-z0-9+/=]/g, '');
    if (!clean) return new Uint8Array();
    binary = atob(clean);
  }
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    out[index] = binary.charCodeAt(index);
  }
  return out;
}

export type CoachVoiceState = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'reconnecting' | 'error' | 'permission';

function voiceRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isCoachVoiceState(value: unknown): value is CoachVoiceState {
  return typeof value === 'string' && ['connecting', 'listening', 'thinking', 'speaking', 'reconnecting', 'error', 'permission'].includes(value);
}

export function cleanCoachVoiceConversation(value: unknown, expectedId?: string | null) {
  if (!voiceRecord(value) || typeof value.id !== 'string' || !value.id
    || (expectedId && value.id !== expectedId)
    || typeof value.title !== 'string'
    || typeof value.createdAt !== 'number' || !Number.isFinite(value.createdAt)
    || typeof value.updatedAt !== 'number' || !Number.isFinite(value.updatedAt)
    || typeof value.messageCount !== 'number' || !Number.isInteger(value.messageCount) || value.messageCount < 0
    || (value.lastMessage !== null && typeof value.lastMessage !== 'string')) return null;
  return { id: value.id, title: value.title, createdAt: value.createdAt, updatedAt: value.updatedAt,
    messageCount: value.messageCount, lastMessage: value.lastMessage };
}

export function cleanCoachVoiceMessages(value: unknown, knownIds: readonly string[], expectedId?: string | null) {
  if (!Array.isArray(value)) return [];
  const seen = new Set(knownIds);
  return value.flatMap(message => {
    if (!voiceRecord(message) || typeof message.id !== 'string' || !message.id || seen.has(message.id)
      || (message.role !== 'user' && message.role !== 'assistant') || typeof message.content !== 'string'
      || typeof message.createdAt !== 'number' || !Number.isFinite(message.createdAt)
      || (message.conversationId !== undefined && (typeof message.conversationId !== 'string'
        || (expectedId && message.conversationId !== expectedId)))) return [];
    seen.add(message.id);
    return [{ id: message.id, role: message.role as 'user' | 'assistant', content: message.content,
      createdAt: message.createdAt,
      ...(typeof message.clientMessageId === 'string' ? { clientMessageId: message.clientMessageId } : {}),
      ...(typeof message.conversationId === 'string' ? { conversationId: message.conversationId } : {}) }];
  });
}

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
  const known = Object.prototype.hasOwnProperty.call(JOINED_CAPTION_WORDS, lower) ? JOINED_CAPTION_WORDS[lower] : undefined;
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
    // Periods, commas and colons inside numbers are not word breaks
    // (1.5 kg, 1,200 kcal, 7:30). Preserve the locale's separators.
    .replace(/(\p{Nd}?)([.,:])(?=([\p{L}\p{N}]))/gu,
      (match, digit: string, _mark: string, next: string) => digit && /\p{Nd}/u.test(next) ? match : match + ' ')
    .replace(/([!?;])(?=[\p{L}\p{N}])/gu, '$1 ')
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
    && !(/\p{Nd}[.,:]$/u.test(left) && /^\p{Nd}/u.test(right))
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
  delaySamples: number;
}

export interface AssistantPlaybackWindow {
  startMs: number;
  endMs: number;
  speakingUntilMs: number;
}

/** The caller exclusively owns its playback reference buffer. Collect the
 * identical speaker chunks for this microphone frame and discard expired
 * history in the same traversal, preserving order and byte identities. */
export function collectCoachEchoChunks<T extends { startMs: number; endMs: number }>(
  chunks: T[],
  nowMs: number,
  windowMs: number,
): T[] {
  const matching: T[] = [];
  let retained = 0;
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index]!;
    const end = chunk.endMs;
    if (chunk.startMs <= nowMs + 100 && end >= nowMs - windowMs) matching.push(chunk);
    if (end >= nowMs - 4000) {
      if (retained !== index) chunks[retained] = chunk;
      retained += 1;
    }
  }
  if (retained !== chunks.length) chunks.length = retained;
  return matching;
}

/**
 * Assistant chunks can arrive faster than realtime. Playback end must be
 * cumulative, otherwise echo cleaning stops while queued AI audio is still
 * coming out of the speaker.
 */
export function nextAssistantPlaybackWindow(
  nowMs: number,
  currentEndMs: number,
  durationMs: number,
  tailMs = 700,
): AssistantPlaybackWindow {
  const startMs = Math.max(nowMs, currentEndMs || 0);
  const endMs = startMs + Math.max(0, durationMs || 0);
  return { startMs, endMs, speakingUntilMs: endMs + Math.max(0, tailMs) };
}

const ECHO_TAP_OFFSETS = [-2, -1, 0, 1, 2, 12, 32, 80, 160, 320];

function solveEchoCoefficients(matrix: number[][], vector: number[]): number[] {
  const size = vector.length;
  const rows = matrix.map((row, index) => [...row, vector[index] ?? 0]);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs(rows[row]?.[column] ?? 0) > Math.abs(rows[pivot]?.[column] ?? 0)) pivot = row;
    }
    if (Math.abs(rows[pivot]?.[column] ?? 0) < 1e-12) continue;
    if (pivot !== column) [rows[column], rows[pivot]] = [rows[pivot]!, rows[column]!];
    const divisor = rows[column]![column]!;
    for (let row = 0; row < size; row += 1) {
      if (row === column) continue;
      const factor = (rows[row]?.[column] ?? 0) / divisor;
      if (!factor) continue;
      for (let item = column; item <= size; item += 1) {
        rows[row]![item] = (rows[row]?.[item] ?? 0) - factor * (rows[column]?.[item] ?? 0);
      }
    }
  }
  return rows.map((row, index) => {
    const diagonal = row[index] ?? 0;
    return Math.abs(diagonal) < 1e-12 ? 0 : (row[size] ?? 0) / diagonal;
  });
}

/**
 * Remove only microphone audio explained by known AI speaker audio.
 * Fine delay alignment plus sparse multi tap filtering handles speaker
 * colour, fractional delay and short room reflections. Normal user words
 * stay in the residual and interrupt at once. No wake word is involved.
 */
export function subtractEchoReference(
  mic: Uint8Array, reference: Uint8Array, fast = false,
): EchoSubtractionResult {
  const originalLevel = pcm16Level(mic);
  const sampleCount = Math.floor(mic.length / 2);
  if (sampleCount < 160 || Math.floor(reference.length / 2) < sampleCount || originalLevel.rms < 0.004) {
    return { bytes: mic, echoRemoved: false, correlation: 0, residualLevel: originalLevel, delaySamples: 0 };
  }
  const micSamples = pcm16Samples(mic);
  const referenceSamples = pcm16Samples(reference);
  const stride = fast ? 4 : 2;
  // Every delay candidate compares against exactly the same microphone frame.
  let micEnergy = 0;
  for (let index = 0; index < micSamples.length; index += stride) {
    const value = micSamples[index] ?? 0;
    micEnergy += value * value;
  }
  const maxOffset = referenceSamples.length - micSamples.length;
  const singleTapScore = (offset: number) => {
    let dot = 0;
    let referenceEnergy = 0;
    for (let index = 0; index < micSamples.length; index += stride) {
      const micValue = micSamples[index] ?? 0;
      const referenceValue = referenceSamples[offset + index] ?? 0;
      dot += micValue * referenceValue;
      referenceEnergy += referenceValue * referenceValue;
    }
    if (!referenceEnergy || !micEnergy) return 0;
    const gain = dot / referenceEnergy;
    return gain > 0 ? gain * gain * referenceEnergy / micEnergy : 0;
  };
  let bestOffset = 0;
  let bestScore = 0;
  const searchStep = fast ? 32 : 16;
  for (let offset = 0; offset <= maxOffset; offset += searchStep) {
    const score = singleTapScore(offset);
    if (score > bestScore) { bestScore = score; bestOffset = offset; }
  }
  if (maxOffset % searchStep !== 0) {
    const score = singleTapScore(maxOffset);
    if (score > bestScore) { bestScore = score; bestOffset = maxOffset; }
  }
  for (const step of [4, 1]) {
    const from = Math.max(0, bestOffset - step * 4);
    const to = Math.min(maxOffset, bestOffset + step * 4);
    for (let offset = from; offset <= to; offset += step) {
      const score = singleTapScore(offset);
      if (score > bestScore) { bestScore = score; bestOffset = offset; }
    }
  }
  const taps = ECHO_TAP_OFFSETS.filter(tap =>
    bestOffset + tap >= 0 && bestOffset + tap + micSamples.length <= referenceSamples.length);
  if (!taps.length || bestScore < 0.04) {
    return {
      bytes: mic, echoRemoved: false,
      correlation: Math.sqrt(Math.max(0, Math.min(1, bestScore))),
      residualLevel: originalLevel, delaySamples: bestOffset,
    };
  }
  const size = taps.length;
  const matrix = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const vector = new Array<number>(size).fill(0);
  const values = new Array<number>(size);
  for (let index = 0; index < micSamples.length; index += stride) {
    const micValue = micSamples[index] ?? 0;
    for (let row = 0; row < size; row += 1) {
      values[row] = referenceSamples[bestOffset + (taps[row] ?? 0) + index] ?? 0;
    }
    for (let row = 0; row < size; row += 1) {
      vector[row] = (vector[row] ?? 0) + micValue * (values[row] ?? 0);
      for (let column = row; column < size; column += 1) {
        matrix[row]![column] = (matrix[row]?.[column] ?? 0) + (values[row] ?? 0) * (values[column] ?? 0);
      }
    }
  }
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < row; column += 1) matrix[row]![column] = matrix[column]?.[row] ?? 0;
  }
  const trace = matrix.reduce((sum, row, index) => sum + (row[index] ?? 0), 0);
  const ridge = Math.max(1e-9, trace / Math.max(1, size) * 0.002);
  for (let index = 0; index < size; index += 1) matrix[index]![index] = (matrix[index]?.[index] ?? 0) + ridge;
  let coefficients = solveEchoCoefficients(matrix, vector);
  const coefficientMass = coefficients.reduce((sum, value) => sum + Math.abs(value), 0);
  if (coefficientMass > 2.5) coefficients = coefficients.map(value => value * 2.5 / coefficientMass);
  const residualSamples = new Float32Array(micSamples.length);
  let residualEnergy = 0;
  for (let index = 0; index < micSamples.length; index += 1) {
    let echo = 0;
    for (let tapIndex = 0; tapIndex < taps.length; tapIndex += 1) {
      echo += (coefficients[tapIndex] ?? 0)
        * (referenceSamples[bestOffset + (taps[tapIndex] ?? 0) + index] ?? 0);
    }
    const residual = Math.max(-1, Math.min(1, (micSamples[index] ?? 0) - echo));
    residualSamples[index] = residual;
    residualEnergy += residual * residual;
  }
  const fullMicEnergy = micEnergy * stride;
  const explained = fullMicEnergy > 0 ? 1 - residualEnergy / fullMicEnergy : 0;
  const correlation = Math.sqrt(Math.max(0, Math.min(1, explained)));
  if (correlation < 0.30) {
    return { bytes: mic, echoRemoved: false, correlation, residualLevel: originalLevel, delaySamples: bestOffset };
  }
  const rawResidualRms = Math.sqrt(residualEnergy / micSamples.length);
  const attenuation = correlation >= 0.86 && rawResidualRms <= originalLevel.rms * 0.30 ? 0.35 : 1;
  const out = new Uint8Array(micSamples.length * 2);
  let finalEnergy = 0;
  let residualPeak = 0;
  for (let index = 0; index < micSamples.length; index += 1) {
    const residual = (residualSamples[index] ?? 0) * attenuation;
    finalEnergy += residual * residual;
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
    residualLevel: { rms: Math.sqrt(finalEnergy / micSamples.length), peak: residualPeak },
    delaySamples: bestOffset,
  };
}

export function shouldLocalBargeIn(cleaned: EchoSubtractionResult, originalLevel: Pcm16Level): boolean {
  if (!isNormalVoiceLevel(cleaned.residualLevel)) return false;
  if (cleaned.correlation >= 0.92 && cleaned.residualLevel.rms < originalLevel.rms * 0.22) return false;
  return true;
}

function captionTokens(value: string): string[] {
  return normalizeCaptionSpacing(value).toLowerCase().match(/\p{Nd}+(?:[.,:]\p{Nd}+)+|[\p{L}\p{N}]+/gu) ?? [];
}

const ECHO_PROTECTED_WORDS = new Set([
  'ruk', 'ruko', 'stop', 'wait', 'suno', 'sun', 'bhai', 'hello', 'nahi', 'nahin',
  'pause', 'minute', 'kitna', 'kitni', 'kya', 'kaise', 'kab', 'kyu', 'kyun',
  'how', 'what', 'why', 'when', 'badal', 'change', 'mera', 'meri', 'mujhe',
  'no', 'not', 'never', 'without', 'mat',
]);
const ECHO_WORD_ALIASES: Record<string, string> = {
  hain: 'hai', raha: 'raha', rahi: 'raha', grams: 'gram', calories: 'calorie',
  kcal: 'calorie', litre: 'liter', litres: 'liter', liters: 'liter',
  ek: '1', do: '2', teen: '3', char: '4', chaar: '4', paanch: '5',
};
function echoTokens(value: string): string[] {
  return captionTokens(value).map(word => {
    if (Object.prototype.hasOwnProperty.call(ECHO_WORD_ALIASES, word)) return ECHO_WORD_ALIASES[word] ?? word;
    return /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(word) ? word.replace(/,/g, '') : word;
  });
}
function echoWordMatch(left: string, right: string): boolean {
  if (left === right) return true;
  if (Math.abs(left.length - right.length) > 1 || Math.min(left.length, right.length) < 5) return false;
  let edits = 0;
  let a = 0;
  let b = 0;
  while (a < left.length && b < right.length) {
    if (left[a] === right[b]) { a += 1; b += 1; continue; }
    edits += 1;
    if (edits > 1) return false;
    if (left.length > right.length) a += 1;
    else if (right.length > left.length) b += 1;
    else { a += 1; b += 1; }
  }
  return edits + (left.length - a) + (right.length - b) <= 1;
}
export function isEchoCaption(userText: string, assistantText: string): boolean {
  const user = echoTokens(userText);
  const assistant = echoTokens(assistantText);
  if (!user.length || assistant.length < 2) return false;
  // Matching words around a correction is not evidence that the corrected
  // quantity was feedback from the speaker. Keep values intact (e.g. 2.5).
  let quantityCursor = 0;
  const exact = new Set(assistant);
  let matched = 0;
  let cursor = 0;
  let overlap = 0;
  let novelContent = 0;
  for (const word of user) {
    const numeric = /^\p{Nd}+(?:[.,:]\p{Nd}+)*$/u.test(word);
    if (numeric) {
      const index = assistant.indexOf(word, quantityCursor);
      if (index < 0) return false;
      quantityCursor = index + 1;
    }
    let found = -1;
    for (let i = cursor; i < assistant.length; i += 1) {
      if (numeric ? word === assistant[i] : echoWordMatch(word, assistant[i]!)) { found = i; break; }
    }
    if (found >= 0) { matched += 1; cursor = found + 1; }
    const present = found >= 0 || exact.has(word) || (!numeric && assistant.some(item => echoWordMatch(word, item)));
    if (user.length === 1) return present && !ECHO_PROTECTED_WORDS.has(word);
    if (present) { overlap += 1; continue; }
    if (numeric || ECHO_PROTECTED_WORDS.has(word)) return false;
    if (word.length > 2 && ++novelContent >= 2) return false;
  }
  return matched >= 2 && (matched / user.length >= 0.62 || overlap / user.length >= 0.75);
}

export function mergeTranscriptText(existing: string, next: string): string {
  const left = normalizeCaptionSpacing(existing);
  const right = normalizeCaptionSpacing(next);
  if (!left) return right;
  if (!right || left === right || left.toLowerCase().includes(right.toLowerCase())) return left;
  if (right.toLowerCase().includes(left.toLowerCase())) return right;
  return appendCaption(left, right);
}

/**
 * Append one transcript line for the fallback history.
 * Only a consecutive repeat merges into the last line.
 * The same sentence later in the call stays a new line.
 */
export function appendCoachTranscriptEntry(
  entries: readonly string[],
  label: 'You' | 'Coach',
  clean: string,
): string[] {
  const next = [...entries];
  const last = next[next.length - 1] || '';
  if (last.startsWith(`${label}: `)) {
    next[next.length - 1] = `${label}: ${mergeTranscriptText(last.slice(label.length + 2), clean)}`;
  } else if (clean) {
    next.push(`${label}: ${clean}`);
  }
  return next;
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
