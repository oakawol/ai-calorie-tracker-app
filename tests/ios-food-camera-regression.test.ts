import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { createFoodCameraSession, openFoodGallery } from '../client/foodCameraSession';

const source = readFileSync('client/FoodCamera.tsx', 'utf8');

function deferred<T>() {
  let resolve!: (result: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

/** Uses the actual callback bodies with native photo, permission and image
 * preparation mocked; no iOS device or server calls in these regressions. */
function cameraHarness(platform = 'ios') {
  const photo = { uri: 'file://selected.jpg', width: 640, height: 480 };
  const native = deferred<typeof photo>();
  const prep = vi.fn(async () => 'prepared');
  const launch = vi.fn(async (): Promise<{ canceled: boolean; assets: typeof photo[] }> => ({ canceled: true, assets: [] }));
  const request = vi.fn(async () => ({ granted: false }));
  const appState = { currentState: 'active' };
  const session = createFoodCameraSession(true);
  const captured = { base64: 'old', dataUri: 'old-uri' };
  const setCaptured = vi.fn(), setGalleryFirst = vi.fn(), onAnalyze = vi.fn();
  const selectedPhoto = { current: captured };
  const noop = () => undefined;
  const context = vm.createContext({
    Platform: { OS: platform }, AppState: appState, session, openFoodGallery,
    ImagePicker: { launchImageLibraryAsync: launch, requestMediaLibraryPermissionsAsync: request,
      UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' } },
    preparePhotoBase64: prep, makeCapturedPhoto: (payload: string) => ({ base64: payload }),
    permissionPending: { current: null }, initialGalleryPending: { current: true }, captured, selectedPhoto,
    cameraActive: true, cameraReadyRef: { current: true },
    cameraRef: { current: { takePictureAsync: () => native.promise } },
    setBusy: noop, setPreparing: noop, setError: noop, setLastThumb: noop,
    hapticButtonPress: noop, hapticTabSelect: noop, hapticStrongSelection: noop,
    Keyboard: { dismiss: noop }, resetPreviewTransform: noop,
    setCaptured, setGalleryFirst, onAnalyze,
  });
  const start = source.indexOf('  const pickGallery = async () => {');
  const end = source.indexOf('  const close = () => {', start);
  expect(start).toBeGreaterThan(-1); expect(end).toBeGreaterThan(start);
  const { outputText } = ts.transpileModule(source.slice(start, end)
    + '\nObject.assign(globalThis, { pickGallery, capture, analyze, retake });',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } });
  vm.runInContext(outputText, context);
  const action = context as unknown as {
    pickGallery(): Promise<void>; capture(): Promise<void>; analyze(): void; retake(): void;
  };
  return { action, session, request, launch, native, photo, prep, appState, setCaptured, setGalleryFirst, onAnalyze };
}

describe('Native scanner camera and picker lifecycle', () => {
  it('lets iOS choose one image without full Photos permission and stays in Gallery on cancel', async () => {
    const h = cameraHarness();
    await h.action.pickGallery();
    expect(h.request).not.toHaveBeenCalled();
    expect(h.launch).toHaveBeenCalledWith(expect.objectContaining({ mediaTypes: ['images'], allowsEditing: false }));
    expect(h.setGalleryFirst).not.toHaveBeenCalled();
    expect(h.session.busy()).toBe(false);
    expect(h.setCaptured).not.toHaveBeenCalled();
    expect(source).toContain('Use camera instead');
  });

  it('opens the Android system picker and prepares one selected photo without broad storage authorization', async () => {
    const h = cameraHarness('android');
    h.launch.mockResolvedValueOnce({ canceled: false, assets: [h.photo] });
    await h.action.pickGallery();
    expect(h.request).not.toHaveBeenCalled();
    expect(h.launch).toHaveBeenCalledWith(expect.objectContaining({ mediaTypes: ['images'], allowsEditing: false }));
    expect(h.prep).toHaveBeenCalledWith(h.photo.uri, 640, 480, undefined, undefined);
    expect(h.setCaptured).toHaveBeenCalledWith({ base64: 'prepared' });
    expect(h.session.busy()).toBe(false);
  });

  it('does not accept an Android picker result after its modal has closed', async () => {
    const h = cameraHarness('android');
    const result = deferred<{ canceled: boolean; assets: typeof h.photo[] }>();
    h.launch.mockReturnValueOnce(result.promise);
    const picking = h.action.pickGallery();
    h.session.close();
    result.resolve({ canceled: false, assets: [h.photo] });
    await picking;
    expect(h.prep).not.toHaveBeenCalled();
    expect(h.setCaptured).not.toHaveBeenCalled();
  });

  it('does not launch or accept stale system picker work after closing', async () => {
    const permission = deferred<{ granted: boolean }>();
    const launch = vi.fn(async () => ({ canceled: false }));
    let alive = true;
    const open = openFoodGallery({ platform: 'other', isCurrent: () => alive, requestPermission: () => permission.promise, launch });
    alive = false;
    permission.resolve({ granted: true });
    expect(await open).toEqual({ status: 'stale' });
    expect(launch).not.toHaveBeenCalled();
    alive = true;
    const result = deferred<{ canceled: boolean }>();
    const picking = openFoodGallery({ platform: 'ios', isCurrent: () => alive, requestPermission: vi.fn(), launch: () => result.promise });
    alive = false;
    result.resolve({ canceled: false });
    expect(await picking).toEqual({ status: 'stale' });
  });

  it('does not compress a shutter result delivered while iOS is backgrounded', async () => {
    const h = cameraHarness();
    const taking = h.action.capture();
    h.appState.currentState = 'background';
    h.native.resolve(h.photo);
    await taking;
    expect(h.prep).not.toHaveBeenCalled();
    expect(h.setCaptured).not.toHaveBeenCalled();
    expect(h.session.busy()).toBe(false);
  });

  it('suppresses dismissed capture through preparation while leaving gallery operations intact', async () => {
    const h = cameraHarness();
    const preparing = deferred<string>();
    h.prep.mockReturnValueOnce(preparing.promise);
    const taking = h.action.capture();
    h.native.resolve(h.photo);
    await vi.waitFor(() => expect(h.prep).toHaveBeenCalled());
    expect(h.session.interruptCapture()).toBe(true);
    const gallery = h.session.begin('gallery')!;
    expect(h.session.interruptCapture()).toBe(false);
    preparing.resolve('prepared');
    await taking;
    expect(h.setCaptured).not.toHaveBeenCalled();
    expect(h.session.isCurrent(gallery)).toBe(true);
  });

  it('preserves the retained preview when the iOS replacement picker is canceled', async () => {
    const h = cameraHarness();
    await h.action.pickGallery();
    expect(h.setCaptured).not.toHaveBeenCalled();
    h.action.analyze();
    expect(h.onAnalyze).toHaveBeenCalledWith('old', 'old-uri');
    expect(source).toContain('onPress={galleryFirst ? () => void pickGallery() : retake}');
  });

  it('rejects stale preview analyze events dispatched just after Retake', () => {
    const h = cameraHarness();
    h.action.retake();
    h.action.analyze();
    expect(h.setCaptured).toHaveBeenCalledWith(null);
    expect(h.onAnalyze).not.toHaveBeenCalled();
    expect(h.session.busy()).toBe(false);
  });

  it('silently refreshes the camera status on return from native Settings', () => {
    expect(source).toMatch(/!wasActive && cameraActive && !galleryFirst && !captured[\s\S]{0,235}refreshPermission\(\)/);
    expect(source).toContain('useCameraPermissions()');
  });
});
