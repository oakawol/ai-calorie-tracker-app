import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

export const GEMINI_LIVE_MODEL = process.env.GEMINI_LIVE_MODEL || 'gemini-4-live';
export const GEMINI_LIVE_FALLBACK_MODEL = process.env.GEMINI_LIVE_FALLBACK_MODEL || 'gemini-3.8-live';
export const GEMINI_TRANSCRIBE_LIVE_MODEL = process.env.GEMINI_TRANSCRIBE_LIVE_MODEL || 'gemini-transcribe-live-1';
export const GEMINI_TRANSCRIBE_MODEL = process.env.GEMINI_TRANSCRIBE_MODEL || 'gemini-transcribe-1';
export const TRANSCRIBE_CUSTOM_VOCABULARY = [
  'paneer', 'banana', 'kela', 'roti', 'chapati', 'dal', 'chawal', 'sabzi',
  'paratha', 'dosa', 'idli', 'biryani', 'khichdi', 'poha', 'upma', 'katori',
  'thoda sa', 'aadha', 'ek', 'do', 'teen', 'char', 'chaar', 'paanch',
  'gram', 'gm', 'millilitre', 'ml', 'tablespoon', 'teaspoon', 'handful',
  'chia seeds', 'oats', 'milk', 'doodh', 'curd', 'dahi', 'egg', 'anda',
  'chicken', 'rajma', 'chole', 'samosa', 'pakoda', 'chai', 'coffee',
];

export function resamplePcm16(input, fromRate = 24000, toRate = 16000) {
  const samples = Math.floor(input.length / 2);
  if (!samples || fromRate === toRate) return Buffer.from(input.subarray(0, samples * 2));
  const outSamples = Math.max(1, Math.floor(samples * toRate / fromRate));
  const out = Buffer.alloc(outSamples * 2);
  for (let i = 0; i < outSamples; i += 1) {
    const pos = i * fromRate / toRate;
    const left = Math.min(samples - 1, Math.floor(pos));
    const right = Math.min(samples - 1, left + 1);
    const mix = pos - left;
    const value = Math.round(input.readInt16LE(left * 2) * (1 - mix) + input.readInt16LE(right * 2) * mix);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, value)), i * 2);
  }
  return out;
}

export function cleanVoiceText(value, max = 4000) {
  return typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, max) : '';
}


const JOINED_CAPTION_WORDS = {
  greatto: 'great to', thankyou: 'thank you', howcan: 'how can', youcan: 'you can',
  wecan: 'we can', letus: 'let us', yourremaining: 'your remaining',
  remainingprotein: 'remaining protein', toreach: 'to reach', reachyour: 'reach your',
  youcould: 'you could', couldadd: 'could add', additems: 'add items',
  itemslike: 'items like', proteintoday: 'protein today', todaytowards: 'today towards',
  towardyour: 'toward your', towardsyour: 'towards your', gramgoal: 'gram goal',
  gramstoday: 'grams today', readyto: 'ready to', chatabout: 'chat about',
  stepsfor: 'steps for', hellobrother: 'hello brother',
};
const CAPTION_COMMON_WORDS = new Set([
  'a', 'add', 'already', 'am', 'and', 'are', 'at', 'banana', 'breakfast', 'can', 'could',
  'dal', 'dinner', 'eat', 'fiber', 'for', 'goal', 'gram', 'grams', 'greek', 'had', 'have',
  'i', 'in', 'is', 'item', 'items', 'like', 'lunch', 'meal', 'meals', 'moong', 'of', 'or',
  'paneer', 'protein', 'reach', 'ready', 'remaining', 'snack', 'snacks', 'sugar', 'target', 'the',
  'to', 'today', 'toward', 'towards', 'want', 'water', 'with', 'yogurt', 'you', 'your',
]);
function splitJoinedCaptionWord(word) {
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
export function normalizeVoiceCaption(value) {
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
export function appendVoiceCaption(current, fragment) {
  const left = String(current || '');
  const right = String(fragment || '');
  const needsSpace = Boolean(left && right && !/\s$/.test(left) && !/^\s/.test(right) && (
    /[.!?,:;]$/.test(left)
    || (/[\p{L}\p{N}]$/u.test(left) && /^[A-Z0-9]/u.test(right))
    || (/\d$/.test(left) && /^[\p{L}]/u.test(right))
    || (/[\p{L}]$/u.test(left) && /^\d/u.test(right))
  ));
  return normalizeVoiceCaption(`${left}${needsSpace ? ' ' : ''}${right}`);
}
export function mergeVoiceTranscript(existing, next) {
  const left = normalizeVoiceCaption(existing);
  const right = normalizeVoiceCaption(next);
  if (!left) return right;
  if (!right || left === right || left.toLowerCase().includes(right.toLowerCase())) return left;
  if (right.toLowerCase().includes(left.toLowerCase())) return right;
  return appendVoiceCaption(left, right);
}
function captionTokens(value) {
  return normalizeVoiceCaption(value).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
}
export function isEchoTranscript(userText, assistantText) {
  const user = captionTokens(userText);
  const assistant = captionTokens(assistantText);
  if (user.length < 2 || assistant.length < 2) return false;
  if (assistant.join(' ').includes(user.join(' '))) return true;
  const assistantSet = new Set(assistant);
  const overlap = user.filter(word => assistantSet.has(word)).length;
  return overlap >= 2 && overlap / user.length >= 0.66;
}
export function pcm16Level(buffer) {
  const samples = Math.floor(buffer.length / 2);
  if (!samples) return { rms: 0, peak: 0 };
  let sum = 0;
  let peak = 0;
  for (let index = 0; index < samples; index += 1) {
    const value = buffer.readInt16LE(index * 2) / 32768;
    sum += value * value;
    peak = Math.max(peak, Math.abs(value));
  }
  return { rms: Math.sqrt(sum / samples), peak };
}
export function isStrongInterruptLevel(level) {
  return level.rms >= 0.16 && level.peak >= 0.42;
}
export function isNormalVoiceLevel(level) {
  return level.rms >= 0.025 && level.peak >= 0.09;
}
function pcm16Samples(buffer) {
  const samples = Math.floor(buffer.length / 2);
  const out = new Float32Array(samples);
  for (let index = 0; index < samples; index += 1) out[index] = buffer.readInt16LE(index * 2) / 32768;
  return out;
}
// Subtract only microphone audio explained by the known AI speaker reference.
// Any normal user words stay in the residual. No wake word is used.
export function subtractEchoReference(mic, reference) {
  const micSamples = pcm16Samples(mic);
  const referenceSamples = pcm16Samples(reference);
  const originalLevel = pcm16Level(mic);
  if (micSamples.length < 160 || referenceSamples.length < micSamples.length || originalLevel.rms < 0.004) {
    return { buffer: mic, echoRemoved: false, correlation: 0, residualLevel: originalLevel };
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
    return { buffer: mic, echoRemoved: false, correlation, residualLevel: originalLevel };
  }
  const out = Buffer.alloc(micSamples.length * 2);
  let residualEnergy = 0;
  let residualPeak = 0;
  for (let index = 0; index < micSamples.length; index += 1) {
    const residual = Math.max(-1, Math.min(1,
      (micSamples[index] ?? 0) - bestGain * (referenceSamples[bestOffset + index] ?? 0)));
    residualEnergy += residual * residual;
    residualPeak = Math.max(residualPeak, Math.abs(residual));
    out.writeInt16LE(Math.round(residual * 32767), index * 2);
  }
  return {
    buffer: out,
    echoRemoved: true,
    correlation,
    residualLevel: { rms: Math.sqrt(residualEnergy / micSamples.length), peak: residualPeak },
  };
}

export function buildGeminiLiveSetup({ model = GEMINI_LIVE_MODEL, systemInstruction, voiceName = 'Aoede', language = 'auto' } = {}) {
  const voices = new Set(['Aoede', 'Kore', 'Puck', 'Charon', 'Fenrir']);
  const languageCode = language === 'hindi' ? 'hi-IN' : language === 'english' ? 'en-IN' : undefined;
  return {
    setup: {
      model: model.startsWith('models/') ? model : `models/${model}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: voices.has(voiceName) ? voiceName : 'Aoede' } },
          ...(languageCode ? { languageCode } : {}),
        },
      },
      systemInstruction: { parts: [{ text: String(systemInstruction || '').slice(0, 12000) }] },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      realtimeInputConfig: {
        automaticActivityDetection: {
          disabled: false,
          startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
          endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
          prefixPaddingMs: 120,
          silenceDurationMs: 650,
        },
      },
      contextWindowCompression: { slidingWindow: {} },
      sessionResumption: {},
    },
  };
}

export function buildGeminiTranscribeLiveSetup({ model = GEMINI_TRANSCRIBE_LIVE_MODEL } = {}) {
  return {
    setup: {
      model: model.startsWith('models/') ? model : `models/${model}`,
      generationConfig: { responseModalities: ['TEXT'] },
      inputAudioTranscription: {
        languageCodes: ['hi-IN', 'en-IN'],
        customVocabulary: [...TRANSCRIBE_CUSTOM_VOCABULARY],
        mode: 'VERBATIM',
      },
      realtimeInputConfig: {
        automaticActivityDetection: {
          disabled: false,
          startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
          endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
          prefixPaddingMs: 120,
          silenceDurationMs: 650,
        },
      },
      sessionResumption: {},
    },
  };
}

export function geminiLiveErrorCode(value) {
  const seen = new Set();
  const parts = [];
  const visit = entry => {
    if (entry === null || entry === undefined || seen.has(entry)) return;
    if (typeof entry === 'object') {
      seen.add(entry);
      for (const key of ['error', 'status', 'code', 'message', 'reason', 'details']) visit(entry[key]);
      return;
    }
    parts.push(String(entry));
  };
  visit(value);
  const text = parts.join(' ').toLowerCase();
  return /\b429\b|resource[_\s]?exhausted|quota|rate[_\s]?limit|too many requests/.test(text)
    ? 'quota'
    : 'upstream';
}

export function normalizeGeminiLiveEvent(payload) {
  const events = [];
  if (!payload || typeof payload !== 'object') return events;
  if (payload.error) events.push({ type: 'error', code: geminiLiveErrorCode(payload.error) });
  if (payload.setupComplete) events.push({ type: 'setup_complete' });
  if (payload.goAway) events.push({ type: 'go_away', timeLeft: payload.goAway.timeLeft || null });
  if (payload.sessionResumptionUpdate?.newHandle) {
    events.push({ type: 'resumption', handle: payload.sessionResumptionUpdate.newHandle });
  }
  const content = payload.serverContent;
  if (!content || typeof content !== 'object') return events;
  if (content.interimInputTranscription?.text) {
    events.push({
      type: 'interim_transcript',
      text: String(content.interimInputTranscription.text),
      languageCode: content.interimInputTranscription.languageCode || null,
    });
  }
  if (content.inputTranscription?.text) {
    events.push({
      type: 'caption', role: 'user', text: String(content.inputTranscription.text),
      final: content.inputTranscription.finished === true,
      languageCode: content.inputTranscription.languageCode || null,
      startOffset: content.inputTranscription.startOffset || null,
      endOffset: content.inputTranscription.endOffset || null,
    });
  }
  if (content.outputTranscription?.text) {
    events.push({
      type: 'caption', role: 'assistant', text: String(content.outputTranscription.text),
      final: content.outputTranscription.finished === true,
    });
  }
  const parts = content.modelTurn?.parts;
  if (Array.isArray(parts)) {
    for (const part of parts) {
      const data = part?.inlineData?.data;
      const mimeType = String(part?.inlineData?.mimeType || '');
      if (typeof data === 'string' && data && (!mimeType || mimeType.startsWith('audio/'))) {
        events.push({ type: 'audio', data });
      } else if (typeof part?.text === 'string' && part.text) {
        events.push({ type: 'caption', role: 'assistant', text: part.text, final: false });
      }
    }
  }
  if (content.interrupted) events.push({ type: 'interrupted' });
  if (content.generationComplete) events.push({ type: 'generation_complete' });
  if (content.turnComplete) events.push({ type: 'turn_complete' });
  return events;
}

function encodeClientFrame(opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload));
  const mask = crypto.randomBytes(4);
  let header;
  if (data.length < 126) {
    header = Buffer.alloc(2);
    header[1] = 0x80 | data.length;
  } else if (data.length < 65536) {
    header = Buffer.alloc(4);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(data.length), 2);
  }
  header[0] = 0x80 | opcode;
  const masked = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 1) masked[i] = data[i] ^ mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}

// Small dependency free WebSocket client for the Gemini Live upstream.
// The API key is added only inside this server process and is never logged.
export class GeminiLiveSocket {
  constructor({ apiKey, model = GEMINI_LIVE_MODEL, url = process.env.GEMINI_LIVE_WS_URL || '', onEvent, onClose, onError }) {
    this.apiKey = apiKey;
    this.model = model;
    this.customUrl = url;
    this.onEvent = onEvent;
    this.onClose = onClose;
    this.onError = onError;
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = 0;
    this.open = false;
    this.closed = false;
    this.failed = false;
  }

  connect() {
    const fallback = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
    const target = new URL(this.customUrl || fallback);
    if (!this.customUrl && this.apiKey) target.searchParams.set('key', this.apiKey);
    const secure = target.protocol === 'wss:' || target.protocol === 'https:';
    const port = Number(target.port || (secure ? 443 : 80));
    const key = crypto.randomBytes(16).toString('base64');
    const pathWithQuery = `${target.pathname}${target.search}`;
    const request = [
      `GET ${pathWithQuery} HTTP/1.1`,
      `Host: ${target.host}`,
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Key: ${key}`,
      'Sec-WebSocket-Version: 13',
      '',
      '',
    ].join('\r\n');
    let handshake = Buffer.alloc(0);
    let upgraded = false;
    const socket = secure
      ? tls.connect({ host: target.hostname, port, servername: target.hostname })
      : net.connect({ host: target.hostname, port });
    this.socket = socket;
    socket.setNoDelay(true);
    const connectTimer = setTimeout(() => {
      this.fail(new Error('Gemini Live connection timed out'));
      socket.destroy();
    }, 15000);
    socket.on(secure ? 'secureConnect' : 'connect', () => socket.write(request));
    socket.on('data', chunk => {
      if (!upgraded) {
        handshake = Buffer.concat([handshake, chunk]);
        const split = handshake.indexOf('\r\n\r\n');
        if (split < 0) {
          if (handshake.length > 16384) socket.destroy();
          return;
        }
        const head = handshake.subarray(0, split).toString('latin1');
        if (!/^HTTP\/1\.1 101\b/.test(head)) {
          clearTimeout(connectTimer);
          const status = Number(head.match(/^HTTP\/1\.1\s+(\d+)/)?.[1] || 0);
          const body = handshake.subarray(split + 4).toString('utf8').slice(0, 4096);
          const error = new Error('Gemini Live connection was rejected');
          error.status = status;
          error.code = geminiLiveErrorCode({ status, message: body });
          this.fail(error);
          socket.destroy();
          return;
        }
        upgraded = true;
        this.open = true;
        clearTimeout(connectTimer);
        const rest = handshake.subarray(split + 4);
        if (rest.length) this.readFrames(rest);
        this.onEvent?.({ type: 'socket_open' });
        return;
      }
      this.readFrames(chunk);
    });
    socket.on('error', cause => {
      clearTimeout(connectTimer);
      const error = new Error('Gemini Live connection failed');
      error.code = geminiLiveErrorCode(cause);
      this.fail(error);
    });
    socket.on('close', () => {
      clearTimeout(connectTimer);
      this.open = false;
      if (!this.closed) {
        this.closed = true;
        this.onClose?.();
      }
    });
  }

  fail(error) {
    if (this.closed || this.failed) return;
    this.failed = true;
    if (!error.code) error.code = geminiLiveErrorCode(error);
    this.onError?.(error);
  }

  readFrames(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      if (this.buffer.length < 2) return;
      const fin = (this.buffer[0] & 0x80) !== 0;
      const opcode = this.buffer[0] & 0x0f;
      const masked = (this.buffer[1] & 0x80) !== 0;
      let length = this.buffer[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        const bigLength = this.buffer.readBigUInt64BE(2);
        if (bigLength > BigInt(4 * 1024 * 1024)) { this.socket?.destroy(); return; }
        length = Number(bigLength);
        offset = 10;
      }
      if (length > 4 * 1024 * 1024) { this.socket?.destroy(); return; }
      const maskLength = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLength + length) return;
      const mask = masked ? this.buffer.subarray(offset, offset + 4) : null;
      const payload = Buffer.from(this.buffer.subarray(offset + maskLength, offset + maskLength + length));
      this.buffer = this.buffer.subarray(offset + maskLength + length);
      if (mask) for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
      if (opcode === 0x8) {
        const status = payload.length >= 2 ? payload.readUInt16BE(0) : 0;
        const reason = payload.length > 2 ? payload.subarray(2).toString('utf8').slice(0, 512) : '';
        const wasClosed = this.closed;
        this.closed = true;
        this.open = false;
        try { this.socket?.end(); } catch { /* already gone */ }
        if (!wasClosed) {
          const error = new Error('Gemini Live connection closed');
          error.status = status;
          error.remoteClose = true;
          error.code = geminiLiveErrorCode({ status, message: reason });
          this.failed = true;
          this.onError?.(error);
        }
        return;
      }
      if (opcode === 0x9) { this.sendFrame(0x0a, payload); continue; }
      if (opcode === 0x0a) continue;
      if (opcode !== 0x0) {
        this.fragmentOpcode = opcode;
        this.fragments = [payload];
      } else {
        this.fragments.push(payload);
      }
      if (!fin) continue;
      const full = Buffer.concat(this.fragments);
      const fullOpcode = this.fragmentOpcode;
      this.fragments = [];
      this.fragmentOpcode = 0;
      if (fullOpcode !== 0x1 && fullOpcode !== 0x2) continue;
      try {
        const payloadJson = JSON.parse(full.toString('utf8'));
        for (const event of normalizeGeminiLiveEvent(payloadJson)) this.onEvent?.(event);
      } catch {
        this.fail(new Error('Gemini Live sent an unreadable message'));
      }
    }
  }

  sendFrame(opcode, payload) {
    if (!this.socket || this.socket.destroyed || !this.socket.writable) return false;
    try {
      this.socket.write(encodeClientFrame(opcode, payload));
      return true;
    } catch {
      return false;
    }
  }

  sendJson(payload) {
    return this.sendFrame(0x1, JSON.stringify(payload));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    try { this.sendFrame(0x8, Buffer.alloc(0)); } catch { /* already gone */ }
    try { this.socket?.end(); } catch { /* already gone */ }
    setTimeout(() => { try { this.socket?.destroy(); } catch { /* already gone */ } }, 250).unref?.();
    this.onClose?.();
  }
}
