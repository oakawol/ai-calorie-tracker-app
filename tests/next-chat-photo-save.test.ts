import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import ts from 'typescript';
const read = (file: string) => readFileSync(file, 'utf8');
const compile = (s: string) => ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
describe('chat photo original actions', () => {
  for (const action of ['save','share'] as const) it('does not use stale local URI or require preview for '+action, async () => {
    const screen=read('client/screens/RoomChatScreen.tsx');
    const code=screen.slice(screen.indexOf('  const runImageAction ='),screen.indexOf('  const visibleRooms ='));
    const message={id:'m',localUri:'file:///stale.jpg',mimeType:'image/jpeg'};
    const downloadRoomOriginal=vi.fn(async()=> 'file:///original.jpg');
    const roomImageFileInfo=vi.fn(async()=>{throw Error('preview unavailable')});
    const saveRoomImageToGallery=vi.fn(async()=> 'saved');
    const shareRoomImage=vi.fn(async()=>{});
    let work:Promise<void>|undefined;
    const scope={activeRoom:{id:'r'},captureAccount:()=> 'owner',activeRoomRef:{current:'r'},openRoomTokenRef:{current:1},screenFocusedRef:{current:true},showAiChatRef:{current:false},AppState:{currentState:'active'},latestLiveMessage:()=>message,setActionFor:vi.fn(),isCapturedAccountCurrent:()=>true,act:(fn:()=>Promise<void>)=>{work=fn()},roomImageLocalInfo:async(uri:string)=>({uri,mimeType:'image/jpeg'}),downloadRoomOriginal,roomImageFileInfo,resolveRoomImageMimeType:()=> 'image/jpeg',saveRoomImageToGallery,shareRoomImage,showToast:vi.fn()};
    const run=new Function(...Object.keys(scope),compile(code)+';return runImageAction')(...Object.values(scope));
    run(message,action); await work;
    expect(roomImageFileInfo).not.toHaveBeenCalled();expect(downloadRoomOriginal).toHaveBeenCalledOnce();
    expect(action==='save'?saveRoomImageToGallery:shareRoomImage).toHaveBeenCalledWith('file:///original.jpg','image/jpeg',expect.any(Function));
  });
  for (const os of ['android','ios']) it('save without modern Android read permission; retain iOS permission path '+os, async()=>{
    const requestPermissionsAsync=vi.fn(async()=>({granted:false}));
    const saveToLibraryAsync=vi.fn(async()=>{});
    const deps:Record<string,unknown>={
      'react-native':{Platform:{OS:os,Version:35}},
      'expo-modules-core':{requireOptionalNativeModule:()=>({})},
      '../../shared/systemPicker':{withSystemPicker:(fn:()=>unknown)=>fn()},
      'expo-media-library':{requestPermissionsAsync,saveToLibraryAsync},
    };
    const exports:Record<string,any>={};
    new Function('exports','require',compile(read('src/lib/roomImageActions.ts')))(exports,(name:string)=>deps[name]);
    await expect(exports.saveRoomImageToGallery('file:///p.jpg','image/jpeg')).resolves.toBe('saved');
    expect(requestPermissionsAsync).toHaveBeenCalledTimes(os==='android'?0:1);
    expect(saveToLibraryAsync).toHaveBeenCalledOnce();
  });
});
