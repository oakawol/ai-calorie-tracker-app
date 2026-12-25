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
    await vi.waitFor(() => expect(f.recorder.prepareToRecordAsync).toHaveBeenCalledTimes(1));
    current = false;
    f.release();
    expect(await start).toBe(false);
    expect(f.recorder.recordForDuration).not.toHaveBeenCalled();
    expect(f.recorder.stop).toHaveBeenCalledOnce();
    expect(f.restore).toHaveBeenCalledOnce();
    current = true;
    expect(await startCoachDictation(f.recorder, f.enable, f.restore, () => current)).toBe(true);
    expect(f.recorder.recordForDuration).toHaveBeenCalledWith(180);
    await stopCoachDictation(f.recorder, f.restore);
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
    expect(card).toContain('stopCoachDictation(take.recorder,');
    expect(card).toMatch(/const payload = await stop;\s*if \(!payload \|\| generation !== generationRef.current\) return;\s*recordedPayloadRef.current = payload/);
  });
});

describe('Coach private dictation recording cleanup',()=>{
  it('cleans a cancelled preparation after release and stop without starting it',async()=>{
    let release!:()=>void;
    let current=true;
    let prepared=false;
    const prepare=vi.fn(async()=>{await new Promise<void>(resolve=>{release=resolve;});prepared=true;});
    const discardPrepared=vi.fn(async()=>undefined);
    const recorder={
      isRecording:false,getStatus:()=>({canRecord:prepared}),
      prepareToRecordAsync:vi.fn(),recordForDuration:vi.fn(),
      stop:vi.fn(async()=>{prepared=false;}),
    };
    const start=startCoachDictation(recorder,async()=>undefined,async()=>undefined,()=>current,{prepare,discardPrepared});
    await vi.waitFor(()=>expect(prepare).toHaveBeenCalledTimes(1));
    current=false;release();
    expect(await start).toBe(false);
    expect(recorder.recordForDuration).not.toHaveBeenCalled();
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(discardPrepared).toHaveBeenCalledTimes(1);
    expect(recorder.stop.mock.invocationCallOrder[0]!).toBeLessThan(discardPrepared.mock.invocationCallOrder[0]!);
  });
  it('deletes a take after reading, including failure, without discarding its useful payload',async()=>{
    const {consumeCoachDictationAudio}=await import('../shared/coachDictation');
    const discard=vi.fn(async()=>undefined);
    let finish!:(value:string)=>void;
    const reading=consumeCoachDictationAudio('file:///take-a.m4a',()=>new Promise<string>(resolve=>{finish=resolve;}),discard);
    expect(discard).not.toHaveBeenCalled();
    finish('audio data');
    expect(await reading).toBe('audio data');
    expect(discard).toHaveBeenCalledExactlyOnceWith('file:///take-a.m4a');
    await expect(consumeCoachDictationAudio('file:///take-b.m4a',async()=>{throw new Error('read failed');},discard)).rejects.toThrow('read failed');
    expect(discard).toHaveBeenLastCalledWith('file:///take-b.m4a');
  });
});

it('keeps the owned URI if a released native recorder throws when read',async()=>{
  const {readCoachDictationUri}=await import('../shared/coachDictation');
  const recorder={get uri():string{throw new Error('NativeSharedObjectNotFoundException');}};
  expect(readCoachDictationUri(recorder,'file:///owned.m4a')).toBe('file:///owned.m4a');
  expect(readCoachDictationUri(recorder)).toBeNull();
});

describe('voice meal recorded file ownership', () => {
  it('serializes file conversion and deletion with future recorder start and cleans cancelled takes only', () => {
    const card=readFileSync('client/VoiceMealCard.tsx','utf8');
    expect(card).toContain('activeRecordedTakeRef.current = take');
    expect(card).toMatch(/if \(uri && uri !== take.priorUri\) await discardRecordedUri\(uri\)/);
    expect(card).toMatch(/return await audioUriToPayload\(uri\);\s*\} finally \{/);
    expect(card).toContain('if (recordedUri && recordedUri !== take.priorUri) await discardRecordedUri(recordedUri)');
    expect(card).toMatch(/recordedOperationRef.current = stop;\s*const payload = await stop;/);
    expect(card).toContain("URL.revokeObjectURL(uri)");
  });
});
