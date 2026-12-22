import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { startCoachDictation, stopCoachDictation } from '../shared/coachDictation';

describe('Android coach dictation recorder lifecycle', () => {
  function fixture() {
    let prepared = false;
    let recording = false;
    let release: () => void = () => undefined;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const recorder = {
      get isRecording() { return recording; },
      getStatus: () => ({ canRecord: prepared }),
      prepareToRecordAsync: vi.fn(async () => {
        if (prepared) throw new Error('AudioRecorderAlreadyPreparedException');
        await gate;
        prepared = true;
      }),
      recordForDuration: vi.fn(() => { recording = true; }),
      stop: vi.fn(async () => { prepared = false; recording = false; }),
    };
    return { recorder, release, enable: vi.fn(async () => undefined), restore: vi.fn(async () => undefined), pause: () => { recording = false; } };
  }

  it('releases an Android recorder prepared after leaving the coach screen and can start again', async () => {
    const f = fixture();
    let current = true;
    const start = startCoachDictation(f.recorder, f.enable, f.restore, () => current);
    await Promise.resolve();
    expect(f.recorder.prepareToRecordAsync).toHaveBeenCalledTimes(1);
    current = false;
    f.release();
    expect(await start).toBe(false);
    expect(f.recorder.recordForDuration).not.toHaveBeenCalled();
    expect(f.recorder.stop).toHaveBeenCalledOnce();
    expect(f.restore).toHaveBeenCalledOnce();
    current = true;
    expect(await startCoachDictation(f.recorder, f.enable, f.restore, () => current)).toBe(true);
    expect(f.recorder.recordForDuration).toHaveBeenCalledWith(180);
  });

  it('stops a recorder paused by Android backgrounding before restoring audio mode', async () => {
    const f = fixture();
    f.release();
    expect(await startCoachDictation(f.recorder, f.enable, f.restore, () => true)).toBe(true);
    f.pause();
    expect(f.recorder.isRecording).toBe(false);
    expect(f.recorder.getStatus().canRecord).toBe(true);
    await stopCoachDictation(f.recorder, f.restore);
    expect(f.recorder.stop).toHaveBeenCalledOnce();
    expect(f.recorder.stop.mock.invocationCallOrder[0]!).toBeLessThan(f.restore.mock.invocationCallOrder[0]!);
    expect(f.recorder.getStatus().canRecord).toBe(false);
  });
  it('restores playback after a failed native stop without claiming success', async () => {
    const f = fixture();
    f.release();
    await startCoachDictation(f.recorder, f.enable, f.restore, () => true);
    f.recorder.stop.mockRejectedValueOnce(new Error('native stop failed'));
    await expect(stopCoachDictation(f.recorder, f.restore)).rejects.toThrow('native stop failed');
    expect(f.restore).toHaveBeenCalledOnce();
  });
  it('does not transcribe audio when Android stop resolves with a failed native status', async () => {
    const restore = vi.fn(async () => undefined);
    const recorder = {
      isRecording: true,
      getStatus: () => ({ canRecord: true }),
      stop: async () => ({ canRecord: false, isRecording: false, durationMillis: 1200 }),
    };
    await expect(stopCoachDictation(recorder, restore)).rejects.toThrow('Native recording stop failed');
    expect(restore).toHaveBeenCalledOnce();
  });
  it('wires cancellation into screen blur, account change and Android background, and blocks overlapping voice mode', () => {
    const screen = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');
    expect(screen).toContain('dictationGenerationRef.current += 1');
    expect(screen).toContain('generation === dictationGenerationRef.current');
    expect(screen).toContain("state === 'background' && (recordingRef.current || dictationNativeStartingRef.current)");
    expect(screen.match(/cancelDictation\(\);/g)?.length).toBeGreaterThanOrEqual(3);
    expect(screen).toContain('await startCoachDictation(');
    expect(screen).toContain('await stopCoachDictation(');
    expect(screen).toContain('recordingRef.current || dictationBusyRef.current || dictationCleanupRef.current');
  });
  it('serializes voice meal recorded fallback reset before retry and discards stale conversion', () => {
    const card = readFileSync('client/VoiceMealCard.tsx', 'utf8');
    expect(card).toContain('recordedOperationRef.current = cleanup');
    expect(card).toContain('recordedOperationRef.current = start');
    expect(card).toContain('recordedOperationRef.current = stop');
    expect(card).toContain('await recordedOperationRef.current.catch');
    expect(card).toContain('startCoachDictation(recorder,');
    expect(card).toContain('stopCoachDictation(recorderRef.current,');
    expect(card).toMatch(/const payload = await audioUriToPayload\(recorder.uri\);\s*if \(generation !== generationRef.current\) return;\s*recordedPayloadRef.current = payload/);
  });
});
