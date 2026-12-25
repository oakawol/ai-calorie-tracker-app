import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const card = readFileSync('client/VoiceMealCard.tsx', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');

describe('voice meal recording does not stop by itself', () => {
  it('keeps the microphone recording when live transcription fails', () => {
    expect(card).toContain('liveFailedRef');
    expect(card).toContain('markLiveUnavailable');
    expect(card).toContain('socket.onerror = () => { if (socketRef.current === socket) markLiveUnavailable(generation); }');
    expect(card).toContain('socket.onclose = () => { if (socketRef.current === socket) markLiveUnavailable(generation); }');
    expect(card).toContain("if (type === 'error') markLiveUnavailable(generation)");
    expect(card).not.toContain('finishLive(generation, true)');
  });

  it('transcribes the recorded audio on Stop after a live failure', () => {
    expect(card).toContain('if (liveMode && liveFailedRef.current)');
    expect(card).toContain('await transcribeRecorded(generation)');
  });

  it('does not reset for the permission dialog inactive state', () => {
    expect(card).toContain("value === 'background' && (stage === 'listening' || startRunRef.current !== null || rerecordTimerRef.current !== null)");
    expect(card).not.toContain("value !== 'active' && stage === 'listening'");
  });

  it('replaces a stale live socket instead of rejecting the new recording', () => {
    expect(server).toContain('previousLiveSocket');
    expect(server).not.toContain("finish('already_active'");
    expect(server).toContain('185000');
  });
});

describe('voice meal generation cancellation', () => {
  it('aborts pending voice requests on reset, unmount and new recording', () => {
    expect(card).toContain('voiceRequestRef.current?.abort()');
    expect(card.match(/cancelVoiceRequest\(\);/g)).toHaveLength(3);
    expect(card).toContain('transcribeVoiceMeal(payload, request.signal)');
    expect(card).toContain('estimateVoiceMeal({ text, correction: editedRef.current }, request.signal)');
  });
  it('keeps a stale completion from unlocking the new generation or initiating duplicate retry', () => {
    expect(card).toContain('if (voiceRequestRef.current === request) voiceRequestRef.current = null;');
    expect(card).toMatch(/if \(generation === generationRef.current\) \{\s+setBusy\(false\);\s+fallbackStartedRef.current = false;/);
    expect(card).toMatch(/if \(generation === generationRef.current\) \{\s+parseBusyRef.current = false;\s+setBusy\(false\);/);
    expect(card).toContain('if (voiceRequestRef.current || parseBusyRef.current || fallbackStartedRef.current) return;');
  });
});

describe('voice meal live transport ownership', () => {
  it('registers native listeners individually and cleans partial registration failures', () => {
    expect(card).toContain('registerCoachVoiceListener<{ data: unknown }>(captureCurrent');
    expect(card).toContain('sub => subscriptionsRef.current.push(sub)');
    expect(card).toMatch(/if \(!captureCurrent\(\)\) return true;\s+if \(native.toggleRecording\(true\)/);
    expect(card).toContain('if (liveCaptureRef.current === capture) stopNative();');
  });
  it('ignores old and malformed socket frames and does not throw when sending audio fails', () => {
    expect(card).toContain('generation !== generationRef.current || socketRef.current !== socket');
    expect(card).toContain("!parsed || typeof parsed !== 'object' || Array.isArray(parsed)");
    expect(card).toMatch(/try \{ socket.send\(JSON.stringify\(\{ type: 'audio'/);
    expect(card).toMatch(/flushMic\(\);\s+if \(liveFailedRef.current\) \{\s+stopNative\(\);\s+await transcribeRecorded\(generation\);/);
  });
});
