import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  appendFinalTranscript, formatVoiceTimer, liveTranscriptText,
  pcm16ChunksToWavBase64, pcm16WaveformLevel,
} from '../shared/transcribeLive';

describe('Gemini Transcribe Live voice logging', () => {
  it('shows interim words and merges final words without duplicates', () => {
    expect(liveTranscriptText('', '100gm')).toBe('100gm');
    expect(liveTranscriptText('100gm paneer', 'and 3 banana')).toBe('100gm paneer and 3 banana');
    expect(liveTranscriptText('100gm paneer', '100gm paneer and 3 banana')).toBe('100gm paneer and 3 banana');
    expect(appendFinalTranscript('100gm paneer', 'paneer and 3 banana')).toBe('100gm paneer and 3 banana');
    expect(appendFinalTranscript('100gm paneer and 3 banana', '100gm paneer and 3 banana')).toBe('100gm paneer and 3 banana');
  });

  it('keeps the same PCM audio as a WAV for recorded fallback', () => {
    const pcm = new Uint8Array([0, 0, 255, 127, 0, 128, 100, 0]);
    const wav = Buffer.from(pcm16ChunksToWavBase64([pcm], 16000), 'base64');
    expect(wav.subarray(0, 4).toString()).toBe('RIFF');
    expect(wav.subarray(8, 12).toString()).toBe('WAVE');
    expect(wav.readUInt32LE(24)).toBe(16000);
    expect(wav.readUInt32LE(40)).toBe(pcm.length);
    expect([...wav.subarray(44)]).toEqual([...pcm]);
    expect(pcm16WaveformLevel(new Uint8Array(3200))).toBe(0);
    expect(pcm16WaveformLevel(pcm)).toBeGreaterThan(0.5);
    expect(formatVoiceTimer(3)).toBe('0:03');
    expect(formatVoiceTimer(90)).toBe('1:30');
    expect(formatVoiceTimer(180)).toBe('3:00');
  });

  it('keeps the approved voice stages and privacy copy in the app', () => {
    const card = readFileSync('client/VoiceMealCard.tsx', 'utf8');
    for (const text of [
      'Log food by voice', 'Hindi · English', 'Starting recording…', 'Recording · Listening… words appear live', 'Recording confirmed. Tap Stop when you finish speaking.', 'Analyzing recording…', 'Nothing is logged until you confirm the words and ingredients.', 'Try again', 'Open Settings', 'onPressIn',
      'What you said', 'Gemini Transcribe Live writes the words.',
      'GPT-6 Luna then finds food and quantity. Branded items are searched on Exa.', '✕  Cancel', '■  Stop',
      'What AI heard', 'Edit transcript', 'Re-record', 'Use this',
      'IngredientBreakdown',
      'Breakfast', 'Lunch', 'Snacks', 'Dinner', '+ Add to',
      'Live transcription paused', 'No need to speak again.',
      'Voice logging needs internet.', 'Nothing fake is added.',
      '/scanner/voice/live/socket',
      'pcm16ChunksToWavBase64', 'transcribeVoiceMeal',
    ]) expect(card).toContain(text);
    const breakdown = readFileSync('client/IngredientBreakdown.tsx', 'utf8');
    expect(breakdown).toContain('Check ingredients');
    expect(breakdown).toContain('✓ Totals and macro math checked');
    const settings = readFileSync('client/screens/SettingsScreen.tsx', 'utf8');
    expect(settings).toContain('Gemini Transcribe Live 1');
    expect(settings).toContain('Gemini Transcribe 1');
    expect(settings).toContain('Typed food logging and voice food logging use GPT-6 Luna to find each food and quantity');
    expect(settings).toContain('Free tier content may be used by Google to improve products.');
    expect(settings).toContain('Raw voice is not stored by Oakawol.');
  });

  it('keeps the server chain live first and recorded second', () => {
    const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
    const voice = readFileSync('server/calorie-api/coach-voice.mjs', 'utf8');
    expect(voice).toContain("gemini-transcribe-live-1");
    expect(voice).toContain("gemini-transcribe-1");
    expect(voice).toContain("responseModalities: ['TEXT']");
    expect(voice).toContain('interimInputTranscription');
    expect(server).toContain("'/scanner/voice/live/socket'");
    expect(server).toContain('geminiTranscribeRecorded');
    expect(server).toContain('vercelTextEstimate(voiceParsePrompt(transcript, false), { kind: \'voice\', userText: transcript })');
    expect(server).toContain('pollinationsTextEstimate(voiceParsePrompt(transcript, false), { kind: \'voice\', userText: transcript })');
    expect(server).toContain('enrichVoiceEstimate');
    expect(server).toContain('geminiEstimate([{ text: voiceParsePrompt(transcript, false) }]');
    const health = readFileSync('server/calorie-api/server-round21.mjs', 'utf8');
    expect(health).toContain('voiceLoggingLiveModel');
    expect(health).toContain('voiceLoggingFallbackModel');
  });
});
