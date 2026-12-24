import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { roomWallpaperPreferenceKey, readRoomWallpaperPreference, sharedWallpaperVisible, selectionWritesShared, type WallpaperSelection } from '../shared/chatWallpaperPreference';

const source = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const pickerSource = readFileSync('client/ChatWallpaperPicker.tsx', 'utf8');
const operationSource = source.slice(source.indexOf('  const wallpaperSessionCurrent ='), source.indexOf('  // One merge path'));
function deferred<T>() {
  let resolve!: (value:T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
function harness() {
  const captured = { accountId: 'A', generation: 1 };
  const session = { roomId: 'r1', token: 7, wasSecret: true, key: 'pref-A-r1', captured };
  const context = {
    Error,
    wallpaperSessionRef: { current: session as typeof session | null },
    wallpaperVisibleRef: { current: true }, wallpaperBusyRef: { current: false },
    wallpaperPreferenceReady: true,
    wallpaperSelection: null as WallpaperSelection | null,
    wallpaperDraftPreference: { mode: 'clean', animation: false, dimness: 0.5 },
    activeRoomRef: { current: 'r1' }, openRoomTokenRef: { current: 7 }, accountCurrent: true, secretCurrent:true,
    captureAccount: () => captured,
    isCapturedAccountCurrent: () => context.accountCurrent,
    secretPickerStillOpen: () => context.secretCurrent,
    setWallpaperSelection: vi.fn((value:WallpaperSelection|null) => { context.wallpaperSelection = value; }),
    setWallpaperError:vi.fn(), setWallpaperBusy: vi.fn(), hapticButtonPress: vi.fn(),
    selectionWritesShared, roomsRef: { current: [{ id: 'r1' }, { id: 'r2' }] },
    setRoomWallpaperPreset: vi.fn(async (_room:string, _id:string) => ({ room:{ id:'r1', wallpaper:{kind:'preset'} }, message:{ id:'m' } })),
    setRoomWallpaperPhoto: vi.fn(async (_room:string, _mime:string, _bytes:string) => ({ room:{ id:'r1', wallpaper:{kind:'photo'} }, message:{ id:'m' } })),
    applyRooms: vi.fn(), mergeRoomSnapshotFields: (_room: unknown, result:unknown) => result,
    setMessages: vi.fn(), insertMessageInOrder: vi.fn(),
    saveRoomWallpaperPreference: vi.fn(),
    discardWallpaperDraft: vi.fn(() => { context.wallpaperSessionRef.current = null; context.wallpaperVisibleRef.current = false; context.wallpaperSelection = null; context.wallpaperBusyRef.current = false; }),
    Platform: { OS: 'android' },
    withSystemPicker: <T>(action:()=>Promise<T>)=>action(),
    ImagePicker: { requestMediaLibraryPermissionsAsync: vi.fn(async()=>({granted:true})),
      launchImageLibraryAsync: vi.fn(async ():Promise<{canceled:boolean; assets:{uri:string;width:number;height:number;exif:unknown}[]}> => ({canceled:false, assets:[{uri:'file://local.jpg',width:1600,height:1000,exif:{orientation:6}}]})) },
    preparePhotoBase64: vi.fn(async ()=> 'stripped-jpeg'),
  };
  const code = ts.transpileModule(operationSource + '\nObject.assign(globalThis,{selectWallpaperDraft,applyWallpaperDraft,pickWallpaperPhoto});', {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(code, context);
  return context as typeof context & {
    selectWallpaperDraft(selection:WallpaperSelection|null):void;
    applyWallpaperDraft():Promise<void>;
    pickWallpaperPhoto():Promise<void>;
  };
}

describe('wallpaper draft and shared commit', () => {
  it('preset selection and Back are local draft only; confirm writes exactly once', async()=>{
    const ctx=harness();
    ctx.selectWallpaperDraft({kind:'preset',id:'premium-aurora'});
    ctx.selectWallpaperDraft(null);
    expect(ctx.setRoomWallpaperPreset).not.toHaveBeenCalled();
    expect(ctx.saveRoomWallpaperPreference).not.toHaveBeenCalled();
    ctx.selectWallpaperDraft({kind:'preset',id:'premium-ocean'});
    await Promise.all([ctx.applyWallpaperDraft(),ctx.applyWallpaperDraft()]);
    expect(ctx.setRoomWallpaperPreset).toHaveBeenCalledExactlyOnceWith('r1','premium-ocean');
    expect(ctx.applyRooms).toHaveBeenCalledOnce();
    expect(ctx.saveRoomWallpaperPreference).toHaveBeenCalledExactlyOnceWith('pref-A-r1',{mode:'shared',dimness:0.5,animation:false});
    expect(ctx.discardWallpaperDraft).toHaveBeenCalledOnce();
  });
  it('photo is oriented and stripped into a local preview and never uploaded before Apply',async()=>{
    const ctx=harness();
    await ctx.pickWallpaperPhoto();
    expect(ctx.preparePhotoBase64).toHaveBeenCalledExactlyOnceWith('file://local.jpg',1600,1000,1600,{orientation:6});
    expect(ctx.ImagePicker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
    expect(ctx.wallpaperSelection).toEqual({kind:'photo',base64:'stripped-jpeg'});
    expect(ctx.setRoomWallpaperPhoto).not.toHaveBeenCalled();
    await ctx.applyWallpaperDraft();
    expect(ctx.setRoomWallpaperPhoto).toHaveBeenCalledExactlyOnceWith('r1','image/jpeg','stripped-jpeg');
  });
  it('a failed shared mutation retains draft and never commits local settings or room data',async()=>{
    const ctx=harness();
    ctx.selectWallpaperDraft({kind:'preset',id:'premium-rain'});
    ctx.setRoomWallpaperPreset.mockRejectedValueOnce(new Error('Network unavailable'));
    await ctx.applyWallpaperDraft();
    expect(ctx.wallpaperSelection).toEqual({kind:'preset',id:'premium-rain'});
    expect(ctx.applyRooms).not.toHaveBeenCalled();
    expect(ctx.saveRoomWallpaperPreference).not.toHaveBeenCalled();
    expect(ctx.discardWallpaperDraft).not.toHaveBeenCalled();
    expect(ctx.setWallpaperError).toHaveBeenCalledWith('Network unavailable');
    expect(ctx.wallpaperBusyRef.current).toBe(false);
  });
  it('switching rooms during photo preparation discards late preview',async()=>{
    const ctx=harness();
    const encode=deferred<string>();
    ctx.preparePhotoBase64.mockReturnValueOnce(encode.promise);
    const pending=ctx.pickWallpaperPhoto();
    await Promise.resolve(); await Promise.resolve();
    ctx.activeRoomRef.current='r2';ctx.openRoomTokenRef.current+=1;
    encode.resolve('late');
    await pending;
    expect(ctx.setWallpaperSelection).not.toHaveBeenCalled();
    expect(ctx.setRoomWallpaperPhoto).not.toHaveBeenCalled();
  });
  it('account switch during explicit Apply does not merge response into the new account',async()=>{
    const ctx=harness();
    const network=deferred<{room:{id:string;wallpaper:{kind:string}};message:{id:string}}>();
    ctx.setRoomWallpaperPreset.mockReturnValueOnce(network.promise);
    ctx.selectWallpaperDraft({kind:'preset',id:'premium-rain'});
    const pending=ctx.applyWallpaperDraft();
    ctx.accountCurrent=false;
    network.resolve({room:{id:'r1',wallpaper:{kind:'preset'}},message:{id:'m'}});
    await pending;
    expect(ctx.applyRooms).not.toHaveBeenCalled();
    expect(ctx.setMessages).not.toHaveBeenCalled();
    expect(ctx.saveRoomWallpaperPreference).not.toHaveBeenCalled();
  });
  it('local Clean and Show shared never mutate server wallpaper',async()=>{
    for(const kind of ['clean','shared'] as const) {
      const ctx=harness();
      ctx.selectWallpaperDraft({kind});
      await ctx.applyWallpaperDraft();
      expect(ctx.setRoomWallpaperPreset).not.toHaveBeenCalled();
      expect(ctx.setRoomWallpaperPhoto).not.toHaveBeenCalled();
      expect(ctx.saveRoomWallpaperPreference).toHaveBeenCalledExactlyOnceWith('pref-A-r1',{mode:kind,dimness:0.5,animation:false});
    }
  });
  it('new premium themes default shared, explicit Clean wins, historical themes/photos do not change by default',()=>{
    const premium={kind:'preset',id:'premium-ocean'}, classic={kind:'preset',id:'aurora'}, photo={kind:'photo'};
    expect(sharedWallpaperVisible(null,null,premium)).toBe(true);
    expect(sharedWallpaperVisible(null,{showShared:false},premium)).toBe(false);
    expect(sharedWallpaperVisible({mode:'clean',dimness:0,animation:true},{showShared:true},premium)).toBe(false);
    expect(sharedWallpaperVisible({mode:'shared',dimness:0,animation:true},{showShared:false},photo)).toBe(true);
    expect(sharedWallpaperVisible(null,null,classic)).toBe(false);
    expect(sharedWallpaperVisible(null,null,photo)).toBe(false);
    expect(sharedWallpaperVisible(null,{showShared:true},classic)).toBe(true);
    expect(readRoomWallpaperPreference('{bad')).toBeNull();
    expect(readRoomWallpaperPreference('{"mode":"shared","dimness":5,"animation":false}')).toEqual({mode:'shared',dimness:1,animation:false});
    expect(roomWallpaperPreferenceKey('a:b','c')).not.toBe(roomWallpaperPreferenceKey('a','b:c'));
  });
  it('12 static thumbnail surfaces, fixed sample conversation and explicit apply action are wired',()=>{
    expect(pickerSource).toContain('PREMIUM_CHAT_THEMES.map');
    expect(pickerSource).toContain('<ChatWallpaperArtwork theme={theme} thumbnail');
    expect(pickerSource).toContain('Sample conversation');
    expect(pickerSource).toContain('premiumBubbleColors(theme, own)');
    expect(pickerSource).toContain('groupedTextBubbleCorners(own, true, true)');
    expect(pickerSource).toContain('Apply for everyone');
    expect(pickerSource).toContain('Apply on this device');
    expect(pickerSource).not.toContain('setRoomWallpaper');
    expect(pickerSource).not.toContain('ANIMATED_CHAT_THEMES');
    expect(source).toContain("const activeThemeId = !showSharedWallpaper ? null : sharedWallpaper?.kind === 'preset' ? sharedWallpaper.id : null");

  });
});
