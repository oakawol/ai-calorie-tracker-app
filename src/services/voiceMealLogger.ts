import { Platform } from 'react-native';
import type { ScannerEstimate } from '../../shared/types';
import { oracleScannerRequest } from '../lib/oracleAuth';
import { runUntilInterrupted } from '../lib/requestDeadline';
import { getScannerCredentials, validOpenAiBaseUrl } from '../lib/scannerSettings';
import { discardResponseBody, fetchOpenAiChatCompletions, readScannerReply } from '../lib/openAiChat';
import { enrichEstimateWithOwnKeyPacketSearch, gateUnsearchedPacket, validateEstimate } from './aiMealScanner';
import { assertVoiceEstimateMatches, buildVoiceParsePrompt, cleanTranscript, referenceVoiceMeal } from '../../shared/voiceMeal';
import { isBrandedPacketEstimate, isMixedPacketEstimate, preserveHomeMealEstimate } from '../../shared/packetSearch';
import { TRANSCRIBE_CUSTOM_VOCABULARY, TRANSCRIBE_RECORDED_MODEL } from '../../shared/transcribeLive';
import { geminiStopError, isGeminiStopError } from '../../shared/geminiErrors';
import { MAX_OPENAI_MODEL_LENGTH, openAiContentText, openAiRanOutOfTokens } from '../../shared/openAiContent';

export interface VoiceMealInput { text?: string; audioBase64?: string; mimeType?: string; correction?: boolean; typedMeal?: boolean }
export interface VoiceAudioPayload { audioBase64: string; mimeType: string }

export const VOICE_MEAL_PROMPT = buildVoiceParsePrompt('char roti aur thoda sa chawal');

/**
 * An OpenAI compatible setup holds a vision model for photos and typed
 * meals. It has no transcription model, so a recording can never be
 * sent to that provider safely and must never fall back to the server
 * scanner in silence. The recording stays on this device.
 */
export const OPENAI_VOICE_RECORDING_ERROR = 'Voice recording needs Server scanner or your Gemini key. Your OpenAI compatible provider can check typed meals and scan photos. Nothing was sent to the server. Type your meal below or change scanner settings in Profile.';

const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
const GEMINI_TRANSCRIBE_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${TRANSCRIBE_RECORDED_MODEL}:generateContent`;
const MAX_REQUEST_BYTES = 12 * 1024 * 1024;
const MAX_AUDIO_BYTES = 8 * 1024 * 1024 - 16384;
const MAX_AUDIO_BASE64 = 4 * Math.ceil(MAX_AUDIO_BYTES / 3);
const TIMEOUT_MS = 150000;
const AUDIO_MIME_TYPES = new Set([
  'audio/wav', 'audio/mp3', 'audio/mpeg', 'audio/aiff', 'audio/aac',
  'audio/ogg', 'audio/flac', 'audio/m4a', 'audio/webm', 'audio/opus',
]);
const RESPONSE_SCHEMA = {
  type: ['object', 'null'], additionalProperties: false,
  properties: {
    food_type: { type: 'string', enum: ['packet', 'back_label', 'home_meal', 'mixed', 'unclear', 'not_food'] },
    food_name: { type: 'string' }, brand: { type: 'string' }, product_variant: { type: 'string' }, price_inr: { type: 'number' }, claims: { type: 'array', items: { type: 'string' } }, needs_pack_weight: { type: 'boolean' }, pack_weight_grams: { type: 'number' }, serving_description: { type: 'string' }, serving_grams: { type: 'number' },
    estimated_calories: { type: 'integer' }, protein_g: { type: 'number' },
    carbs_g: { type: 'number' }, fat_g: { type: 'number' },
    fiber_g: { type: 'number' }, sugar_g: { type: 'number' },
    ingredients: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        properties: {
          name: { type: 'string' }, quantity: { type: 'string' }, source: { type: 'string' },
          estimated_calories: { type: 'number' }, protein_g: { type: 'number' },
          carbs_g: { type: 'number' }, fat_g: { type: 'number' },
          fiber_g: { type: 'number' }, sugar_g: { type: 'number' },
        },
        required: ['name', 'quantity', 'source', 'estimated_calories', 'protein_g', 'carbs_g', 'fat_g'],
      },
    },
    unknown_nutrients: { type: 'array', items: { type: 'string', enum: ['fiber', 'sugar'] } },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
  },
  required: ['food_type', 'food_name', 'serving_description', 'estimated_calories', 'protein_g', 'carbs_g', 'fat_g', 'ingredients', 'confidence'],
};

const TYPED_RESPONSE_SCHEMA = { ...RESPONSE_SCHEMA, properties: { ...RESPONSE_SCHEMA.properties,
  sodium_mg: { type: 'number' }, saturated_fat_g: { type: 'number' },
  trans_fat_g: { type: 'number' }, added_sugar_g: { type: 'number' },
} };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function normalizeAudioMimeType(value: string): string {
  const mime = value.split(';')[0]?.trim().toLowerCase();
  const normalized = mime === 'audio/mp4' || mime === 'audio/x-m4a' ? 'audio/m4a' :
    mime === 'audio/x-wav' ? 'audio/wav' : mime;
  if (!normalized || !AUDIO_MIME_TYPES.has(normalized)) {
    throw new Error('Use a supported audio recording, such as M4A, WAV, MP3, or WebM.');
  }
  return normalized;
}
function normalizeInput(input: VoiceMealInput): VoiceMealInput {
  if (!isRecord(input)) throw new Error('Record a meal or enter a meal description first.');
  const hasText = input.text !== undefined;
  const hasAudio = input.audioBase64 !== undefined;
  if (hasText === hasAudio) throw new Error('Choose either a recording or a written meal description.');
  if (hasText) {
    if (typeof input.text !== 'string' || !input.text.trim() || input.text.length > 2000) {
      throw new Error('Describe your meal in up to 2,000 characters.');
    }
    return { text: input.text.trim(), correction: input.correction === true, ...(input.typedMeal === true ? { typedMeal: true } : {}) };
  }
  if (typeof input.audioBase64 !== 'string' || input.audioBase64.length > MAX_AUDIO_BASE64) {
    throw new Error('The recording is too large. Record a meal description of up to 3 minutes.');
  }
  if (input.audioBase64.length < 100 || input.audioBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(input.audioBase64)) {
    throw new Error('The recording could not be read. Please record your meal again.');
  }
  if (typeof input.mimeType !== 'string') throw new Error('The recording format is missing. Please record your meal again.');
  return { audioBase64: input.audioBase64, mimeType: normalizeAudioMimeType(input.mimeType) };
}

function typedMissingCount(estimate: ScannerEstimate): number {
  return [estimate.fiber_g, estimate.sugar_g, estimate.sodium_mg,
    estimate.saturated_fat_g, estimate.trans_fat_g, estimate.added_sugar_g]
    .filter(value => value === undefined).length;
}

function assertFiberSugarKnownOrHonestlyUnknown(estimate: ScannerEstimate): void {
  const unknown = new Set(estimate.unknown_nutrients ?? []);
  if ((estimate.fiber_g === undefined && !unknown.has('fiber')) ||
      (estimate.sugar_g === undefined && !unknown.has('sugar'))) {
    throw new Error('Fiber and sugar were missing. Please try again.');
  }
}

/** A recording stays on this device until the user explicitly requests an estimate. */
export async function audioUriToPayload(uri: string, mimeType?: string, externalSignal?: AbortSignal): Promise<VoiceAudioPayload> {
  if (typeof uri !== 'string' || !uri) throw new Error('No recording is available. Please record your meal again.');
  // The recorder queues its next operation behind conversion and file cleanup.
  // Native reads and even a web FileReader can stall after fetch has resolved.
  return runUntilInterrupted((signal, check) => readRecording(uri, mimeType, signal, check),
    15000, externalSignal, 'The recording could not be read. Please record your meal again.');
}

async function readRecording(uri: string, mimeType: string | undefined, signal: AbortSignal, check: () => void): Promise<VoiceAudioPayload> {
  let payload: VoiceAudioPayload;
  if (Platform.OS === 'web') {
    // Expo Audio returns a local blob URL on the web; never fetch an arbitrary remote URL.
    if (!uri.startsWith('blob:') && !uri.startsWith('data:audio/')) throw new Error('Use a recording made in this app.');
    try {
      const response = await fetch(uri, { signal });
      if (signal.aborted || !response.ok) discardResponseBody(response);
      check();
      if (!response.ok) throw new Error('Recording unavailable');
      const blob = await response.blob();
      check();
      if (blob.size > MAX_AUDIO_BYTES) throw new Error('The recording is too large. Keep it under 3 minutes.');
      const type = normalizeAudioMimeType(mimeType || blob.type || 'audio/webm');
      const audioBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        const cleanup = () => {
          signal.removeEventListener('abort', stop);
          reader.onload = reader.onerror = reader.onabort = null;
        };
        const failed = () => { cleanup(); reject(new Error('Recording unavailable')); };
        const stop = () => { failed(); try { reader.abort(); } catch { /* already closed */ } };
        reader.onload = () => {
          cleanup();
          if (typeof reader.result === 'string') resolve(reader.result.slice(reader.result.indexOf(',') + 1));
          else reject(new Error('Recording unavailable'));
        };
        reader.onerror = reader.onabort = failed;
        signal.addEventListener('abort', stop, { once: true });
        try { reader.readAsDataURL(blob); } catch { failed(); }
      });
      payload = { audioBase64, mimeType: type };
    } catch (error) {
      if (error instanceof Error && /too large|supported audio/.test(error.message)) throw error;
      throw new Error('The recording could not be read. Please record your meal again.');
    }
  } else {
    if (!/^(file|content):\/\//.test(uri)) throw new Error('Use a recording made in this app.');
    const extension = uri.split(/[?#]/)[0]?.split('.').pop()?.toLowerCase();
    const inferredMime = extension === 'wav' ? 'audio/wav' : extension === 'mp3' ? 'audio/mp3' :
      extension === 'aac' ? 'audio/aac' : extension === 'webm' ? 'audio/webm' : 'audio/m4a';
    const type = normalizeAudioMimeType(mimeType || inferredMime);
    try {
      // File.base64 is the SDK 55 API; readAsStringAsync belongs to the legacy module.
      const { File } = await import('expo-file-system');
      check();
      const file = new File(uri);
      if (!file.exists) throw new Error('Recording unavailable');
      if (file.size > MAX_AUDIO_BYTES) throw new Error('The recording is too large. Keep it under 3 minutes.');
      payload = { audioBase64: await file.base64(), mimeType: type };
    } catch (error) {
      if (error instanceof Error && error.message.includes('too large')) throw error;
      throw new Error('The recording could not be read. Please record your meal again.');
    }
  }
  check();
  const normalized = normalizeInput(payload);
  return { audioBase64: normalized.audioBase64!, mimeType: normalized.mimeType! };
}

async function geminiJson(parts: unknown[], schema: unknown, apiKey: string, signal: AbortSignal): Promise<unknown> {
  const body = JSON.stringify({
    contents: [{ role: 'user', parts }],
    generationConfig: { maxOutputTokens: 2048, responseMimeType: 'application/json', responseJsonSchema: schema },
  });
  if (body.length > MAX_REQUEST_BYTES) throw new Error('The recording is too large. Keep it under 3 minutes.');
  let response: Response;
  try {
    response = await fetch(GEMINI_ENDPOINT, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body,
    });
  } catch {
    if (signal.aborted) throw new Error('Voice meal estimation timed out. Please try again.');
    throw geminiStopError('connection', 'Could not reach the meal estimator. Check your connection and try again.');
  }
  if (signal.aborted || !response.ok) discardResponseBody(response);
  checkVoiceRequest(signal, undefined);
  if (!response.ok) {
    if ([400, 401, 403].includes(response.status)) throw geminiStopError('auth', 'Google could not authorize this estimate. Check your AI Studio key in Profile.');
    if (response.status === 429) throw geminiStopError('quota', 'Your Gemini quota is unavailable. Check your plan or try again later.');
    throw new Error('The meal estimator is temporarily unavailable. Please try again.');
  }
  let payload: unknown;
  try {
    const result = await readScannerReply(response, signal);
    checkVoiceRequest(signal, undefined);
    payload = JSON.parse(result);
  } catch (error) {
    if (error instanceof RangeError && !signal.aborted) throw new Error('The meal estimator returned too much data. Try describing fewer items at once.');
    throw new Error(signal.aborted ? 'Voice meal estimation timed out. Please try again.' : 'The meal estimator returned an unreadable result. Please try again.');
  }
  const candidate: unknown = isRecord(payload) && Array.isArray(payload.candidates) ? payload.candidates[0] : null;
  const content = isRecord(candidate) && isRecord(candidate.content) ? candidate.content : null;
  const answerParts: unknown[] = content && Array.isArray(content.parts) ? content.parts : [];
  const answer = answerParts.filter(part => isRecord(part) && part.thought !== true)
    .map(part => isRecord(part) && typeof part.text === 'string' ? part.text : '').join('');
  try { return JSON.parse(answer); } catch { throw new Error('No meal was understood. Try describing the foods and quantities again.'); }
}

async function transcribeWithOwnKey(input: VoiceMealInput, apiKey: string, signal: AbortSignal): Promise<string> {
  const body = JSON.stringify({
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: input.mimeType, data: input.audioBase64 } }] }],
    generationConfig: {
      audioTranscriptionConfig: {
        languageCodes: ['hi-IN', 'en-IN'],
        customVocabulary: [...TRANSCRIBE_CUSTOM_VOCABULARY],
        mode: 'VERBATIM',
      },
    },
  });
  if (body.length > MAX_REQUEST_BYTES) throw new Error('The recording is too large. Keep it under 3 minutes.');
  let response: Response;
  try {
    response = await fetch(GEMINI_TRANSCRIBE_ENDPOINT, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body,
    });
  } catch {
    if (signal.aborted) throw new Error('Voice transcription timed out. Please try again.');
    throw geminiStopError('connection', 'Could not reach voice transcription. Check your connection and try again.');
  }
  if (signal.aborted || !response.ok) discardResponseBody(response);
  checkVoiceRequest(signal, undefined);
  if (!response.ok) {
    if ([400, 401, 403].includes(response.status)) throw geminiStopError('auth', 'Google could not authorize this transcription. Check your AI Studio key in Profile.');
    if (response.status === 429) throw geminiStopError('quota', 'Your Gemini quota is unavailable. Check your plan or try again later.');
    throw new Error('Voice transcription is temporarily unavailable. Please try again.');
  }
  let payload: unknown;
  try {
    const result = await readScannerReply(response, signal);
    checkVoiceRequest(signal, undefined);
    payload = JSON.parse(result);
  } catch {
    throw new Error(signal.aborted ? 'Voice transcription timed out. Please try again.' : 'Voice transcription returned an unreadable result. Please try again.');
  }
  const candidate: unknown = isRecord(payload) && Array.isArray(payload.candidates) ? payload.candidates[0] : null;
  const content = isRecord(candidate) && isRecord(candidate.content) ? candidate.content : null;
  const parts: unknown[] = content && Array.isArray(content.parts) ? content.parts : [];
  const text = parts.map(part => {
    if (!isRecord(part) || part.thought === true) return '';
    if (typeof part.text === 'string') return part.text;
    const transcription = isRecord(part.audioTranscription) ? part.audioTranscription : null;
    return typeof transcription?.text === 'string' ? transcription.text : '';
  }).join(' ').trim();
  let transcript: unknown = text;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' || typeof parsed === 'string') transcript = parsed;
  } catch { /* plain-text transcripts are also supported */ }
  // Never turn a rejected structured result into a literal meal description.
  return cleanTranscript(transcript);
}

interface OpenAiVoiceConfig { key: string; baseUrl: string; model: string }

async function openAiJson(prompt: string, config: OpenAiVoiceConfig, signal: AbortSignal): Promise<unknown> {
  const baseUrl = validOpenAiBaseUrl(config.baseUrl);
  const model = config.model.trim();
  if (!baseUrl) throw new Error('Check the OpenAI compatible base URL in Profile. It must use https with no query or hash part.');
  if (!model || model.length > MAX_OPENAI_MODEL_LENGTH) throw new Error('Check the full model name for your OpenAI compatible provider in Profile.');
  let response: Awaited<ReturnType<typeof fetchOpenAiChatCompletions>>;
  try {
    response = await fetchOpenAiChatCompletions({
      baseUrl, key: config.key, signal, tokenLimit: 2048,
      body: {
        model,
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
      },
    });
  } catch {
    throw new Error(signal.aborted ? 'Meal estimation timed out. Please try again.' : 'Could not reach your AI provider. Check the base URL and connection.');
  }
  if (!response.ok) {
    // Upstream bodies can echo request details. They are never shown.
    if ([400, 401, 403, 404].includes(response.status)) throw new Error('Your AI provider rejected this meal. Check key, model and base URL in Profile.');
    if (response.status === 429) throw new Error('Your AI provider quota is unavailable. Try again later.');
    throw new Error('Your AI provider is temporarily unavailable. Please try again.');
  }
  let payload: unknown;
  try {
    if (response.text.length > 262144) throw new Error('Response too large');
    payload = JSON.parse(response.text);
  } catch {
    throw new Error(signal.aborted ? 'Meal estimation timed out. Please try again.' : 'Your AI provider returned an unreadable result. Please try again.');
  }
  const choices = isRecord(payload) && Array.isArray(payload.choices) ? payload.choices : [];
  const first: unknown = choices[0];
  const message = isRecord(first) && isRecord(first.message) ? first.message : null;
  const content = openAiContentText(message?.content);
  const jsonText = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try { return JSON.parse(jsonText); } catch {
    if (openAiRanOutOfTokens(first)) throw new Error('Your AI provider ran out of room before finishing this meal. Try again or pick a model with more output room.');
    throw new Error('No meal was understood. Try describing the foods and quantities again.');
  }
}

/**
 * Typed meals go only to the user provider, with the same transcript
 * match, ingredient and unknown nutrient checks as the Gemini key
 * path. A branded item is gated for pack weight because this provider
 * has no packet search, so printed or searched values are never faked.
 */
async function estimateWithOpenAiCompatible(
  input: VoiceMealInput,
  config: OpenAiVoiceConfig,
  signal: AbortSignal,
): Promise<ScannerEstimate> {
  const transcript = cleanTranscript(input.text ?? '');
  let lastError: unknown;
  let bestTyped: ScannerEstimate | undefined;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const estimate = await openAiJson(buildVoiceParsePrompt(transcript, attempt > 0, input.typedMeal === true), config, signal);
      if (estimate === null) throw new Error('No meal was understood. Try describing the foods and quantities again.');
      const validated = validateEstimate(estimate, { requireIngredients: true, kind: 'voice' });
      const matched = input.correction ? { ...validated, transcript } : assertVoiceEstimateMatches(transcript, validated);
      if (input.typedMeal) {
        assertFiberSugarKnownOrHonestlyUnknown(matched);
        if (!bestTyped || typedMissingCount(matched) < typedMissingCount(bestTyped)) bestTyped = matched;
        if (!typedMissingCount(matched)) return matched;
        // One bounded retry may supply optional values absent in the first
        // estimate; never merge nutrients from incompatible portion estimates.
        if (attempt === 0) continue;
        return bestTyped;
      }
      if (matched.food_type === 'home_meal') {
        const homeMeal = preserveHomeMealEstimate(matched);
        assertFiberSugarKnownOrHonestlyUnknown(homeMeal);
        return homeMeal;
      }
      const branded = isBrandedPacketEstimate(matched);
      const gated = branded || isMixedPacketEstimate(matched, 'voice')
        ? gateUnsearchedPacket(matched, 'voice')
        : matched;
      assertFiberSugarKnownOrHonestlyUnknown(gated);
      return { ...gated, transcript };
    } catch (error) {
      lastError = error;
      if (signal.aborted) throw error;
      // A rejected key, quota or connection answer will not change on
      // an instant retry, and each retry would bill the user again.
      if (error instanceof Error && /provider rejected|quota|Could not reach|temporarily unavailable|base URL|model name/.test(error.message)) { if (bestTyped) return bestTyped; throw error; }
    }
  }
  if (bestTyped && !signal.aborted) return bestTyped;
  throw lastError instanceof Error ? lastError : new Error('No meal was understood. Please try again.');
}


// Stated amount from the transcript only. Model serving
// text never proves an amount. Pack counts and grams
// and servings and percent and fraction forms all read
// as one scale against the exact whole pack. Hindi
// fraction words are exact. The same eaten amount
// repeated counts with multiplicity. Sharing a pack
// does not name the share eaten. A share above the
// whole pack is out of bound. Those amounts stay
// unknown and never fall back to one whole pack.
export function statedPacketCount(
  transcript: string,
  packGrams?: number,
  servingGrams?: number,
): { scale: number; count?: number; grams?: number } | { ambiguous: true } | null {
  if (!packGrams || !(packGrams > 0)) return null;
  const words: Record<string, number> = {
    ek: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4,
    paanch: 5, panch: 5, five: 5, chhe: 6, six: 6, saat: 7, seven: 7,
    aath: 8, eight: 8, nau: 9, nine: 9, das: 10, ten: 10,
    aadha: 0.5, aadhi: 0.5, half: 0.5, quarter: 0.25, chauthai: 0.25,
    'three quarters': 0.75, 'one quarter': 0.25, 'one third': 1 / 3,
    'one-half': 0.5, 'one half': 0.5, 'two thirds': 2 / 3,
    tihai: 1 / 3, paune: 0.75, paun: 0.75, sawa: 1.25, dedh: 1.5, dhai: 2.5,
  };
  const whole = '(\\d+|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|nau|nine|das|ten)';
  const wholeValue = (token: string) => words[token] ?? Number(token);
  const raw = transcript.toLowerCase().replace(/(\d),(\d)/g, '$1$2')
    .replace(/\b(?:rs\.?|inr|mrp|₹)\s*\d+(?:\.\d+)?\s*(?:wala|wali|ka|ki|ke)?\b/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:rs\.?|rupees?|rupaye|rupya|inr|₹)\s*(?:wala|wali|ka|ki|ke)?\b/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\s+(?:wala|wali)\b/g, ' ')
    .replace(new RegExp(`\\b${whole}\\s+and\\s+(?:a\\s+)?half\\b`, 'g'),
      (_match, token: string) => String(wholeValue(token) + 0.5));
  const ownShare = /\b(?:mera|meri|mere|apna|apni|my)\s+(?:hissa|hisse|share)\b|\b(?:hissa|share)\s+(?:mera|meri|my)\b/.test(raw);
  if (/\b(?:share|shared|sharing|baanta|baant|bantwara|split|divided|divide)\b/.test(raw) && !ownShare) {
    const separateEaten = /\b(?:share|shared|sharing|baanta|baant)\b[^;]*;[^;]*\b(?:khaya|khaye|khayi|ate|eaten|had)\b/.test(raw);
    if (!separateEaten) return { ambiguous: true };
  }
  if (/\b(?:share|hissa|hisse)\b/.test(raw)) {
    for (const match of raw.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent|per cent)(?![a-z])/g)) {
      const value = Number(match[1]);
      if (!(value > 0 && value <= 100)) return { ambiguous: true };
    }
    for (const match of raw.matchAll(/\b(\d+)\s*\/\s*(\d+)\b/g)) {
      if (Number(match[2]) > 0 && Number(match[1]) / Number(match[2]) > 1) return { ambiguous: true };
    }
  }
  const amountWord = '(?:\\d+(?:\\.\\d+)?|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|nau|nine|das|ten|aadha|aadhi|half)';
  if (/(?:~|≈|±|\bapprox\.?\b|\bapproximately\b|\babout\b|\baround\b|\broughly\b|\bnearly\b|\balmost\b|\blagbhag\b|\btakreeban\b|\bkareeb\b|\baas\s*paas\b|लगभग|करीब)/.test(raw)
    || new RegExp(`\\b${amountWord}\\s*(?:-|\\u2013|\\u2014|\\bto\\b|\\bse\\b)\\s*${amountWord}\\s+(?:packs?|packets?|bars?|servings?|grams?|g)\\b`).test(raw)
    || /\b(?:at least|at most|more than|less than|up to|or more|or less|kam se kam|zyada se zyada|se zyada|se kam)\b/.test(raw)) {
    return { ambiguous: true };
  }
  const containerWord = '(?:packs?|packets?|bars?|pouch(?:es)?|bottles?|cans?|sachets?|box(?:es)?|tubs?|jars?|cartons?)';
  const descriptor = '(?:of\\s+(?:a\\s+|the\\s+)?)?(?:a\\s+|the\\s+)?(?:\\d+(?:\\.\\d+)?\\s*(?:kg|grammes?|grams?|gms?|gm|g|ml)\\s+)?(?:whole\\s+)?';
  const wordCount = '(three quarters|one quarter|one third|two thirds|one-half|one half|\\d+(?:\\.\\d+)?|half|aadha|aadhi|quarter|chauthai|tihai|paune|paun|sawa|dedh|dhai|ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|nau|nine|das|ten)';
  const percentWords: Record<string, number> = { pachchis: 25, pachas: 50, pachaas: 50, pachattar: 75, sau: 100 };
  const percentValue = (token: string) => percentWords[token] ?? Number(token);
  const unicodeValue = (token: string) => ({ '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 } as Record<string, number>)[token]!;
  type Found = { index: number; end: number; value: number };
  const collect = (text: string, patterns: [RegExp, (match: RegExpMatchArray) => number][]): Found[] => {
    const found: Found[] = [];
    for (const [pattern, valueOf] of patterns) {
      for (const match of text.matchAll(pattern)) {
        const value = valueOf(match);
        if (!Number.isFinite(value) || value <= 0 || value > 20) continue;
        found.push({ index: match.index ?? 0, end: (match.index ?? 0) + match[0].length, value });
      }
    }
    found.sort((a, b) => a.index - b.index || b.end - a.end);
    const kept: Found[] = [];
    for (const item of found) {
      if (kept.some(other => item.index < other.end && other.index < item.end)) continue;
      kept.push(item);
    }
    return kept;
  };
  const packPatterns: [RegExp, (match: RegExpMatchArray) => number][] = [
    [new RegExp(`\\b(?:paune|paun)\\s+${whole}[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => wholeValue(match[1]!) - 0.25],
    [new RegExp(`\\bsawa\\s+${whole}[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => wholeValue(match[1]!) + 0.25],
    [new RegExp(`\\b${whole}\\s+chauthai[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => wholeValue(match[1]!) / 4],
    [new RegExp(`\\b${whole}\\s+tihai[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => wholeValue(match[1]!) / 3],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+${whole}\\s+(chauthai|tihai)\\b`, 'g'),
      match => wholeValue(match[1]!) / (match[2] === 'chauthai' ? 4 : 3)],
    [new RegExp(`\\b(\\d+)\\s+(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => Number(match[1]) + Number(match[2]) / Number(match[3])],
    [new RegExp(`\\b(\\d+)\\s*([½¼¾⅓⅔])[\\s-]*${descriptor}${containerWord}\\b`, 'g'),
      match => Number(match[1]) + unicodeValue(match[2]!)],
    [new RegExp(`\\b(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => Number(match[1]) / Number(match[2])],
    [new RegExp(`([½¼¾⅓⅔])[\\s-]*${descriptor}${containerWord}\\b`, 'g'),
      match => unicodeValue(match[1]!)],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+(aadha|aadhi|half|quarter|chauthai|tihai|paune|paun)\\b`, 'g'),
      match => words[match[1]!]!],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+(\\d+)\\s*\\/\\s*(\\d+)\\b`, 'g'),
      match => Number(match[1]) / Number(match[2])],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+([½¼¾⅓⅔])`, 'g'),
      match => unicodeValue(match[1]!)],
    [new RegExp(`\\b${containerWord}\\s+(?:ka|ki|of)\\s+(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)(?![a-z])`, 'g'),
      match => percentValue(match[1]!) / 100],
    [new RegExp(`\\b(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => percentValue(match[1]!) / 100],
    [new RegExp(`\\b(?:a\\s+)?${wordCount}[\\s-]+${descriptor}${containerWord}\\b`, 'g'),
      match => words[match[1]!] ?? Number(match[1])],
    // A pack with no count word is one pack.
    [new RegExp(`\\b(?:a|an)\\s+${containerWord}\\b`, 'g'), () => 1],
  ];
  const servingWord = '(?:servings?|serves?|portions?|scoops?|cups?)';
  const servingPatterns: [RegExp, (match: RegExpMatchArray) => number][] = [
    [new RegExp(`\\b(?:paune|paun)\\s+${whole}[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => wholeValue(match[1]!) - 0.25],
    [new RegExp(`\\bsawa\\s+${whole}[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => wholeValue(match[1]!) + 0.25],
    [new RegExp(`\\b${whole}\\s+chauthai[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => wholeValue(match[1]!) / 4],
    [new RegExp(`\\b${whole}\\s+tihai[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => wholeValue(match[1]!) / 3],
    [new RegExp(`\\b(\\d+)\\s+(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => Number(match[1]) + Number(match[2]) / Number(match[3])],
    [new RegExp(`\\b(\\d+)\\s*\\/\\s*(\\d+)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => Number(match[1]) / Number(match[2])],
    [new RegExp(`([½¼¾⅓⅔])[\\s-]*(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => unicodeValue(match[1]!)],
    [new RegExp(`\\b(\\d+)\\s*([½¼¾⅓⅔])[\\s-]*(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => Number(match[1]) + unicodeValue(match[2]!)],
    [new RegExp(`\\b(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => percentValue(match[1]!) / 100],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+(three quarters|two thirds|one quarter|one third|one-half|one half|aadha|aadhi|half|quarter|chauthai|tihai|paune|paun)\\b`, 'g'),
      match => words[match[1]!]!],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+(\\d+)\\s*\\/\\s*(\\d+)\\b`, 'g'),
      match => Number(match[1]) / Number(match[2])],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+([½¼¾⅓⅔])`, 'g'),
      match => unicodeValue(match[1]!)],
    [new RegExp(`\\b${servingWord}\\s+(?:ka|ki|of)\\s+(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)(?![a-z])`, 'g'),
      match => percentValue(match[1]!) / 100],
    [new RegExp(`\\b(?:a\\s+)?${wordCount}[\\s-]+(?:a\\s+)?${servingWord}\\b`, 'g'),
      match => words[match[1]!] ?? Number(match[1])],
    // A serving with no count word is one serving.
    [new RegExp(`\\b(?:a|an|one|ek)\\s+${servingWord}\\b`, 'g'), () => 1],
  ];
  const eatenWord = '(?:khaya|khaye|khayi|khaye|ate|eaten|had|finished|piya|piye|drank|consumed)';
  type Amount = { scale: number; count?: number; grams?: number };
  const eaten: Amount[] = [];
  const neutral: Amount[] = [];
  const clauses = raw.split(/\s*[,;]\s*|\s+\baur\b\s+|\s+\band\b\s+/).filter(Boolean);
  for (const clause of clauses) {
    const isEaten = new RegExp(`\\b${eatenWord}\\b`).test(clause);
    const isIgnored = !isEaten
      && /\b(?:liya|liye|bought|bacha|bache|remaining|left|diya|gave)\b/.test(clause);
    if (isIgnored) continue;
    const packCounts = collect(clause, packPatterns);
    const servingCounts = collect(clause, servingPatterns)
      .filter(item => !packCounts.some(pack => item.index < pack.end && pack.index < item.end));
    const bare: Found[] = [];
    if (isEaten || ownShare) {
      bare.push(...collect(clause, [
        [new RegExp(`\\b(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)(?![a-z])\\s+(?:(?:mera|meri|mere|my)\\s+)?(?:${eatenWord}|hissa|hisse|share)\\b`, 'g'),
          match => percentValue(match[1]!) / 100],
        [new RegExp(`\\b(?:${eatenWord}|hissa|hisse|share)\\b[^;]{0,16}?\\b(\\d+(?:\\.\\d+)?|pachchis|pachas|pachaas|pachattar|sau)\\s*(?:%|percent|per cent)(?![a-z])`, 'g'),
          match => percentValue(match[1]!) / 100],
        [new RegExp(`\\b(\\d+)\\s*\\/\\s*(\\d+)\\s+(?:${eatenWord}|hissa|hisse|share)\\b`, 'g'),
          match => Number(match[1]) / Number(match[2])],
        [new RegExp(`\\b(?:${eatenWord}|hissa|hisse|share)\\b[^;]{0,16}?\\b(\\d+)\\s*\\/\\s*(\\d+)\\b`, 'g'),
          match => Number(match[1]) / Number(match[2])],
        [new RegExp(`([½¼¾⅓⅔])\\s*(?:${eatenWord}|hissa|hisse|share)\\b`, 'g'),
          match => unicodeValue(match[1]!)],
        [new RegExp(`\\b(?:${eatenWord}|hissa|hisse|share)\\b[^;]{0,16}?([½¼¾⅓⅔])`, 'g'),
          match => unicodeValue(match[1]!)],
        [new RegExp(`\\b(three quarters|two thirds|one quarter|one third|one-half|one half|half|aadha|aadhi|quarter|chauthai|tihai|dedh|dhai|paune|paun|sawa)\\s+(?:(?:mera|meri|mere|my)\\s+)?(?:${eatenWord}|hissa|hisse|share)\\b`, 'g'),
          match => words[match[1]!]!],
        [new RegExp(`\\b(?:${eatenWord}|hissa|hisse|share)\\s+(?:a\\s+)?(three quarters|two thirds|one quarter|one third|one-half|one half|half|aadha|aadhi|quarter|chauthai|tihai|dedh|dhai|paune|paun|sawa)\\b`, 'g'),
          match => words[match[1]!]!],
        [new RegExp(`\\b(?:mera|meri|mere|apna|apni|my)\\s+(?:hissa|hisse|share)\\b[^;]{0,16}?\\b(three quarters|two thirds|one quarter|one third|one-half|one half|half|aadha|aadhi|quarter|chauthai|tihai|dedh|dhai|paune|paun|sawa)\\b`, 'g'),
          match => words[match[1]!]!],
      ]).filter(item => !packCounts.some(pack => item.index < pack.end && pack.index < item.end)
        && !servingCounts.some(serve => item.index < serve.end && serve.index < item.end)));
    }
    const gramUnitFactor = (unit: string) => unit === 'kg' || unit.startsWith('kilogram')
      || unit === 'l' || unit.startsWith('lit') ? 1000
      : unit === 'cl' || unit.startsWith('centilit') ? 10
        : unit.startsWith('fluid') || unit.startsWith('fl') ? 29.5735295625
          : unit === 'oz' || unit.startsWith('ounce') ? 28.349523125
            : unit.startsWith('lb') || unit.startsWith('pound') ? 453.59237 : 1;
    const gramValues = [...clause.matchAll(/(\d+(?:\.\d+)?)\s*(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|ml|millilitres?|milliliters?|cl|centilitres?|centiliters?|litres?|liters?|l|fluid ounces?|fl\s*oz|ounces?|oz|lbs?|pounds?)\b/g)]
      .filter(match => {
        const before = clause.slice(Math.max(0, (match.index ?? 0) - 24), match.index ?? 0);
        const after = clause.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 24);
        return !/\b(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt|calories|energy)\s*[:\-]?\s*$/.test(before)
          && !/^\s*(?:of\s+)?(?:protein|carbs?|carbohydrates?|fat|fiber|fibre|sugar|sodium|salt)\b/.test(after);
      })
      .map(match => Number(match[1]) * gramUnitFactor(match[2]!.replace(/\s+/g, ' ')))
      .filter(value => Number.isFinite(value) && value > 0 && value <= 5000);
    const distinctGrams = [...new Set(gramValues.map(value => Math.round(value * 10) / 10))];
    const amounts: Amount[] = [];
    if (packCounts.length) {
      if (!packCounts.every(item => item.value === packCounts[0]!.value)) return { ambiguous: true };
      const count = isEaten
        ? packCounts.reduce((sum, item) => sum + item.value, 0)
        : packCounts[0]!.value;
      amounts.push({ scale: count, count, grams: count * packGrams });
    }
    if (servingCounts.length) {
      if (!servingCounts.every(item => item.value === servingCounts[0]!.value)) return { ambiguous: true };
      const servingCount = isEaten
        ? servingCounts.reduce((sum, item) => sum + item.value, 0)
        : servingCounts[0]!.value;
      if (servingGrams && servingGrams > 0) {
        amounts.push({
          scale: servingCount * servingGrams / packGrams,
          grams: servingCount * servingGrams,
        });
      } else if (!distinctGrams.length) {
        return { ambiguous: true };
      }
    }
    if (bare.length) {
      if (!bare.every(item => item.value === bare[0]!.value)) return { ambiguous: true };
      const scale = isEaten ? bare.reduce((sum, item) => sum + item.value, 0) : bare[0]!.value;
      amounts.push({ scale, count: scale, grams: scale * packGrams });
    }
    if (amounts.length > 1) {
      const first = amounts[0]!.scale;
      if (!amounts.every(amount => Math.abs(amount.scale - first) <= Math.max(0.02, first * 0.02))) {
        return { ambiguous: true };
      }
      amounts.splice(1);
    }
    if (distinctGrams.length) {
      const servingEach = servingCounts.length > 0
        && distinctGrams.some(grams => servingGrams !== undefined
          && Math.abs(grams - servingGrams) <= Math.max(0.6, servingGrams * 0.02));
      const usable = distinctGrams.filter(grams => !(servingEach
        && servingGrams !== undefined
        && Math.abs(grams - servingGrams) <= Math.max(0.6, servingGrams * 0.02)));
      if (amounts.length) {
        const amountGrams = amounts[0]!.grams ?? amounts[0]!.scale * packGrams;
        const other = usable.filter(grams =>
          Math.abs(grams - amountGrams) > Math.max(0.6, amountGrams * 0.02)
          && Math.abs(grams - packGrams) > Math.max(0.6, packGrams * 0.02));
        if (other.length === 1 && other[0]! < packGrams && isEaten) {
          amounts[0] = { scale: other[0]! / packGrams, grams: other[0]! };
        } else if (other.length) {
          return { ambiguous: true };
        }
      } else if (usable.length === 1) {
        amounts.push({ scale: usable[0]! / packGrams, grams: usable[0]! });
      } else if (usable.length > 1) {
        const eatenGrams = usable.filter(grams =>
          Math.abs(grams - packGrams) > Math.max(0.6, packGrams * 0.02));
        if (isEaten && eatenGrams.length === 1) {
          amounts.push({ scale: eatenGrams[0]! / packGrams, grams: eatenGrams[0]! });
        } else {
          return { ambiguous: true };
        }
      }
    }
    if (!amounts.length) continue;
    const amount = amounts[0]!;
    if (!(amount.scale > 0 && amount.scale <= 20)) return { ambiguous: true };
    if (/\b(?:share|hissa|hisse)\b/.test(clause)
      && /\b(?:packs?|packets?|bars?|bottles?|cans?|sachets?|box(?:es)?|tubs?|jars?|cartons?)\s+(?:ka|ki|of)\b/.test(clause)
      && amount.scale > 1) return { ambiguous: true };
    (isEaten ? eaten : neutral).push(amount);
  }
  const values = eaten.length ? eaten : neutral;
  if (!values.length) return null;
  const first = values[0]!.scale;
  if (!values.every(amount => Math.abs(amount.scale - first) <= Math.max(0.02, first * 0.02))) {
    return { ambiguous: true };
  }
  if (!eaten.length) return values[0]!;
  const scale = values.reduce((sum, amount) => sum + amount.scale, 0);
  if (!(scale > 0 && scale <= 20)) return { ambiguous: true };
  const count = values.every(amount => amount.count !== undefined)
    ? Number(values.reduce((sum, amount) => sum + amount.count!, 0).toFixed(2)) : undefined;
  return { scale, ...(count !== undefined ? { count } : {}), grams: scale * packGrams };
}
async function estimateWithOwnKey(input: VoiceMealInput, apiKey: string, signal: AbortSignal): Promise<ScannerEstimate> {
  const transcript = input.text !== undefined ? cleanTranscript(input.text) : await transcribeWithOwnKey(input, apiKey, signal);
  checkVoiceRequest(signal, undefined);
  // Typed input already passed the same local reference check before credential lookup.
  if (input.text === undefined && !input.correction) {
    const reference = referenceVoiceMeal(transcript);
    if (reference) return reference;
  }
  let lastError: unknown;
  let bestTyped: ScannerEstimate | undefined;
  // Packet search runs once for this meal, even when the parse is
  // retried. A second search would bill the user key again for the
  // same pack. The first search result is reused for the same pack
  // and a different pack on retry stays gated without a new search.
  let packetSearchDone = false;
  let packetSearchKey = '';
  let packetSearchResult: ScannerEstimate | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const estimate = await geminiJson([{ text: buildVoiceParsePrompt(transcript, attempt > 0, input.typedMeal === true) }], input.typedMeal ? TYPED_RESPONSE_SCHEMA : RESPONSE_SCHEMA, apiKey, signal);
      if (estimate === null) throw new Error('No meal was understood. Try describing the foods and quantities again.');
      const validated = validateEstimate(estimate, { requireIngredients: true, kind: 'voice' });
      const matched = input.correction ? { ...validated, transcript } : assertVoiceEstimateMatches(transcript, validated);
      if (input.typedMeal) {
        assertFiberSugarKnownOrHonestlyUnknown(matched);
        if (!bestTyped || typedMissingCount(matched) < typedMissingCount(bestTyped)) bestTyped = matched;
        if (!typedMissingCount(matched)) return matched;
        // One bounded retry may supply optional values absent in the first
        // estimate; never merge nutrients from incompatible portion estimates.
        if (attempt === 0) continue;
        return bestTyped;
      }
      if (matched.food_type === 'home_meal') {
        const homeMeal = preserveHomeMealEstimate(matched);
        assertFiberSugarKnownOrHonestlyUnknown(homeMeal);
        return homeMeal;
      }
      const branded = isBrandedPacketEstimate(matched);
      if (!branded && !isMixedPacketEstimate(matched, 'voice')) { assertFiberSugarKnownOrHonestlyUnknown(matched); return matched; }
      const searchKey = `${matched.brand ?? ''} ${matched.food_name} ${matched.product_variant ?? ''}`.toLowerCase().replace(/\s+/g, ' ').trim();
      let enriched: ScannerEstimate;
      if (!packetSearchDone) {
        packetSearchDone = true;
        packetSearchKey = searchKey;
        enriched = await enrichEstimateWithOwnKeyPacketSearch(matched, [], apiKey, signal, 'voice');
        packetSearchResult = enriched;
      } else if (packetSearchResult && packetSearchKey === searchKey) {
        enriched = packetSearchResult;
      } else {
        enriched = gateUnsearchedPacket(matched, 'voice');
      }
      let gated = gateUnsearchedPacket(enriched, 'voice');
      // A mixed component merge already accounts for the amount eaten.
      // Scaling here would multiply the home food by the pack count as well.
      if (!gated.needs_pack_weight && !isMixedPacketEstimate(gated, 'voice')) {
        const packGrams = gated.pack_weight_grams ?? gated.serving_grams;
        const servingGrams = gated.label_serving_grams
          ?? (gated.serving_grams && packGrams && gated.serving_grams < packGrams
            ? gated.serving_grams : undefined);
        const stated = statedPacketCount(transcript, packGrams, servingGrams);
        if (stated && 'ambiguous' in stated) {
          const unknown = { ...gated } as unknown as Record<string, unknown>;
          for (const field of ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g', 'source_name', 'source_url', 'source_confidence', 'quantity', 'serving_grams', 'pack_weight_grams', 'label_serving_grams']) delete unknown[field];
          unknown.needs_pack_weight = true;
          unknown.confidence = gated.confidence === 'high' ? 'medium' : gated.confidence;
          unknown.source_badges = ['unknown'];
          unknown.unknown_nutrients = ['fiber', 'sugar'];
          gated = unknown as unknown as ScannerEstimate;
        } else if (stated && stated.scale !== 1) {
          const scaled = { ...gated } as unknown as Record<string, unknown>;
          for (const field of ['estimated_calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g']) {
            if (typeof scaled[field] === 'number') {
              scaled[field] = field === 'estimated_calories' || field === 'sodium_mg'
                ? Math.round((scaled[field] as number) * stated.scale)
                : Math.round((scaled[field] as number) * stated.scale * 10) / 10;
            }
          }
          const grams = stated.grams ?? (packGrams ? stated.scale * packGrams : undefined);
          if (grams) scaled.serving_grams = Math.round(grams * 10) / 10;
          const roundedCount = stated.count !== undefined ? Number(stated.count.toFixed(2)) : undefined;
          const label = roundedCount !== undefined
            ? `${roundedCount} ${roundedCount === 1 ? 'pack' : 'packs'}`
            : grams ? `${Math.round(grams * 10) / 10} g` : '1 pack';
          // Scale ingredient macros proportionally alongside totals.
          // Keep printed_per_serve_calories untouched because it represents
          // the printed front-of-pack per-serve value used for SKU matching.
          if (Array.isArray(gated.ingredients) && gated.ingredients.length) {
            scaled.ingredients = gated.ingredients.map(item => ({
              ...item,
              quantity: gated.ingredients!.length === 1 ? label : item.quantity,
              estimated_calories: Math.round(item.estimated_calories * stated.scale),
              protein_g: Math.round(item.protein_g * stated.scale * 10) / 10,
              carbs_g: Math.round(item.carbs_g * stated.scale * 10) / 10,
              fat_g: Math.round(item.fat_g * stated.scale * 10) / 10,
              ...(typeof item.fiber_g === 'number' ? { fiber_g: Math.round(item.fiber_g * stated.scale * 10) / 10 } : {}),
              ...(typeof item.sugar_g === 'number' ? { sugar_g: Math.round(item.sugar_g * stated.scale * 10) / 10 } : {}),
            }));
          }
          scaled.quantity = label;
          scaled.serving_description = grams && roundedCount !== undefined
            ? `${label} (${Math.round(grams * 10) / 10} g)` : label;
          gated = scaled as unknown as ScannerEstimate;
        }
      }
      assertFiberSugarKnownOrHonestlyUnknown(gated);
      return { ...gated, transcript };
    } catch (error) {
      lastError = error;
      if (signal.aborted) throw error;
      // A rejected key, empty quota or dead connection will not
      // change on an instant retry, and each retry bills the user
      // again. Show the exact reason at once, like the provider
      // path already does.
      if (isGeminiStopError(error)) { if (bestTyped) return bestTyped; throw error; }
    }
  }
  if (bestTyped && !signal.aborted) return bestTyped;
  throw lastError instanceof Error ? lastError : new Error('No meal was understood. Please record again.');
}

function checkVoiceRequest<T>(signal: AbortSignal | undefined, value: T): T {
  if (signal?.aborted) throw new Error('Voice meal estimation timed out. Please try again.');
  return value;
}

/** Estimates only: the caller must preview and explicitly confirm before logging food. */
export async function estimateVoiceMeal(input: VoiceMealInput, externalSignal?: AbortSignal): Promise<ScannerEstimate> {
  checkVoiceRequest(externalSignal, undefined);
  const normalized = normalizeInput(input);
  if (normalized.text !== undefined && !normalized.correction && !normalized.typedMeal) {
    const reference = referenceVoiceMeal(cleanTranscript(normalized.text));
    if (reference) return reference;
  }
  return runUntilInterrupted(async (signal, check) => {
    const { mode, apiKey, openAiKey, openAiBaseUrl, openAiModel } = await getScannerCredentials();
    check();
    if (mode === 'openai') {
      if (normalized.audioBase64 !== undefined) throw new Error(OPENAI_VOICE_RECORDING_ERROR);
      if (!openAiKey) throw new Error('Add your OpenAI compatible key in Profile to estimate a typed meal.');
      return checkVoiceRequest(signal, await estimateWithOpenAiCompatible(
        normalized,
        { key: openAiKey, baseUrl: openAiBaseUrl, model: openAiModel },
        signal,
      ));
    }
    if (mode === 'byok') {
      if (!apiKey) throw new Error('Add your Google AI Studio key in Profile to estimate a voice meal.');
      return checkVoiceRequest(signal, await estimateWithOwnKey(normalized, apiKey, signal));
    }
    // Server scanner mode goes to the Oracle calorie API, which holds the
    // Gemini key server side and requires the Oakawol email session.
    const data = await oracleScannerRequest('/scanner/voice', { ...normalized }, signal);
    checkVoiceRequest(signal, undefined);
    if (data === null) throw new Error('No meal was understood. Try describing the foods and quantities again.');
    const estimate = validateEstimate(data, { requireIngredients: true, origin: 'server', kind: 'voice' });
    assertFiberSugarKnownOrHonestlyUnknown(estimate);
    const transcript = cleanTranscript(estimate.transcript ?? normalized.text ?? '');
    return normalized.correction ? { ...estimate, transcript } : assertVoiceEstimateMatches(transcript, estimate);
  }, TIMEOUT_MS, externalSignal, 'Voice meal estimation timed out. Please try again.');
}

/** Transcribes only so the user can check and edit the words before parsing. */
export async function transcribeVoiceMeal(input: VoiceMealInput, externalSignal?: AbortSignal): Promise<string> {
  checkVoiceRequest(externalSignal, undefined);
  const normalized = normalizeInput(input);
  if (normalized.audioBase64 === undefined) throw new Error('Record a meal first.');
  return runUntilInterrupted(async (signal, check) => {
    const { mode, apiKey } = await getScannerCredentials();
    check();
    if (mode === 'openai') throw new Error(OPENAI_VOICE_RECORDING_ERROR);
    if (mode === 'byok') {
      if (!apiKey) throw new Error('Add your Google AI Studio key in Profile to transcribe a voice meal.');
      return checkVoiceRequest(signal, await transcribeWithOwnKey(normalized, apiKey, signal));
    }
    const data = await oracleScannerRequest('/scanner/voice', { ...normalized, transcriptOnly: true }, signal);
    checkVoiceRequest(signal, undefined);
    if (!isRecord(data)) throw new Error('No words were understood. Please record again.');
    return cleanTranscript(data.transcript);
  }, TIMEOUT_MS, externalSignal, 'Voice meal estimation timed out. Please try again.');
}
