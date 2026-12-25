import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VideoUploadRecord } from '../shared/videoUpload';

const state = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  sessions: [] as string[],
  resolves: [] as (() => void)[],
  removed: [] as string[],
  pending: new Set<string>(),
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-file-system', () => ({ File: class { size=1024; }, Paths: {} }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async (key: string) => state.storage.get(key) ?? null,
    setItem: async (key: string, value: string) => { state.storage.set(key, value); },
    removeItem: async (key: string) => { state.storage.delete(key); } },
}));
vi.mock('../src/lib/oracleAuth', () => ({
  CALORIE_API_URL: 'https://example.test', oracleSessionToken: async () => 'token',
}));
vi.mock('../src/lib/chatMediaCache', () => ({ activeChatMediaCacheAccount: () => 'owner' }));
vi.mock('../src/lib/roomOfflineQueue', () => ({
  clearPendingMessageUnsends: async (_owner:string, items:{messageId:string}[]) => { items.forEach(item=>state.pending.delete(item.messageId)); },
  isPermanentPendingUnsendFailure: () => false, persistQueuedFile: async (_source: string, id: string) => 'file:///room-queue/' + id + '.mp4',
  recordPendingMessageUnsends: async (_owner:string, items:{messageId:string}[]) => { items.forEach(item=>state.pending.add(item.messageId)); }, removeQueuedFile: async (uri: string) => { state.removed.push(uri); },
}));

const makeRecord = (id: string): VideoUploadRecord => ({
  accountId: 'owner', roomId: id, clientMessageId: id, sourceUri: 'file:///video.mp4',
  sourceBytes: 1024, mimeType: 'video/mp4', fileName: 'video.mp4', caption: '',
  durationMs: 1000, quality: 'best', state: 'preparing', pausedByUser: false,
  bytesUploaded: 0, receivedParts: [], partCount: 1, attempts: 0, createdAt: 1, updatedAt: 1,
});

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('bounded foreground video uploads', () => {
  it('starts only two sessions and retains pause when a session arrives late', async () => {
    vi.resetModules();
    const records = ['a', 'b', 'c'].map(makeRecord);
    state.storage.set('reshape.videoUploads.owner.v1', JSON.stringify(records));
    state.sessions.length = 0;
    state.resolves.length = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const id = url.split('/')[4]!;
      state.sessions.push(id);
      return new Promise<Response>(resolve => state.resolves.push(() => resolve(new Response(JSON.stringify({
        uploadId: id, partUrls: ['https://example.test/part'], receivedParts: [],
      }), { status: 201 }))));
    }));
    const queue = await import('../src/lib/videoUploadQueue');
    await queue.reconcileVideoUploads('owner');
    await vi.waitFor(() => expect(state.sessions).toHaveLength(2));
    await queue.pauseVideoUpload(records[0]!);
    state.resolves[0]!();
    await vi.waitFor(() => expect(state.sessions).toHaveLength(3));
    const live = await queue.loadVideoUploads('owner');
    expect(live.find(record => record.clientMessageId === 'a')).toMatchObject({
      state: 'paused', pausedByUser: true, uploadId: 'a',
    });
    await queue.pauseVideoUpload(records[1]!);
    await queue.pauseVideoUpload(records[2]!);
    state.resolves[1]!(); state.resolves[2]!();
    await vi.waitFor(async () => expect((await queue.loadVideoUploads('owner')).every(record => record.pausedByUser)).toBe(true));
  });
});

it('concurrent starts persist both queued records', async () => {
  vi.resetModules();
  state.storage.clear();
  // Hold upload requests so only the enqueue/metadata commit is exercised.
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
  const queue = await import('../src/lib/videoUploadQueue');
  await queue.loadVideoUploads('owner');
  const base = {accountId:'owner',roomId:'room',fileUri:'file:///source.mp4',fileSize:1024,mimeType:'video/mp4',fileName:'video.mp4',caption:'',durationMs:1000};
  await Promise.all([queue.startVideoUpload({...base,clientMessageId:'one'}),queue.startVideoUpload({...base,clientMessageId:'two'})]);
  expect((await queue.loadVideoUploads('owner')).map(m=>m.clientMessageId).sort()).toEqual(['one','two']);
  expect(JSON.parse(state.storage.get('reshape.videoUploads.owner.v1')!).map((m:VideoUploadRecord)=>m.clientMessageId).sort()).toEqual(['one','two']);
});


it('expired uploaded session recreates with the same client message id', async () => {
  vi.resetModules();
  const old={...makeRecord('expired'),uploadId:'old',receivedParts:[1],bytesUploaded:1024,state:'processing' as const};
  state.storage.set('reshape.videoUploads.owner.v1',JSON.stringify([old]));
  const calls: string[]=[];
  vi.stubGlobal('fetch',vi.fn(async (url:string,init?:RequestInit)=>{
    calls.push(url);
    if (url.endsWith('/old') || url.endsWith('/old/complete')) return new Response(JSON.stringify({error:'Video upload not found'}),{status:404});
    if(url.endsWith('/messages/video-uploads')) {
      expect(JSON.parse(init!.body as string).clientMessageId).toBe('expired');
      return new Response(JSON.stringify({uploadId:'new',partUrls:['https://example.test/part'],receivedParts:[1]}),{status:201});
    }
    if(url.endsWith('/new/complete')) return new Response(JSON.stringify({message:{id:'new-message'}}),{status:200});
    throw new Error('unexpected '+url);
  }));
  const queue=await import('../src/lib/videoUploadQueue');
  await queue.reconcileVideoUploads('owner');
  await vi.waitFor(()=>expect(calls.some(url=>url.endsWith('/new/complete'))).toBe(true));
  await vi.waitFor(async()=>expect((await queue.loadVideoUploads('owner'))[0]?.state).toBe('done'));
});


it('malformed HTTP 200 multipart completion keeps source and retries', async () => {
  vi.resetModules();
  vi.useFakeTimers();
  const old={...makeRecord('bad-ack'),uploadId:'old',receivedParts:[1],bytesUploaded:1024,state:'paused' as const,pausedByUser:true};
  state.storage.set('reshape.videoUploads.owner.v1',JSON.stringify([old]));
  state.removed.length=0;
  vi.stubGlobal('fetch',vi.fn(async()=>new Response('<html>proxy page</html>',{status:200})));
  const queue=await import('../src/lib/videoUploadQueue');
  await queue.resumeVideoUpload(old);
  let live=(await queue.loadVideoUploads('owner'))[0]!;
  expect(live.state).toBe('failed');
  expect(live.error).toContain('will retry automatically');
  expect(state.removed).toEqual([]);
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({message:{id:'landed'}}),{status:200})));
  await queue.resumeVideoUpload(live);
  live=(await queue.loadVideoUploads('owner'))[0]!;
  expect(live.state).toBe('done');
  expect(live.messageId).toBe('landed');
  expect(state.removed).toEqual([old.sourceUri]);
});


it('malformed video cancellation delete acknowledgement keeps landed unsend pending', async () => {
  vi.resetModules();
  state.pending.clear();
  const old={...makeRecord('cancel-landed'),uploadId:'old',receivedParts:[1],bytesUploaded:1024,state:'paused' as const,pausedByUser:true};
  state.storage.set('reshape.videoUploads.owner.v1',JSON.stringify([old]));
  let complete: ((response: Response)=>void)|undefined;
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    if(url.endsWith('/old/complete')) return new Promise<Response>(resolve=>{complete=resolve;});
    if(url.endsWith('/old') && init?.method==='DELETE') return new Response(JSON.stringify({error:'processing'}),{status:409});
    if(url.endsWith('/messages/landed') && init?.method==='DELETE') return new Response('<html>proxy</html>',{status:200});
    throw new Error('unexpected '+url);
  }));
  const queue=await import('../src/lib/videoUploadQueue');
  const running=queue.resumeVideoUpload(old);
  await vi.waitFor(()=>expect(complete).toBeTypeOf('function'));
  await queue.cancelVideoUpload(old);
  complete!(new Response(JSON.stringify({message:{id:'landed'}}),{status:200}));
  await running;
  expect(state.pending.has('landed')).toBe(true);
  expect(await queue.loadVideoUploads('owner')).toEqual([]);
});


it('uncertain cancelled completion survives restart, reconciles landed message, never restarts upload', async () => {
  vi.resetModules();
  state.pending.clear(); state.removed.length=0;
  const old={...makeRecord('uncertain-cancel'),uploadId:'old',receivedParts:[1],bytesUploaded:1024,state:'paused' as const,pausedByUser:true};
  state.storage.set('reshape.videoUploads.owner.v1',JSON.stringify([old]));
  let rejectComplete: ((error: Error)=>void)|undefined;
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    if(url.endsWith('/old/complete')) return new Promise<Response>((_resolve,reject)=>{rejectComplete=reject;});
    if(url.endsWith('/old') && init?.method==='DELETE') return new Response(JSON.stringify({error:'processing'}),{status:409});
    if(url.endsWith('/old')) return new Response(JSON.stringify({state:'processing'}),{status:200});
    throw new Error('unexpected '+url);
  }));
  let queue=await import('../src/lib/videoUploadQueue');
  const running=queue.resumeVideoUpload(old);
  await vi.waitFor(()=>expect(rejectComplete).toBeTypeOf('function'));
  await queue.cancelVideoUpload(old);
  rejectComplete!(new Error('lost response'));
  await running;
  expect(await queue.loadVideoUploads('owner')).toEqual([]);
  const raw=JSON.parse(state.storage.get('reshape.videoUploads.owner.v1')!);
  expect(raw).toEqual([expect.objectContaining({clientMessageId:'uncertain-cancel',state:'cancelled',uploadId:'old'})]);
  vi.resetModules();
  const calls: string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    calls.push((init?.method??'GET')+' '+url);
    if(url.endsWith('/old') && init?.method==='DELETE') return new Response(JSON.stringify({ok:true,state:'cancelled'}),{status:200});
    if(url.endsWith('/old')) return new Response(JSON.stringify({state:'cancelled',message:{id:'landed-after-cancel'}}),{status:200});
    if(url.endsWith('/messages/landed-after-cancel') && init?.method==='DELETE') return new Response(JSON.stringify({message:{id:'landed-after-cancel',deleted:true}}),{status:200});
    throw new Error('unexpected '+url);
  }));
  queue=await import('../src/lib/videoUploadQueue');
  await queue.reconcileVideoUploads('owner');
  expect(calls.some(call=>call.includes('/messages/landed-after-cancel'))).toBe(true);
  expect(calls.every(call=>!call.startsWith('POST'))).toBe(true);
  expect(state.pending.size).toBe(0);
  expect(JSON.parse(state.storage.get('reshape.videoUploads.owner.v1')!)).toEqual([]);
});
