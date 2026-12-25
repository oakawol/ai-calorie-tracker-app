import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import * as saveLogic from '../shared/roomVideoSave';
import { createChatMediaSession } from '../client/chatMediaSession';

const source = (file: string) => readFileSync(file, 'utf8');
const compile = (code: string) => ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;

function fixture({ os = 'ios', version = 18, localSize = 0, originalStatus = 200, originalSize = 100, previewStatus = 200, previewSize = 40, noResult = false, granted = true } = {}) {
  const files = new Map<string, number>();
  const localUri = 'file:///old/old.mov';
  if (localSize) files.set(localUri, localSize);
  const permission = vi.fn(async () => ({ granted }));
  const nativeSave = vi.fn(async (uri: string) => {
    if (!files.get(uri)) throw new Error('missing file');
  });
  const original = vi.fn(async () => ({ uri: 'https://test.invalid/original', headers: {} }));
  const preview = vi.fn(async () => ({ uri: 'https://test.invalid/playback', headers: {} }));
  const remove = vi.fn(async (uri: string) => { files.delete(uri); });
  const move = vi.fn(async ({ from, to }: { from: string; to: string }) => { files.set(to, files.get(from)!); files.delete(from); });
  const fs = {
    cacheDirectory: 'file:///cache/',
    getInfoAsync: async (uri: string) => ({ exists: files.has(uri), size: files.get(uri), isDirectory: false }),
    deleteAsync: remove, moveAsync: move,
    createDownloadResumable: (remote: string, uri: string, _options: unknown, onProgress: (data: object) => void) => ({
      downloadAsync: async () => {
        if (noResult) return undefined;
        const isPreview = remote.endsWith('playback');
        const status = isPreview ? previewStatus : originalStatus;
        const size = isPreview ? previewSize : originalSize;
        files.set(uri, size);
        onProgress({ totalBytesWritten: size, totalBytesExpectedToWrite: size });
        return { status };
      },
      cancelAsync: vi.fn(async () => undefined),
    }),
  };
  const deps: Record<string, unknown> = {
    'react-native': { Platform: { OS: os, Version: version } },
    '../../shared/roomVideoSave': saveLogic,
    './roomChat': { roomOriginalSource: original, roomVideoSource: preview },
    '../../shared/systemPicker': { withSystemPicker: (fn: () => unknown) => fn() },
    'expo-modules-core': { requireOptionalNativeModule: () => ({}) },
    'expo-media-library': { requestPermissionsAsync: permission, getPermissionsAsync: permission, saveToLibraryAsync: nativeSave },
    'expo-file-system/legacy': fs,
  };
  const exports: Record<string, unknown> = {};
  new Function('exports', 'require', compile(source('src/lib/roomVideoActions.ts')))(exports, (name: string) => {
    if (!(name in deps)) throw new Error('Unexpected dependency: ' + name);
    return deps[name];
  });
  const progress = vi.fn();
  const save = exports.startRoomVideoSave as (r: string, m: object, p: unknown) => { promise: Promise<string>; cancel: () => Promise<void> };
  const start = () => save('room', { id: 'm', localUri, originalMimeType: 'video/quicktime', originalBytes: 100, bytes: 40, previewBytes: 40 }, progress);
  return { files, original, preview, nativeSave, permission, progress, remove, start, run: () => start().promise };
}

describe('video gallery Save actual entry point', () => {
  it('downloads instead of trusting a missing local video path on iOS', async () => {
    const f = fixture();
    await expect(f.run()).resolves.toBe('saved');
    expect(f.original).toHaveBeenCalledOnce();
    expect(f.nativeSave).toHaveBeenCalledWith(expect.stringMatching(/file:\/\/\/cache\/.*\.mov$/));
    expect(f.permission).toHaveBeenCalledWith(true, ['video']);
  });
  it('modern Android needs no video read permission to save app-owned media', async () => {
    const f = fixture({ os: 'android', version: 35, granted: false });
    await expect(f.run()).resolves.toBe('saved');
    expect(f.permission).not.toHaveBeenCalled();
    expect(f.nativeSave).toHaveBeenCalledOnce();
  });
  it('preserves original file if it actually exists and verifies its length', async () => {
    const f = fixture({ localSize: 100 });
    await expect(f.run()).resolves.toBe('saved');
    expect(f.original).not.toHaveBeenCalled();
    expect(f.nativeSave).toHaveBeenCalledWith('file:///old/old.mov');
  });
  it('saves an explicitly identified playback copy when original is missing', async () => {
    const f = fixture({ originalStatus: 404 });
    await expect(f.run()).resolves.toBe('saved-preview');
    expect(f.preview).toHaveBeenCalledOnce();
    expect(f.nativeSave).toHaveBeenCalledWith(expect.stringMatching(/\.mp4$/));
    expect(f.files.size).toBe(0);
  });
  it('does not silently return cancelled when a native download unexpectedly ends', async () => {
    const f = fixture({ noResult: true });
    await expect(f.run()).rejects.toThrow('download stopped');
    expect(f.nativeSave).not.toHaveBeenCalled();
  });
  it('fails closed on denied original, and on truncated playback', async () => {
    const denied = fixture({ originalStatus: 403 });
    await expect(denied.run()).rejects.toThrow('downloaded completely');
    expect(denied.preview).not.toHaveBeenCalled();
    const partial = fixture({ originalStatus: 404, previewSize: 7 });
    await expect(partial.run()).rejects.toThrow('downloaded completely');
    expect(partial.nativeSave).not.toHaveBeenCalled();
    expect(partial.files.size).toBe(0);
  });
});

it('does not request permissions for autosave until the viewer actually shows', () => {
  const s = source('client/RoomVideoModal.tsx');
  const start = s.indexOf('  const maybeAutoSave = useCallback(');
  const end = s.indexOf('\n  useEffect(() => {\n    if (saveState', start);
  const block = compile(s.slice(start, end));
  const startSave = vi.fn();
  const session = createChatMediaSession(true);
  const shown = {current:false};
  const key = {current:'k'};
  const auto = {current:''};
  const callbacks = new Function('useCallback','useEffect','modalShownRef','session','messageKey','autoSave','keyRef','autoSavedForRef','startSave',block+'; return {maybeAutoSave,onModalShow};')(
    (fn: unknown) => fn, (fn: () => unknown) => fn(), shown, session, 'k', true, key, auto, startSave);
  expect(startSave).not.toHaveBeenCalled();
  callbacks.onModalShow(); callbacks.onModalShow();
  expect(startSave).toHaveBeenCalledOnce();
  expect(s).toContain('onShow={onModalShow}');
});

it('video actions defer presentation until the native action modal closes', () => {
  const screen = source('client/screens/RoomChatScreen.tsx');
  const overlay = source('client/MessageActionOverlay.tsx');
  expect(screen).toContain('onDismiss={finishVideoSaveHandoff}');
  expect(screen).toContain('videoSaveHandoffRef.current = pending;');
  expect(screen).toContain("if (Platform.OS !== 'ios') requestAnimationFrame(");
  expect(overlay).toContain('<Modal visible={false}');
  expect(overlay).toContain("onDismiss={Platform.OS === 'ios' ? onDismiss : undefined}");
});

it('handoff opens only once, only after dismissal, and never after switching rooms', () => {
  const s = source('client/screens/RoomChatScreen.tsx');
  const from = s.indexOf('  const handoffSaveVideo =');
  const to = s.indexOf('  const resetFullImageZoom', from);
  const code = compile(s.slice(from, to));
  const pending = {current: null as (() => void) | null};
  const room = {current:'r'};
  const frames: (() => void)[] = [];
  const open = vi.fn();
  const dismiss = vi.fn();
  const account = {id:'a'};
  const msg = {id:'m'};
  const finish = () => { const callback = pending.current; pending.current = null; callback?.(); };
  const scope = { captureAccount: () => account, activeRoomRef: room, openRoomTokenRef: {current:1}, isCapturedAccountCurrent: () => true, screenFocusedRef:{current:true}, latestLiveMessage:()=>msg, openFullVideo:open, showToast:vi.fn(), videoSaveHandoffRef:pending, setActionFor:dismiss, Platform:{OS:'ios'}, requestAnimationFrame:(fn:()=>void)=>frames.push(fn), finishVideoSaveHandoff:finish };
  const handoff = new Function(...Object.keys(scope),code+';return handoffSaveVideo;')(...Object.values(scope));
  handoff(msg); handoff(msg); expect(dismiss).toHaveBeenCalledOnce(); expect(open).not.toHaveBeenCalled();
  finish(); finish(); expect(open).toHaveBeenCalledExactlyOnceWith(msg,true);
  handoff(msg); room.current='other'; finish(); expect(open).toHaveBeenCalledOnce();
});

it('cancels a hung native save download immediately and removes any late partial file', async () => {
  const files = new Map<string,number>(); let downloadUri=''; let resolveDownload!: (r:{status:number})=>void;
  const nativeDownload = new Promise<{status:number}>(r=>{resolveDownload=r});
  const nativeSave = vi.fn(); const cancelAsync=vi.fn(()=>new Promise<void>(()=>{}));
  const remove = vi.fn(async(uri:string)=>{files.delete(uri)});
  const deps: Record<string,unknown>={
    'react-native':{Platform:{OS:'android',Version:35}},
    '../../shared/roomVideoSave':saveLogic,
    './roomChat':{roomOriginalSource:async()=>({uri:'https://test.invalid/original',headers:{}})},
    'expo-modules-core':{requireOptionalNativeModule:()=>({})},
    'expo-media-library':{requestPermissionsAsync:vi.fn(),saveToLibraryAsync:nativeSave},
    'expo-file-system/legacy':{
      cacheDirectory:'file:///cache/',getInfoAsync:async(uri:string)=>({exists:files.has(uri),size:files.get(uri),isDirectory:false}),
      deleteAsync:remove,createDownloadResumable:(_url:string,uri:string)=>{downloadUri=uri;return {downloadAsync:()=>nativeDownload,cancelAsync}},
    },
  };
  const exports: Record<string,any>={};
  new Function('exports','require',compile(source('src/lib/roomVideoActions.ts')))(exports,(name:string)=>deps[name]);
  const task=exports.startRoomVideoSave('r',{id:'m',bytes:100,mimeType:'video/mp4'},()=>{});
  await vi.waitFor(()=>expect(downloadUri).not.toBe(''));
  await task.cancel(); await expect(task.promise).resolves.toBe('cancelled');
  expect(cancelAsync).toHaveBeenCalledOnce();expect(nativeSave).not.toHaveBeenCalled();
  files.set(downloadUri,25);resolveDownload({status:200});
  await vi.waitFor(()=>expect(files.has(downloadUri)).toBe(false));
  expect(remove).toHaveBeenCalledTimes(2);
});

it('new Gallery save does not trust or retain a legacy globally scoped original cache', async () => {
 const f=fixture();
 f.files.set('file:///cache/room-video-m.mov',100);
 await expect(f.run()).resolves.toBe('saved');
 expect(f.original).toHaveBeenCalledOnce();
 expect(f.nativeSave).toHaveBeenCalledWith(expect.stringMatching(/room-video-m-.*\.mov$/));
 // The legacy file remains only until account/message cleanup. No new
 // duplicate private file persists after handing the original to Gallery.
 expect([...f.files.keys()]).toEqual(['file:///cache/room-video-m.mov']);
});

it('closing a video save before lazy native media library resolves never prompts for permissions', async () => {
 const f=fixture(); const task=f.start();
 await task.cancel(); await expect(task.promise).resolves.toBe('cancelled');
 expect(f.permission).not.toHaveBeenCalled();expect(f.original).not.toHaveBeenCalled();expect(f.nativeSave).not.toHaveBeenCalled();
});
