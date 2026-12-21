export const TRANSCRIBE_LIVE_MODEL = 'gemini-transcribe-live-1';
export const TRANSCRIBE_RECORDED_MODEL = 'gemini-transcribe-1';
export const TRANSCRIBE_CUSTOM_VOCABULARY = [
  'paneer', 'banana', 'kela', 'roti', 'chapati', 'dal', 'chawal', 'sabzi',
  'paratha', 'dosa', 'idli', 'biryani', 'khichdi', 'poha', 'upma', 'katori',
  'thoda sa', 'aadha', 'ek', 'do', 'teen', 'char', 'chaar', 'paanch',
  'gram', 'gm', 'millilitre', 'ml', 'tablespoon', 'teaspoon', 'handful',
  'chia seeds', 'oats', 'milk', 'doodh', 'curd', 'dahi', 'egg', 'anda',
  'chicken', 'rajma', 'chole', 'samosa', 'pakoda', 'chai', 'coffee',
] as const;

function cleanWords(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 2000);
}

export function appendFinalTranscript(current: string, fragment: string): string {
  const base = cleanWords(current);
  const next = cleanWords(fragment);
  if (!next) return base;
  if (!base) return next;
  const baseLower = base.toLowerCase();
  const nextLower = next.toLowerCase();
  if (nextLower.startsWith(baseLower)) return next;
  if (baseLower.endsWith(nextLower)) return base;
  const baseWords = base.split(' ');
  const nextWords = next.split(' ');
  const maxOverlap = Math.min(baseWords.length, nextWords.length);
  for (let overlap = maxOverlap; overlap > 0; overlap -= 1) {
    const left = baseWords.slice(-overlap).join(' ').toLowerCase();
    const right = nextWords.slice(0, overlap).join(' ').toLowerCase();
    if (left === right) return cleanWords(`${base} ${nextWords.slice(overlap).join(' ')}`);
  }
  return cleanWords(`${base} ${next}`);
}

export function liveTranscriptText(finalText: string, interimText: string): string {
  const finalClean = cleanWords(finalText);
  const interimClean = cleanWords(interimText);
  if (!interimClean) return finalClean;
  if (!finalClean) return interimClean;
  if (interimClean.toLowerCase().startsWith(finalClean.toLowerCase())) return interimClean;
  if (finalClean.toLowerCase().endsWith(interimClean.toLowerCase())) return finalClean;
  return appendFinalTranscript(finalClean, interimClean);
}

export function formatVoiceTimer(seconds: number): string {
  const safe = Math.max(0, Math.min(180, Math.floor(seconds) || 0));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

export function pcm16WaveformLevel(bytes: Uint8Array): number {
  const samples = Math.floor(bytes.length / 2);
  if (!samples) return 0;
  let sum = 0;
  const step = Math.max(1, Math.floor(samples / 240));
  let counted = 0;
  for (let index = 0; index < samples; index += step) {
    const offset = index * 2;
    let sample = bytes[offset]! | (bytes[offset + 1]! << 8);
    if (sample >= 32768) sample -= 65536;
    const normalized = sample / 32768;
    sum += normalized * normalized;
    counted += 1;
  }
  return Math.max(0, Math.min(1, Math.sqrt(sum / Math.max(1, counted)) * 3.2));
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index]!;
    const b = bytes[index + 1];
    const c = bytes[index + 2];
    out += BASE64[a >> 2];
    out += BASE64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? '=' : BASE64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? '=' : BASE64[c & 63];
  }
  return out;
}

export function pcm16ChunksToWavBase64(chunks: Uint8Array[], sampleRate = 16000): string {
  const pcmBytes = chunks.reduce((sum, chunk) => sum + Math.floor(chunk.length / 2) * 2, 0);
  if (!pcmBytes) throw new Error('No recording is available. Please record your meal again.');
  const wav = new Uint8Array(44 + pcmBytes);
  const view = new DataView(wav.buffer);
  const writeText = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) wav[offset + index] = text.charCodeAt(index);
  };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, pcmBytes, true);
  let offset = 44;
  for (const chunk of chunks) {
    const usable = Math.floor(chunk.length / 2) * 2;
    wav.set(chunk.subarray(0, usable), offset);
    offset += usable;
  }
  return bytesToBase64(wav);
}

export const LIVE_SEND_BUFFER_CAP_BYTES = 16000 * 2 * 30;
export const LIVE_SOCKET_BUFFER_CAP_BYTES = 262144;

/**
 * Live audio must never lose the middle. When the unsent buffer or the
 * socket buffer grows too large, live transcription stops and the full
 * recorded audio is transcribed instead.
 */
export function liveSendBufferAction(input: {
  bufferedBytes: number;
  chunkBytes: number;
  socketBufferedBytes?: number;
}): 'buffer' | 'fallback' {
  if (input.bufferedBytes + input.chunkBytes > LIVE_SEND_BUFFER_CAP_BYTES) return 'fallback';
  if ((input.socketBufferedBytes ?? 0) > LIVE_SOCKET_BUFFER_CAP_BYTES) return 'fallback';
  return 'buffer';
}
