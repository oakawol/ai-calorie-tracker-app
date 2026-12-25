import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import ts from 'typescript';

const screen = readFileSync('client/AiCoachVoiceModal.tsx', 'utf8');
const photo = screen.slice(screen.indexOf('  const isPhotoOpeningCurrent ='), screen.indexOf('  const shareTranscript ='));
const interruption = screen.slice(screen.indexOf('  const interruptVoice ='), screen.indexOf('  const close =', screen.indexOf('  const interruptVoice =')));
const ref = <T>(current: T) => ({ current });
const picked = { canceled: false, assets: [{ uri: 'file:///synthetic.jpg', width: 100, height: 100 }] };
const cancelled = { canceled: true, assets: [] };

function fixture(os = 'android') {
  const socket = { send: vi.fn(), close: vi.fn() };
  const accountRef = ref('A'), activeConversationRef = ref('c1'), photoOpeningRef = ref(5);
  const photoPickerIntentRef = ref<any>(null), pendingPhotoRef = ref<any>(null);
  const visibleRef = ref(true), manualCloseRef = ref(false), focusedRef = ref(true), interruptedRef = ref(false);
  const readyRef = ref(true), startGenerationRef = ref(1), socketGenerationRef = ref(1), socketRef = ref<any>(socket);
  let listener!: (value: string) => void;
  const AppState = { currentState: 'active', addEventListener: (_event: string, fn: (value: string) => void) => { listener = fn; return { remove: vi.fn() }; } };
  const sendSocket = vi.fn(() => true);
  const setPendingPhoto = vi.fn(), clearPendingPhoto = vi.fn(() => { pendingPhotoRef.current = null; setPendingPhoto(null); });
  const stopNative = vi.fn(() => { readyRef.current = false; });
  const ImagePicker = {
    requestMediaLibraryPermissionsAsync: vi.fn(async () => ({ granted: false })),
    requestCameraPermissionsAsync: vi.fn(async () => ({ granted: false })),
    launchImageLibraryAsync: vi.fn(async (): Promise<typeof picked | typeof cancelled> => picked),
    launchCameraAsync: vi.fn(async () => picked),
  };
  const preparePhotoBase64 = vi.fn(async () => 'SYNTHETIC');
  const alert = vi.fn(), setState = vi.fn(), setError = vi.fn();
  const deps = {
    useCallback: (fn: unknown) => fn, useEffect: (fn: () => void) => fn(),
    visible: true, focused: true, visibleRef, manualCloseRef, focusedRef, interruptedRef, readyRef,
    accountRef, activeConversationRef, photoOpeningRef, photoPickerIntentRef, pendingPhotoRef,
    startGenerationRef, socketGenerationRef, socketRef, setPendingPhoto, clearPendingPhoto,
    canRunVoice: () => visibleRef.current && focusedRef.current && !manualCloseRef.current && !interruptedRef.current && AppState.currentState !== 'background',
    setPlusOpen: vi.fn(), Platform: { OS: os }, ImagePicker, preparePhotoBase64, Alert: { alert },
    sendSocket, setState, setError, closeTimerRef: ref(null), finishClose: vi.fn(), fatalRef: ref(false), stopNative, AppState,
  };
  const js = ts.transpileModule(interruption + photo + '\nreturn {sendPhoto,sendPendingPhoto};', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const api = new Function(...Object.keys(deps), js)(...Object.values(deps));
  function reconnect() {
    interruptedRef.current = false;
    readyRef.current = true;
    startGenerationRef.current++;
    socketGenerationRef.current++;
    socketRef.current = { send: vi.fn(), close: vi.fn() };
  }
  return { ...deps, ...api, reconnect, alert, background: () => { AppState.currentState = 'background'; listener('background'); }, foreground: () => { AppState.currentState = 'active'; listener('active'); } };
}

it('Android gallery uses selected URI permission, while camera and iOS permission denial still abort', async () => {
  const android = fixture();
  await android.sendPhoto(false);
  expect(android.ImagePicker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
  expect(android.ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
  expect(android.sendSocket).toHaveBeenCalledExactlyOnceWith({ type: 'image', mimeType: 'image/jpeg', data: 'SYNTHETIC' });
  await android.sendPhoto(true);
  expect(android.ImagePicker.requestCameraPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(android.ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
  const ios = fixture('ios');
  await ios.sendPhoto(false);
  expect(ios.ImagePicker.requestMediaLibraryPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(ios.ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
});

it('external Android picker background still stops voice, saves a local draft, and explicit Send after Retry sends once', async () => {
  const f = fixture();
  let select!: (value: typeof picked) => void;
  f.ImagePicker.launchImageLibraryAsync.mockImplementationOnce(() => new Promise(r => { select = r; }));
  const run = f.sendPhoto(false);
  await vi.waitFor(() => expect(select).toBeDefined());
  f.background();
  expect(f.stopNative).toHaveBeenCalledTimes(1);
  f.foreground();
  select(picked);
  await run;
  expect(f.sendSocket).not.toHaveBeenCalled();
  expect(f.pendingPhotoRef.current?.data).toBe('SYNTHETIC');
  f.sendPendingPhoto();
  expect(f.sendSocket).not.toHaveBeenCalled();
  expect(f.pendingPhotoRef.current).not.toBeNull();
  f.reconnect();
  expect(f.sendSocket).not.toHaveBeenCalled();
  f.sendPendingPhoto();
  f.sendPendingPhoto();
  expect(f.sendSocket).toHaveBeenCalledTimes(1);
  expect(f.pendingPhotoRef.current).toBeNull();
});

it('a delayed preparation cannot auto-send on a replacement socket; explicit same-conversation action is required', async () => {
  const f = fixture();
  let finish!: (data: string) => void;
  f.preparePhotoBase64.mockImplementationOnce(() => new Promise(r => { finish = r; }));
  const run = f.sendPhoto(false);
  await vi.waitFor(() => expect(finish).toBeDefined());
  f.reconnect();
  finish('OLD');
  await run;
  expect(f.sendSocket).not.toHaveBeenCalled();
  expect(f.pendingPhotoRef.current?.data).toBe('OLD');
  f.sendPendingPhoto();
  expect(f.sendSocket).toHaveBeenCalledExactlyOnceWith({ type: 'image', mimeType: 'image/jpeg', data: 'OLD' });
});

it.each(['account', 'conversation', 'opening', 'close'] as const)('stale preparation is discarded when %s changes', async change => {
  const f = fixture();
  let finish!: (data: string) => void;
  f.preparePhotoBase64.mockImplementationOnce(() => new Promise(r => { finish = r; }));
  const run = f.sendPhoto(false);
  await vi.waitFor(() => expect(finish).toBeDefined());
  if (change === 'account') f.accountRef.current = 'B';
  if (change === 'conversation') f.activeConversationRef.current = 'c2';
  if (change === 'opening') f.photoOpeningRef.current++;
  if (change === 'close') f.manualCloseRef.current = true;
  finish('OLD');
  await run;
  expect(f.sendSocket).not.toHaveBeenCalled();
  expect(f.pendingPhotoRef.current).toBeNull();
  expect(f.alert).not.toHaveBeenCalled();
});

it('picker cancellation releases the synchronous lock and no duplicate picker or pending image is created', async () => {
  const f = fixture();
  let select!: (value: typeof cancelled) => void;
  f.ImagePicker.launchImageLibraryAsync.mockImplementationOnce(() => new Promise(r => { select = r; }));
  const run = f.sendPhoto(false);
  await vi.waitFor(() => expect(select).toBeDefined());
  await f.sendPhoto(false);
  expect(f.ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
  select(cancelled);
  await run;
  expect(f.pendingPhotoRef.current).toBeNull();
  expect(f.photoPickerIntentRef.current).toBeNull();
  await f.sendPhoto(false);
  expect(f.ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(2);
  expect(f.sendSocket).toHaveBeenCalledTimes(1);
});

it('failed socket send retains the selected image, but a different conversation cannot receive it', async () => {
  const f = fixture();
  f.sendSocket.mockReturnValueOnce(false);
  await f.sendPhoto(false);
  expect(f.pendingPhotoRef.current?.data).toBe('SYNTHETIC');
  f.activeConversationRef.current = 'other';
  f.sendPendingPhoto();
  expect(f.sendSocket).toHaveBeenCalledTimes(1);
  expect(f.pendingPhotoRef.current).toBeNull();
});

it('pending photo without a confirmed conversation id cannot transfer to another socket', async () => {
  const f = fixture();
  f.activeConversationRef.current = null as any;
  f.sendSocket.mockReturnValueOnce(false);
  await f.sendPhoto(false);
  expect(f.pendingPhotoRef.current?.data).toBe('SYNTHETIC');
  f.reconnect();
  f.sendPendingPhoto();
  expect(f.sendSocket).toHaveBeenCalledTimes(1);
  expect(f.pendingPhotoRef.current).not.toBeNull();
  expect(f.alert).toHaveBeenCalledWith('Photo not sent', expect.stringContaining('not confirmed'));
});
