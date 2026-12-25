import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {VideoUploadRecord} from '../shared/videoUpload';
const state=vi.hoisted(()=>({storage:new Map<string,string>(),exists:false,open:vi.fn(),removed:[] as string[]}));
vi.mock('react-native',()=>({Platform:{OS:'android'}}));
vi.mock('expo-file-system',()=>({File:class{get exists(){return state.exists} open(){state.open();throw new Error(state.exists?'EIO':'ENOENT');}},Paths:{}}));
vi.mock('@react-native-async-storage/async-storage',()=>({default:{getItem:async(k:string)=>state.storage.get(k)??null,setItem:async(k:string,v:string)=>{state.storage.set(k,v)},removeItem:async(k:string)=>{state.storage.delete(k)}}}));
vi.mock('../src/lib/oracleAuth',()=>({CALORIE_API_URL:'https://example.test',oracleSessionToken:async()=> 'token'}));
vi.mock('../src/lib/chatMediaCache',()=>({activeChatMediaCacheAccount:()=> 'owner'}));
vi.mock('../src/lib/roomOfflineQueue',()=>({clearPendingMessageUnsends:async()=>{},isPermanentPendingUnsendFailure:()=>false,persistQueuedFile:async()=>'',recordPendingMessageUnsends:async()=>{},removeQueuedFile:async(uri:string)=>{state.removed.push(uri)}}));
const key='reshape.videoUploads.owner.v1';
const record=(uri='file:///documents/room-queue/voice-video.mp4'):VideoUploadRecord=>({accountId:'owner',roomId:'room',clientMessageId:'vid',uploadId:'upload',sourceUri:uri,sourceBytes:1024,mimeType:'video/mp4',fileName:'video.mp4',caption:'',durationMs:1000,quality:'best',state:'paused',pausedByUser:true,bytesUploaded:0,receivedParts:[],partCount:1,attempts:0,createdAt:1,updatedAt:1});
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();state.storage.clear();state.exists=false;state.open.mockClear();state.removed.length=0;});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
function network(received:number[]){
 return vi.fn(async(url:string)=>new Response(JSON.stringify(url.endsWith('/complete')?{message:{id:'landed'}}:{uploadId:'upload',partUrls:['https://example.test/part'],receivedParts:received}),{status:200}));
}
describe('missing durable queued video source',()=>{
 it('stops auto retry across time/reconcile, persisted failure remains manual-retryable',async()=>{
   const initial=record();state.storage.set(key,JSON.stringify([initial]));const fetch=network([]);vi.stubGlobal('fetch',fetch);
   const q=await import('../src/lib/videoUploadQueue');await q.resumeVideoUpload(initial);
   const live=(await q.loadVideoUploads('owner'))[0]!;
   expect(live.state).toBe('failed');expect(q.isMissingVideoUploadSource(live)).toBe(true);expect(q.isPermanentVideoUploadFailure(live)).toBe(true);
   expect(live.error).toContain('saved video file is missing');expect(state.open).not.toHaveBeenCalled();expect(state.removed).toEqual([]);
   const calls=fetch.mock.calls.length;await vi.advanceTimersByTimeAsync(180000);await q.reconcileVideoUploads('owner');expect(fetch).toHaveBeenCalledTimes(calls);
   vi.resetModules();const reopened=await import('../src/lib/videoUploadQueue');await reopened.reconcileVideoUploads('owner');expect(fetch).toHaveBeenCalledTimes(calls);
   await reopened.resumeVideoUpload((await reopened.loadVideoUploads('owner'))[0]!);expect(fetch.mock.calls.length).toBeGreaterThan(calls);expect(reopened.isMissingVideoUploadSource((await reopened.loadVideoUploads('owner'))[0]!)).toBe(true);
 });
 it('all server parts already present can complete even when the local source disappeared',async()=>{
   const initial={...record(),receivedParts:[1],bytesUploaded:1024};state.storage.set(key,JSON.stringify([initial]));const fetch=network([1]);vi.stubGlobal('fetch',fetch);
   const q=await import('../src/lib/videoUploadQueue');await q.resumeVideoUpload(initial);
   expect((await q.loadVideoUploads('owner'))[0]?.state).toBe('done');expect(state.open).not.toHaveBeenCalled();expect(fetch.mock.calls.some(call=>call[0].endsWith('/complete'))).toBe(true);
 });
 for(const owned of [true,false]) it('generic or non-owned local open error remains retryable (owned='+owned+')',async()=>{
   state.exists=owned;const initial=record(owned?undefined:'file:///temporary.mp4');state.storage.set(key,JSON.stringify([initial]));vi.stubGlobal('fetch',network([]));
   const q=await import('../src/lib/videoUploadQueue');await q.resumeVideoUpload(initial);const live=(await q.loadVideoUploads('owner'))[0]!;
   expect(live.state).toBe('failed');expect(q.isMissingVideoUploadSource(live)).toBe(false);expect(q.isPermanentVideoUploadFailure(live)).toBe(false);expect(state.open).toHaveBeenCalledOnce();await q.pauseVideoUpload(live);
 });
});
