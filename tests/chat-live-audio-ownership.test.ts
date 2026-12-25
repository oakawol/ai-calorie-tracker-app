import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import ts from 'typescript';
import { beginLiveVoiceCapture } from '../shared/liveVoiceCapture';
import { chatVoiceMode } from '../shared/voicePlaybackRate';
import { startCoachDictation, stopCoachDictation } from '../shared/coachDictation';

const held = () => {
  let resolve!: () => void;
  const promise = new Promise<void>(r => { resolve = r; });
  return { promise, resolve };
};
const fixture = () => {
  let current = true;
  const permission = vi.fn(async () => ({ granted: true }));
  const mode = vi.fn(async () => undefined);
  const initialize = vi.fn(async () => true);
  const interrupt = vi.fn(), tearDown = vi.fn(async () => undefined), restore = vi.fn(async () => undefined);
  const deps = {
    requestPermission: permission, setAudioMode: mode, initialize, interrupt, tearDown,
    restorePlayback: restore, stillCurrent: () => current,
  };
  return { deps, permission, mode, initialize, interrupt, tearDown, restore, stale: () => { current = false; } };
};

it('closing while permission is outstanding never issues native mode or initialize', async () => {
  const f = fixture(), gate = held();
  f.permission.mockImplementationOnce(async () => { await gate.promise; return { granted: true }; });
  const live = beginLiveVoiceCapture(f.deps)!;
  await vi.waitFor(() => expect(f.permission).toHaveBeenCalledTimes(1));
  f.stale();
  const close = live.close();
  expect(chatVoiceMode.beginCapture()).toBeNull();
  gate.resolve();
  expect(await live.ready).toBe('cancelled');
  await close;
  expect(f.mode).not.toHaveBeenCalled();
  expect(f.initialize).not.toHaveBeenCalled();
  expect(f.tearDown).not.toHaveBeenCalled();
  expect(f.restore).not.toHaveBeenCalled();
  const next = chatVoiceMode.beginCapture();
  expect(next).not.toBeNull();
  if (next) chatVoiceMode.endCapture(next.token);
});

it('late native initialize and teardown/restore hold the old lease until cleanup; next Social mic cannot be stopped', async () => {
  const f = fixture(), init = held(), teardown = held(), restore = held();
  f.initialize.mockImplementationOnce(async () => { await init.promise; return true; });
  f.tearDown.mockImplementationOnce(async () => { await teardown.promise; });
  f.restore.mockImplementationOnce(async () => { await restore.promise; });
  const live = beginLiveVoiceCapture(f.deps)!;
  await vi.waitFor(() => expect(f.initialize).toHaveBeenCalledTimes(1));
  f.stale();
  const ending = live.close();
  expect(live.close()).toBe(ending);
  expect(f.interrupt).toHaveBeenCalledTimes(1);
  expect(chatVoiceMode.beginCapture()).toBeNull();
  init.resolve();
  await vi.waitFor(() => expect(f.tearDown).toHaveBeenCalledTimes(1));
  expect(chatVoiceMode.beginCapture()).toBeNull();
  teardown.resolve();
  await vi.waitFor(() => expect(f.restore).toHaveBeenCalledTimes(1));
  expect(chatVoiceMode.beginCapture()).toBeNull();
  restore.resolve();
  await ending;
  expect(await live.ready).toBe('cancelled');
  const next = chatVoiceMode.beginCapture();
  expect(next).not.toBeNull();
  if (next) chatVoiceMode.endCapture(next.token);
  await live.close();
  expect(f.restore).toHaveBeenCalledTimes(1);
});

it('established live capture blocks Social playback and recorded dictation until clean close', async () => {
  const f = fixture(), live = beginLiveVoiceCapture(f.deps)!;
  expect(await live.ready).toBe('ready');
  const stalePlayback = vi.fn(async () => undefined);
  expect(await chatVoiceMode.configurePlayback(chatVoiceMode.epoch(), stalePlayback)).toBe(false);
  const recorder = { isRecording: false, getStatus: () => ({ canRecord: false }), prepareToRecordAsync: vi.fn(async () => undefined), recordForDuration: vi.fn(), stop: vi.fn(async () => undefined) };
  await expect(startCoachDictation(recorder, stalePlayback, stalePlayback, () => true)).rejects.toThrow(/Another recording/);
  expect(stalePlayback).not.toHaveBeenCalled();
  await live.close();
  expect(await startCoachDictation(recorder, stalePlayback, stalePlayback, () => true)).toBe(true);
  await stopCoachDictation(recorder, stalePlayback);
  expect(f.restore).toHaveBeenCalledTimes(1);
});

it('failed native initialize is cleaned before recorded fallback can acquire its lease', async () => {
  const f = fixture();
  f.initialize.mockImplementationOnce(async () => false);
  const live = beginLiveVoiceCapture(f.deps)!;
  expect(await live.ready).toBe('initialize-failed');
  expect(f.tearDown).toHaveBeenCalledTimes(1);
  expect(f.restore).toHaveBeenCalledTimes(1);
  const next = chatVoiceMode.beginCapture();
  expect(next).not.toBeNull();
  if (next) chatVoiceMode.endCapture(next.token);
});

it('modal background cancels socket and native work, inactive/foreground do not restart, explicit Retry preserves transcript', async () => {
  const source = readFileSync('client/AiCoachVoiceModal.tsx', 'utf8');
  const interruption = source.slice(source.indexOf('  const interruptVoice ='), source.indexOf('  const close =', source.indexOf('  const interruptVoice =')));
  const retry = source.slice(source.indexOf('  const retry ='), source.indexOf('  const applySettingsOnce ='));
  const ref = <T>(current: T) => ({ current });
  const socket = { send: vi.fn(), close: vi.fn() };
  let listener!: (state: string) => void;
  const AppState = { currentState: 'active', addEventListener: vi.fn((_event: string, fn: (state: string) => void) => { listener = fn; return { remove: vi.fn() }; }) };
  const interruptedRef = ref(false), startGenerationRef = ref(1), socketGenerationRef = ref(1), socketRef = ref<typeof socket | null>(socket);
  const transcript = ['You: previous words', 'Coach: answer'];
  const stopNative = vi.fn(), setState = vi.fn(), setError = vi.fn(), runStart = vi.fn(async () => undefined);
  const deps = {
    useCallback: (f: unknown) => f, useEffect: (f: () => void) => f(), visible: true, focused: true,
    visibleRef: ref(true), focusedRef: ref(true), interruptedRef, manualCloseRef: ref(false), closeTimerRef: ref(null),
    fatalRef: ref(false), startGenerationRef, socketGenerationRef, socketRef, stopNative, setState, setError,
    finishClose: vi.fn(), AppState, lifecycleBusyRef: ref(false), startRunRef: ref(null), runStart, transcriptRef: ref(transcript),
    photoOpeningRef: ref(1), accountRef: ref('owner'),
  };
  const js = ts.transpileModule(interruption + retry + '\nreturn {interruptVoice,retry};', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const actual = new Function(...Object.keys(deps), js)(...Object.values(deps));
  listener('inactive');
  expect(stopNative).not.toHaveBeenCalled();
  AppState.currentState = 'background';
  listener('background');
  expect(interruptedRef.current).toBe(true);
  expect(socketGenerationRef.current).toBe(2);
  expect(socket.close).toHaveBeenCalledTimes(1);
  expect(stopNative).toHaveBeenCalledTimes(1);
  expect(setState).toHaveBeenCalledWith('error');
  expect(runStart).not.toHaveBeenCalled();
  expect(transcript).toEqual(['You: previous words', 'Coach: answer']);
  await actual.retry();
  expect(runStart).not.toHaveBeenCalled();
  AppState.currentState = 'active';
  listener('active');
  expect(runStart).not.toHaveBeenCalled();
  await actual.retry();
  expect(interruptedRef.current).toBe(false);
  expect(runStart).toHaveBeenCalledTimes(1);
  expect(transcript).toEqual(['You: previous words', 'Coach: answer']);
});

it('actual VoiceMeal native start and stop keep Social blocked across a late native initialization and restore', async () => {
  const source = readFileSync('client/VoiceMealCard.tsx', 'utf8');
  const stop = source.slice(source.indexOf('  const stopNative ='), source.indexOf('  const closeSocket ='));
  const start = source.slice(source.indexOf('  const startLive ='), source.indexOf('  const startRecorded ='));
  const ref = <T>(current: T) => ({ current });
  const init = held(), restore = held();
  const native = { initialize: vi.fn(async () => { await init.promise; return true; }), toggleRecording: vi.fn(), bargeIn: vi.fn(), tearDown: vi.fn() };
  const expo = { AudioModule: { requestRecordingPermissionsAsync: async () => ({ granted: true }) }, setAudioModeAsync: vi.fn(async (mode: { allowsRecording?: boolean }) => { if (!mode.allowsRecording) await restore.promise; }) };
  const generationRef = ref(1);
  const deps = {
    useCallback: (f: unknown) => f, subscriptionsRef: ref([]), nativeRef: ref(null), readyRef: ref(false),
    liveCaptureRef: ref(null), liveCleanupRef: ref(Promise.resolve()), loadNativeAudio: () => ({ status: 'ready', audio: native }),
    loadExpoAudio: () => ({ status: 'ready', audio: expo }), oracleSessionToken: async () => 'token',
    generationRef, focusedRef: ref(true), AppState: { currentState: 'active' }, beginLiveVoiceCapture,
    waitForRoomRecordingForeground: async () => true, clearTimer: vi.fn(), closeSocket: vi.fn(), finishLive: vi.fn(),
    flushMic: vi.fn(), markLiveUnavailable: vi.fn(), pushLevel: vi.fn(), transcribeRecorded: vi.fn(),
  };
  const js = ts.transpileModule(stop + start + '\nreturn {startLive,stopNative};', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const actual = new Function(...Object.keys(deps), js)(...Object.values(deps));
  const pending = actual.startLive(1);
  await vi.waitFor(() => expect(native.initialize).toHaveBeenCalledTimes(1));
  generationRef.current++;
  actual.stopNative();
  try {
    expect(chatVoiceMode.beginCapture()).toBeNull();
    init.resolve();
    await vi.waitFor(() => expect(native.tearDown).toHaveBeenCalledTimes(1));
    expect(chatVoiceMode.beginCapture()).toBeNull();
  } finally {
    init.resolve();
    restore.resolve();
    await pending;
  }
  expect(expo.setAudioModeAsync).toHaveBeenCalledTimes(2);
  const social = chatVoiceMode.beginCapture();
  expect(social).not.toBeNull();
  if (social) chatVoiceMode.endCapture(social.token);
});
