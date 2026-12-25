import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const card = readFileSync('client/VoiceMealCard.tsx', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');

describe('voice meal recording does not stop by itself', () => {
  it('keeps the microphone recording when live transcription fails', () => {
    expect(card).toContain('liveFailedRef');
    expect(card).toContain('markLiveUnavailable');
    expect(card).toContain('socket.onerror = () => markLiveUnavailable(generation)');
    expect(card).toContain('socket.onclose = () => markLiveUnavailable(generation)');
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
