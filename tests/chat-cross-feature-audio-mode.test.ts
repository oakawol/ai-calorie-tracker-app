import { expect, it, vi } from 'vitest';
import { chatVoiceMode } from '../shared/voicePlaybackRate';
import { startCoachDictation, stopCoachDictation } from '../shared/coachDictation';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>(r => { resolve = r; });
  return { promise, resolve };
};

function nativeFixture() {
  let recording = false;
  let prepared = false;
  const recorder = {
    get isRecording() { return recording; },
    getStatus: () => ({ canRecord: prepared }),
    prepareToRecordAsync: vi.fn(async () => { prepared = true; }),
    recordForDuration: vi.fn(() => { recording = true; }),
    stop: vi.fn(async () => { recording = false; prepared = false; }),
  };
  const enable = vi.fn(async () => undefined);
  const restore = vi.fn(async () => { recording = false; });
  return { recorder, enable, restore };
}

it('Coach capture waits for an issued Social playback mode before enabling the native mic', async () => {
  const f = nativeFixture(), oldMode = deferred(), entered = deferred();
  const epoch = chatVoiceMode.epoch();
  const playback = chatVoiceMode.configurePlayback(epoch, () => { entered.resolve(); return oldMode.promise; });
  await entered.promise;
  const start = startCoachDictation(f.recorder, f.enable, f.restore, () => true);
  try {
    expect(f.enable).not.toHaveBeenCalled();
    expect(chatVoiceMode.canPlayback(epoch)).toBe(false);
    expect(await chatVoiceMode.configurePlayback(epoch, vi.fn())).toBe(false);
    oldMode.resolve();
    expect(await playback).toBe(false);
    expect(await start).toBe(true);
    expect(f.recorder.isRecording).toBe(true);
    expect(await chatVoiceMode.configurePlayback(chatVoiceMode.epoch(), f.restore)).toBe(false);
    expect(f.recorder.isRecording).toBe(true);
  } finally {
    oldMode.resolve();
    await start.catch(() => false);
    await stopCoachDictation(f.recorder, f.restore);
  }
});

it('a delayed Coach stop and native mode restore keep Social acquisition blocked until both settle', async () => {
  const f = nativeFixture(), stopGate = deferred(), restoreGate = deferred();
  const nativeStop = f.recorder.stop.bind(f.recorder);
  f.recorder.stop.mockImplementationOnce(async () => { await stopGate.promise; await nativeStop(); });
  f.restore.mockImplementationOnce(async () => { await restoreGate.promise; });
  expect(await startCoachDictation(f.recorder, f.enable, f.restore, () => true)).toBe(true);
  const stop = stopCoachDictation(f.recorder, f.restore);
  try {
    expect(chatVoiceMode.beginCapture()).toBeNull();
    stopGate.resolve();
    await vi.waitFor(() => expect(f.restore).toHaveBeenCalledTimes(1));
    expect(chatVoiceMode.beginCapture()).toBeNull();
  } finally {
    stopGate.resolve();
    restoreGate.resolve();
    await stop;
  }
  const social = chatVoiceMode.beginCapture();
  expect(social).not.toBeNull();
  if (social) chatVoiceMode.endCapture(social.token);
});

it('stale unowned Coach cleanup does not restore playback under a newer Social capture', async () => {
  const f = nativeFixture(), stopGate = deferred(), entered = deferred();
  // Native recorder from an earlier screen can still be prepared.
  await f.recorder.prepareToRecordAsync();
  f.recorder.stop.mockImplementationOnce(async () => { entered.resolve(); await stopGate.promise; });
  const stop = stopCoachDictation(f.recorder, f.restore);
  await entered.promise;
  const social = chatVoiceMode.beginCapture();
  expect(social).not.toBeNull();
  try {
    stopGate.resolve();
    await stop;
    expect(f.restore).not.toHaveBeenCalled();
  } finally {
    if (social) chatVoiceMode.endCapture(social.token);
  }
});

it('stop requested during native preparation prevents recording and releases only after one cleanup', async () => {
  const f = nativeFixture(), prepareGate = deferred(), entered = deferred();
  f.recorder.prepareToRecordAsync.mockImplementationOnce(async () => { entered.resolve(); await prepareGate.promise; });
  const start = startCoachDictation(f.recorder, f.enable, f.restore, () => true);
  await entered.promise;
  const stop = stopCoachDictation(f.recorder, f.restore);
  try {
    expect(chatVoiceMode.beginCapture()).toBeNull();
    prepareGate.resolve();
    expect(await start).toBe(false);
    await stop;
    expect(f.recorder.recordForDuration).not.toHaveBeenCalled();
    expect(f.restore).toHaveBeenCalledTimes(1);
  } finally {
    prepareGate.resolve();
    await stop.catch(() => undefined);
  }
});
