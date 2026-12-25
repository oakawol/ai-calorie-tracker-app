import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import * as avatarLogic from '../shared/avatarCacheLogic';
import * as base64 from '../shared/base64';
import { chatClockLabel } from '../shared/dates';
import { roomImageExtension } from '../shared/roomImage';

const read = (path: string) => readFileSync(path, 'utf8');
const room = read('client/screens/RoomChatScreen.tsx');
const overlay = read('client/MessageActionOverlay.tsx');
const compile = (source: string) => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
function evaluate(path: string, dependencies: Record<string, unknown>) {
  const exports = {};
  new Function('exports', 'require', compile(read(path)))(exports, (name: string) => {
    if (!(name in dependencies)) throw new Error('Unexpected dependency: ' + name);
    return dependencies[name];
  });
  return exports as any;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
describe('overlay cached picker and local display clock', () => {
  it('reopens a previously dismissed cold import from the shared cache', async () => {
    const start = overlay.indexOf('  useEffect(() => {\n    if (!pickerOpen)');
    const effect = overlay.slice(start, overlay.indexOf('  const handleReact', start));
    const loading = deferred<{ default: () => null }>();
    let picker: unknown = null, cleanup: any;
    const run = new Function('require', 'setEmojiPicker', 'useEffect', 'let cachedEmojiPicker=null; return pickerOpen=>{' + compile(effect) + '}');
    const render = run(() => loading.promise, (setter: () => unknown) => { picker = setter(); }, (fn: () => unknown) => { cleanup = fn(); });
    // CommonJS transformation wraps require in a microtask. The loader
    // returns a module object only after the delayed import settles.
    render(true); cleanup(); loading.resolve({ default: () => null });
    await loading.promise; await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(picker).toBeNull();
    render(false); render(true);
    expect(typeof picker).toBe('function');
  });
  it('preview uses the same fixed 12-hour clock even on a 24-hour locale', () => {
    expect(overlay).toContain('chatClockLabel(message.createdAt)');
    const stamp = new Date(2026, 11, 25, 19, 3).getTime();
    expect(new Date(stamp).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })).toBe('19:03');
    expect(chatClockLabel(stamp)).toBe('7:03 pm');
  });
  it('warmed header formatter follows local calendar dates in a new zone without module reload', () => {
    const dates = compile(read('shared/dates.ts'));
    const presence = compile(read('shared/presenceStatus.ts'));
    const test = `const assert=require('node:assert/strict'); const dates={}; (function(exports){${dates}})(dates); const presence={};(function(exports,require){${presence}})(presence,()=>dates);
      const now=Date.parse('2026-12-25T12:00:00Z'), at=Date.parse('2026-11-22T22:30:00Z');
      process.env.TZ='UTC'; assert.equal(presence.lastSeenLabel(at,now),'Last seen 22 Nov 10:30 pm');
      process.env.TZ='Asia/Kolkata';assert.equal(presence.lastSeenLabel(at,now),'Last seen 23 Nov 4:00 am');`;
    const result = spawnSync(process.execPath, ['-e', test], { env: { ...process.env, TZ: 'UTC' }, encoding: 'utf8' });
    expect(result.stderr).toBe(''); expect(result.status).toBe(0);
  });
});
function photoFixture({ size = 1000, native = true, sourceDelay = false, known = true }: { size?: number; native?: boolean; sourceDelay?: boolean; known?: boolean } = {}) {
  const files = new Map<string, number>();
  const source = deferred<{ uri: string; headers: {} }>();
  const nativeSave = vi.fn(async () => undefined), share = vi.fn(async (_uri: string, _mime: string, isCurrent: () => boolean, handoff: () => void) => { if (isCurrent()) handoff(); });
  const progress = vi.fn(), remove = vi.fn(async (uri: string) => { files.delete(uri); });
  const fs = {
    cacheDirectory: 'file:///cache/', getInfoAsync: async (uri: string) => ({ exists: files.has(uri), size: files.get(uri), isDirectory: false }),
    deleteAsync: remove, createDownloadResumable: (_src: string, uri: string) => ({ downloadAsync: async () => { files.set(uri, size); return { status: 200 }; } }),
  };
  const sourceLookup = vi.fn(() => sourceDelay ? source.promise : Promise.resolve({ uri: 'mock', headers: {} }));
  const api = evaluate('src/lib/roomPhotoActions.ts', {
    'react-native': { Platform: { OS: 'android' } }, '../../shared/roomImage': { roomImageExtension },
    './roomChat': { roomMediaCachedUriSync: () => null, roomOriginalSource: sourceLookup },
    '../../shared/systemPicker': { withSystemPicker: (fn: () => unknown) => fn() }, './roomImageActions': { shareRoomImage: share },
    'expo-modules-core': { requireOptionalNativeModule: () => native ? {} : null },
    'expo-media-library': { requestPermissionsAsync: async () => ({ granted: true }), saveToLibraryAsync: nativeSave },
    'expo-file-system/legacy': fs,
  });
  let alive = true;
  return { files, source, nativeSave, share, progress, remove, sourceLookup, cancel: () => { alive = false; },
    run: () => api.saveRoomPhotoWithProgress('r', { id: 'm', originalBytes: known ? 1000 : 0, mimeType: 'image/jpeg' }, progress, () => alive) };
}
describe('fullscreen save verifies bytes and owns asynchronous external action', () => {
  for (const size of [0, 20, 1001]) it('rejects incomplete size ' + size + ' and cleans only its file', async () => {
    const f = photoFixture({ size });
    await expect(f.run()).rejects.toThrow('incomplete');
    expect(f.nativeSave).not.toHaveBeenCalled(); expect(f.share).not.toHaveBeenCalled(); expect(f.files.size).toBe(0);
    expect(f.remove).toHaveBeenCalledTimes(1);
  });
  it('valid known and unknown positive files save', async () => {
    for (const known of [true, false]) {
      const f = photoFixture({ known, size: known ? 1000 : 20 });
      await expect(f.run()).resolves.toBe('saved');
      expect(f.nativeSave).toHaveBeenCalledTimes(1); expect(f.files.size).toBe(0);
      expect(f.progress.mock.lastCall?.[0].fraction).toBe(1);
    }
  });
  it('shared completed temporary file stays available for receiving app', async () => {
    const f = photoFixture({ native: false });
    await expect(f.run()).resolves.toBe('shared');
    expect(f.share).toHaveBeenCalledTimes(1);
    expect(f.files.size).toBe(1);
    expect(f.remove).not.toHaveBeenCalled();
  });
  it('closing viewer before source resolves suppresses fallback share', async () => {
    const f = photoFixture({ native: false, sourceDelay: true });
    const job = f.run(); await vi.waitFor(() => expect(f.sourceLookup).toHaveBeenCalled()); f.cancel();
    f.source.resolve({ uri: 'mock', headers: {} });
    await expect(job).resolves.toBe('cancelled');
    expect(f.share).not.toHaveBeenCalled(); expect(f.files.size).toBe(0);
  });
});
describe('avatar cache newer version wins independent of native download order', () => {
  it('late old response and historical lookup cannot remove or replace current stored URI', async () => {
    const files = new Map<string, number>();
    class File {
      uri: string; name: string;
      constructor(dir: Directory, name: string) { this.name = name; this.uri = dir.uri + '/' + name; }
      get exists() { return files.has(this.uri); }
      get size() { return files.get(this.uri) || 0; }
      create() { files.set(this.uri, 0); }
      write(bytes: Uint8Array) { files.set(this.uri, bytes.length); }
      delete() { files.delete(this.uri); }
    }
    class Directory {
      uri: string; exists = true;
      constructor(...parts: string[]) { this.uri = parts.join('/'); }
      create() {}
      list() { return [...files.keys()].filter(uri => uri.startsWith(this.uri + '/')).map(uri => new File(this, uri.slice(this.uri.length + 1))); }
      delete() { for (const uri of files.keys()) if (uri.startsWith(this.uri + '/')) files.delete(uri); }
    }
    const a = evaluate('src/lib/avatarCache.ts', { 'expo-file-system': { Directory, File, Paths: { document: 'doc' } },
      'react-native': { Platform: { OS: 'android' } }, '../../shared/base64': base64, '../../shared/avatarCacheLogic': avatarLogic });
    a.setActiveAvatarCacheAccount('owner');
    const old = deferred<{ bytes: Uint8Array }>(), fresh = deferred<{ bytes: Uint8Array }>();
    const first = a.loadCachedAvatarUri('profile', 'peer', 100, () => old.promise);
    const second = a.loadCachedAvatarUri('profile', 'peer', 200, () => fresh.promise);
    fresh.resolve({ bytes: Uint8Array.of(2) }); const newest = await second;
    old.resolve({ bytes: Uint8Array.of(1) }); expect(await first).toBe(newest);
    expect(files.get(newest)).toBe(1); expect(files.size).toBe(1);
    expect(a.cachedAvatarUriSync('profile', 'peer', 200)).toBe(newest);
    expect(a.hasExactCachedAvatar('profile', 'peer', 200)).toBe(true);
    const download = vi.fn();
    expect(await a.loadCachedAvatarUri('profile', 'peer', 100, download)).toBe(newest);
    expect(download).not.toHaveBeenCalled();
  });
});
describe('paste results own the exact list sheet and unchanged draft revision', () => {
  const start = room.indexOf('  const pasteRoomSheet =');
  const source = room.slice(start, room.indexOf('  const saveFullImage', start));
  for (const kind of ['create', 'join']) for (const action of ['none', 'type', 'close/reopen', 'switch', 'navigate', 'second-paste']) {
    it(kind + ' ' + action, async () => {
      const pending = deferred<string>(), sheet = { current: { visible: true, revision: 1 } };
      let owner = true;
      const change = vi.fn(), toast = vi.fn(), error = vi.fn();
      const navigation = { current: 1 };
      const scope = { createSheetRef: sheet, joinSheetRef: sheet, busyRef: { current: false }, screenFocusedRef: { current: true }, activeRoomRef: { current: null },
        roomNavigationIntentRef: navigation, captureAccount: () => 'a', isCapturedAccountCurrent: () => owner, pasteClipboardText: () => pending.promise,
        setNewRoomName: change, setJoinCode: change, setJoinError: error, hapticButtonPress: vi.fn(), showToast: toast };
      const paste = new Function(...Object.keys(scope), compile(source) + ';return pasteRoomSheet')(...Object.values(scope));
      const result = paste(kind);
      if (action === 'type' || action === 'second-paste') sheet.current.revision++;
      if (action === 'close/reopen') sheet.current = { visible: true, revision: sheet.current.revision + 2 };
      if (action === 'switch') owner = false;
      if (action === 'navigate') navigation.current++;
      pending.resolve(' old123 '); await result;
      if (action === 'none') expect(change).toHaveBeenCalledWith(kind === 'create' ? 'old123' : 'OLD123');
      else { expect(change).not.toHaveBeenCalled(); expect(error).not.toHaveBeenCalled(); expect(toast).not.toHaveBeenCalled(); }
    });
  }
});
