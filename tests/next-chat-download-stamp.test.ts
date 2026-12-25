import { readFileSync } from 'node:fs';
import { describe,it,expect,vi } from 'vitest';
import ts from 'typescript';
const s = readFileSync('src/lib/roomChat.ts','utf8');
const compile=(code:string)=>ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
function deferred<T>() { let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r}); return {promise,resolve}; }
function fixture(kind:'original'|'document'|'voice', size=0) {
 const code = (kind==='voice'
   ? s.slice(s.indexOf('export async function roomVoiceFileUri('), s.indexOf('export interface RoomSocket'))
   : s.slice(s.indexOf('export async function downloadRoomOriginal('),s.indexOf('// With at, only messages')))
   .replaceAll('export async function','async function').replaceAll("import('expo-file-system')",'load()');
 let stamp=0;
 class File { exists=true;size=size;uri='file:///existing'; }
 const pending=deferred<{File:typeof File}>();
 const roomMediaDownload=vi.fn(async()=>({bytes:new Uint8Array([1,2,3])}));
 const scope={activeChatMediaCacheAccount:()=> 'a',downloadStamp:()=>stamp,downloadStillValid:(_r:string,_m:string,_a:string,v:number)=>v===stamp,dedupRoomFileDownload:(_key:string,fn:()=>Promise<string>)=>fn(),load:()=>pending.promise,roomDownloadDirectory:()=>({}),roomVoiceDirectory:()=>({}),classifyRoomMediaFile:()=>null,roomMediaDownload,validateRoomDownloadedPayload:vi.fn(),writeRoomFileAtomic:async()=> 'file:///fresh'};
 const name=kind==='voice'?'roomVoiceFileUri':kind==='document'?'downloadRoomDocument':'downloadRoomOriginal';
 const run=new Function(...Object.keys(scope),compile(code)+';return '+name)(...Object.values(scope));
 return {run:()=>run('r',{id:'m',bytes:0}),load:()=>pending.resolve({File}),invalidate:()=>{stamp++},roomMediaDownload};
}
describe('private download before lazy import',()=>{
 for(const kind of ['original','document','voice'] as const){
  it('cleanup during import aborts '+kind,async()=>{
   const f=fixture(kind); const job=f.run(); f.invalidate();f.load();
   await expect(job).rejects.toThrow('deleted'); expect(f.roomMediaDownload).not.toHaveBeenCalled();
  });
  it('zero-byte cached '+kind+' with unknown length is not trusted',async()=>{
   const f=fixture(kind);const job=f.run();f.load();
   await expect(job).resolves.toBe('file:///fresh');expect(f.roomMediaDownload).toHaveBeenCalledOnce();
  });
 }
 it('does not start HTTP after token lookup if message invalidated',async()=>{
  const code=s.slice(s.indexOf('export async function roomMediaDownload('),s.indexOf('async function fetchRoomVideoSource(')).replace('export async function','async function');
  const token=deferred<string>();let current=true;const downloadRoomFile=vi.fn();
  const run=new Function('oracleSessionToken','downloadRoomFile','CALORIE_API_URL',compile(code)+';return roomMediaDownload')(()=>token.promise,downloadRoomFile,'https://test.invalid');
  const job=run('r','m','original',()=>current);current=false;token.resolve('owner');
  await expect(job).rejects.toThrow('deleted');expect(downloadRoomFile).not.toHaveBeenCalled();
 });
});
