import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { withSystemPicker, isSystemPickerActive } from '../shared/systemPicker';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const camera = readFileSync('client/ChatCamera.tsx', 'utf8');

function execute(source: string, context: Record<string, unknown>) {
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } });
  vm.runInNewContext(outputText, context);
}

function pickerHarness(platform: string) {
  const requestMediaLibraryPermissionsAsync = vi.fn(async () => ({ granted: false }));
  const requestCameraPermissionsAsync = vi.fn(async () => ({ granted: false }));
  const launchImageLibraryAsync = vi.fn(async (): Promise<{ canceled: boolean; assets: { uri: string }[] }> => {
    expect(isSystemPickerActive()).toBe(true);
    return { canceled: true, assets: [] };
  });
  const launchCameraAsync = vi.fn();
  const ImagePicker = { requestMediaLibraryPermissionsAsync, requestCameraPermissionsAsync, launchImageLibraryAsync, launchCameraAsync,
    UIImagePickerPreferredAssetRepresentationMode: { Current: 'current' } };
  const ctx = {
    Platform: { OS: platform }, ImagePicker, withSystemPicker,
    act: (fn: () => unknown) => fn(), activeRoom: { id: 'room', secret: false },
    wallpaperSessionRef: { current: { roomId: 'room' } }, wallpaperBusyRef: { current: false },
    wallpaperPreferenceReady: true, wallpaperSessionCurrent: () => true, finishWallpaperOperation: vi.fn(),
    setWallpaperBusy: vi.fn(), setWallpaperError: vi.fn(),
    captureAccount: () => ({ accountId: 'user' }),
    useCallback: (fn: unknown) => fn, recordingRef: { current: false },
    session: { begin: () => 1, isCurrent: () => true, finish: () => true },
    setBusy: vi.fn(), hapticButtonPress: vi.fn(), setMessage: vi.fn(),
  };
  const actions = [
    [screen, '  const pickGalleryAssets = ', '  const toPickedPhoto = ', 'pickGalleryAssets'],
    [screen, '  const pickWallpaperPhoto = ', '  // One merge path', 'pickWallpaperPhoto'],
    [camera, '  const openGallery = ', '  const sendPreview = ', 'openGallery'],
  ] as const;
  for (const [source, begin, end, name] of actions) {
    const start = source.indexOf(begin);
    const stop = source.indexOf(end, start);
    expect(start).toBeGreaterThan(-1);
    expect(stop).toBeGreaterThan(start);
    execute(source.slice(start, stop) + '\nObject.assign(globalThis, { ' + name + ' });', ctx);
  }
  return {
    ctx: ctx as typeof ctx & { pickGalleryAssets(limit: number): Promise<unknown>; pickWallpaperPhoto(): Promise<unknown>; openGallery(): Promise<unknown> },
    ImagePicker,
  };
}

describe('Android chat hardware back and platform picker entry points', () => {
  it('registers chat hardware back only while Social is focused, removing it on blur', () => {
    const register = screen.indexOf('BackHandler.addEventListener(\'hardwareBackPress\'');
    const start = screen.lastIndexOf('\n  use', register);
    const stop = screen.indexOf('\n\n', register);
    const source = screen.slice(start, stop);
    const leaveChat = vi.fn();
    let currentHandler: (() => boolean) | undefined;
    let cleanup: (() => void) | undefined;
    const registerHandler = (fn: () => (() => void) | undefined) => { cleanup = fn(); };
    const context = {
      activeRoomId: 'room', showAiChat: false, leaveChat,
      showAttach: false, attachPanel: 'main', setShowAttach: vi.fn(), setAttachPanel: vi.fn(),
      Platform: { OS: 'android' }, showRoomSearch: false, showEmoji: false,
      setRoomSearch: vi.fn(), setShowRoomSearch: vi.fn(), setShowEmoji: vi.fn(), setStickerMode: vi.fn(),
      useCallback: (fn: unknown) => fn,
      // Navigation mounts screens even when blurred. Ordinary effects run
      // at mount; focus effects only subscribe on focus.
      useEffect: registerHandler,
      useFocusEffect: (_fn: () => (() => void) | undefined): void => undefined,
      BackHandler: { addEventListener: (_name: string, handler: () => boolean) => {
        currentHandler = handler;
        return { remove: () => { currentHandler = undefined; } };
      } },
    };
    execute(source, context);
    expect(currentHandler).toBeUndefined();
    context.useFocusEffect = registerHandler;
    execute(source, context);
    expect(currentHandler?.()).toBe(true);
    expect(leaveChat).toHaveBeenCalledOnce();
    context.showAttach = true;
    context.attachPanel = 'games';
    expect(currentHandler?.()).toBe(true);
    expect(context.setAttachPanel).toHaveBeenCalledWith('main');
    expect(leaveChat).toHaveBeenCalledOnce();
    context.attachPanel = 'main';
    expect(currentHandler?.()).toBe(true);
    expect(context.setShowAttach).toHaveBeenCalledWith(false);
    expect(leaveChat).toHaveBeenCalledOnce();
    context.showAttach = false;
    context.showRoomSearch = true;
    expect(currentHandler?.()).toBe(true);
    expect(context.setRoomSearch).toHaveBeenCalledWith('');
    expect(context.setShowRoomSearch).toHaveBeenCalledWith(false);
    context.showRoomSearch = false;
    context.showEmoji = true;
    expect(currentHandler?.()).toBe(true);
    expect(context.setShowEmoji).toHaveBeenCalledWith(false);
    expect(context.setStickerMode).toHaveBeenCalledWith(false);
    expect(leaveChat).toHaveBeenCalledOnce();
    cleanup?.();
    expect(currentHandler).toBeUndefined();
  });

  it('opens the Android system gallery from all remaining chat entry points with full media permission denied', async () => {
    const { ctx, ImagePicker } = pickerHarness('android');
    expect(await ctx.pickGalleryAssets(4)).toEqual([]);
    await ctx.pickWallpaperPhoto();
    await ctx.openGallery();
    expect(ImagePicker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(3);
    expect(isSystemPickerActive()).toBe(false);
    expect(ctx.setMessage).not.toHaveBeenCalled();
    ImagePicker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file://selected.jpg' }] });
    expect(await ctx.pickGalleryAssets(4)).toEqual([{ uri: 'file://selected.jpg' }]);
    expect(ImagePicker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
  });

  it('removes room-icon picker while preserving iOS permission flow', async () => {
    expect(screen).not.toContain('pickRoomIconPhoto');
    expect(screen).not.toContain('setRoomIconPhoto');
    const ios = pickerHarness('ios');
    await expect(ios.ctx.pickGalleryAssets(4)).rejects.toThrow('Photo permission was not granted.');
    expect(ios.ImagePicker.requestMediaLibraryPermissionsAsync).toHaveBeenCalledOnce();
    expect(ios.ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
  });
});
