import { readFileSync } from 'node:fs';
import { it,expect,vi,describe,afterEach } from 'vitest';
import ts from 'typescript';
import {roomImageExtension} from '../shared/roomImage';
const code=ts.transpileModule(readFileSync('src/lib/roomPhotoActions.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
function fixture(){
 const files=new Map<string,number>();
 let uri='',settle!:(v:{status:number})=>void;
 const native=new Promise<{status:number}>(r=>settle=r);
 const cancel=vi.fn(()=>new Promise<void>(()=>{}));
 const save=vi.fn(async()=>undefined),deleteAsync=vi.fn(async(path:string)=>{files.delete(path)});
 const fs={cacheDirectory:'file:///cache/',getInfoAsync:async(path:string)=>({exists:files.has(path),size:files.get(path),isDirectory:false}),deleteAsync,
  createDownloadResumable:(_url:string,path:string)=>{uri=path;return {downloadAsync:()=>native,cancelAsync:cancel}}};
 const deps:Record<string,unknown>={
   'react-native':{Platform:{OS:'android',Version:35}},'../../shared/roomImage':{roomImageExtension},
   './roomChat':{roomMediaCachedUriSync:()=>null,roomOriginalSource:async()=>({uri:'test',headers:{}})},
   '../../shared/systemPicker':{withSystemPicker:(fn:()=>unknown)=>fn()},'./roomImageActions':{shareRoomImage:vi.fn()},
   'expo-modules-core':{requireOptionalNativeModule:()=>({})},
   'expo-media-library':{requestPermissionsAsync:vi.fn(),saveToLibraryAsync:save},
   'expo-file-system/legacy':fs,
 };
 const exports:Record<string,any>={};new Function('exports','require',code)(exports,(name:string)=>deps[name]);
 return {run:()=>exports.saveRoomPhotoWithProgress('r',{id:'m',bytes:0,mimeType:'image/jpeg'},()=>{}),cancel,save,files,deleteAsync,uri:()=>uri,settle};
}
afterEach(()=>vi.useRealTimers());
describe('photo save transfer',()=>{
 it('native transfer timeout releases Save and removes both partial and late file',async()=>{
  vi.useFakeTimers(); const f=fixture();const job=f.run();const failure=expect(job).rejects.toThrow('timed out');
  await vi.advanceTimersByTimeAsync(0);expect(f.uri()).not.toBe('');
  f.files.set(f.uri(),23);await vi.advanceTimersByTimeAsync(600000);await failure;
  expect(f.cancel).toHaveBeenCalledOnce();expect(f.save).not.toHaveBeenCalled();expect(f.files.size).toBe(0);
  f.files.set(f.uri(),5);f.settle({status:200});await vi.advanceTimersByTimeAsync(0);
  expect(f.files.size).toBe(0);expect(f.deleteAsync).toHaveBeenCalledTimes(2);
 });
 it('rejects HTTP 206 even if the original byte count is unknown',async()=>{
  const f=fixture();const job=f.run();await vi.waitFor(()=>expect(f.uri()).not.toBe(''));
  f.files.set(f.uri(),23);f.settle({status:206});await expect(job).rejects.toThrow('could not be downloaded');expect(f.save).not.toHaveBeenCalled();expect(f.files.size).toBe(0);
 });
});
