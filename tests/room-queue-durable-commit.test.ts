import { beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { sortQueuedEntries } from '../shared/roomChatLogic';
import type { QueuedRoomEntry } from '../shared/roomChatLogic';

const state = vi.hoisted(() => ({
  data: new Map<string, string>(),
  failRead: false,
  failWrite: false,
  failAfterWrite: false,
  getItem: vi.fn(async (key: string) => {
    if (state.failRead) throw new Error('read failed');
    return state.data.get(key) ?? null;
  }),
  setItem: vi.fn(async (key: string, value: string) => {
    if (state.failWrite) throw new Error('write failed');
    state.data.set(key, value);
    if (state.failAfterWrite) throw new Error('bridge response lost');
  }),
  multiRemove: vi.fn(async (keys: string[]) => { keys.forEach(key => state.data.delete(key)); }),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: state.getItem, setItem: state.setItem, multiRemove: state.multiRemove },
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  state.data.clear();
  state.failRead = false;
  state.failWrite = false;
  state.failAfterWrite = false;
});

const key = 'reshape.roomQueue.owner';
const entry = (clientId: string, createdAt = 1): QueuedRoomEntry => ({
  clientId, roomId: 'room', kind: 'voice', text: '', createdAt, attempts: 0,
  fileUri: 'file:///room-queue/' + clientId + '.m4a', mimeType: 'audio/m4a',
  fileName: 'voice.m4a', durationMs: 1000,
});
const stored = (): QueuedRoomEntry[] => JSON.parse(state.data.get(key) ?? '[]');

it('failed strict enqueue cannot be sent from memory-only retry; same id commits once on retry', async () => {
  const q = await import('../src/lib/roomOfflineQueue');
  const note = entry('voice1');
  state.failWrite = true;
  expect(await q.commitRoomQueueEntries('owner', [note])).toBe('failed');
  state.failWrite = false;
  expect(await q.loadRoomQueue('owner')).toEqual([]);
  expect(await q.commitRoomQueueEntries('owner', [note])).toBe('committed');
  expect(await q.commitRoomQueueEntries('owner', [note])).toBe('committed');
  expect(stored().map(e => e.clientId)).toEqual(['voice1']);
  vi.resetModules();
  expect((await (await import('../src/lib/roomOfflineQueue')).loadRoomQueue('owner')).map(e => e.clientId)).toEqual(['voice1']);
});

it('write response lost after actual commit is recovered by readback', async () => {
  const q = await import('../src/lib/roomOfflineQueue');
  state.failAfterWrite = true;
  expect(await q.commitRoomQueueEntries('owner', [entry('voice1')])).toBe('committed');
  expect(stored().map(e => e.clientId)).toEqual(['voice1']);
});

it('unreadable storage is uncertain and must be retried with same id', async () => {
  const q = await import('../src/lib/roomOfflineQueue');
  const note = entry('voice1');
  state.failRead = true;
  expect(await q.commitRoomQueueEntries('owner', [note])).toBe('uncertain');
  expect(state.setItem).not.toHaveBeenCalled();
  state.failRead = false;
  expect(await q.commitRoomQueueEntries('owner', [note])).toBe('committed');
  expect(stored().map(e => e.clientId)).toEqual(['voice1']);
});

it('strict commit merges earlier ordinary failed saves and serializes with later save', async () => {
  const q = await import('../src/lib/roomOfflineQueue');
  state.failWrite = true;
  await q.saveRoomQueue('owner', [entry('prior', 1)]);
  state.failWrite = false;
  const commit = q.commitRoomQueueEntries('owner', [entry('media1', 2), entry('media2', 3)]);
  const save = q.saveRoomQueue('owner', [entry('later', 4)]);
  expect(await commit).toBe('committed');
  await save;
  expect(stored().map(e => e.clientId)).toEqual(['prior', 'media1', 'media2', 'later']);
});

it('account clear during strict write invalidates result and removes metadata', async () => {
  const q = await import('../src/lib/roomOfflineQueue');
  let writeStarted!: () => void;
  let release!: () => void;
  const started = new Promise<void>(r => { writeStarted = r; });
  const held = new Promise<void>(r => { release = r; });
  state.setItem.mockImplementationOnce(async (k, v) => {
    writeStarted();
    await held;
    state.data.set(k, v);
  });
  const commit = q.commitRoomQueueEntries('owner', [entry('voice1')]);
  await started;
  const clear = q.clearRoomQueueForAccount('owner');
  release();
  expect(await commit).toBe('invalidated');
  await clear;
  expect(stored()).toEqual([]);
});

it('cancellation during readback never reports a committed row', async () => {
  const q = await import('../src/lib/roomOfflineQueue');
  state.failAfterWrite = true;
  state.setItem.mockImplementationOnce(async (k, v) => {
    state.data.set(k, v);
    q.markQueueClientCancelled('voice1');
    throw new Error('lost response');
  });
  expect(await q.commitRoomQueueEntries('owner', [entry('voice1')])).toBe('invalidated');
  expect(await q.loadRoomQueue('owner')).toEqual([]);
});

it('ambiguous committed write plus failed readback retries identical id without duplication', async () => {
  const q = await import('../src/lib/roomOfflineQueue');
  const note = entry('voice1');
  state.setItem.mockImplementationOnce(async (k, v) => {
    state.data.set(k, v);
    state.failRead = true;
    throw new Error('bridge response lost');
  });
  expect(await q.commitRoomQueueEntries('owner', [note])).toBe('uncertain');
  state.failRead = false;
  expect(await q.commitRoomQueueEntries('owner', [note])).toBe('committed');
  expect(stored().map(e => e.clientId)).toEqual(['voice1']);
});

// Execute the actual screen publication path with the real serialized queue
// implementation and an in-memory native storage mock.
function screenQueuePublisher(q: typeof import('../src/lib/roomOfflineQueue'), initial: QueuedRoomEntry[]) {
  const source=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
  const start=source.indexOf('const persistQueue ='),end=source.indexOf('// Unsend landed messages',start);
  const code=ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const queueRef={current:initial},setQueue=vi.fn(),queueOwnerRef={current:'owner'},queueLoadedOwnerRef={current:'owner'};
  const scope={useCallback:(fn:unknown)=>fn,sortQueuedEntries,queueRef,setQueue,queueOwnerRef,queueLoadedOwnerRef,n:{user:{id:'owner'}},saveRoomQueue:q.saveRoomQueue,hasUnsettledRoomQueueSave:q.hasUnsettledRoomQueueSave};
  const publish=new Function(...Object.keys(scope),code+';return persistQueue;')(...Object.values(scope)) as (entries:QueuedRoomEntry[],options?:{alreadyCommitted:true})=>void;
  return {queueRef,setQueue,queueLoadedOwnerRef,publish};
}
it('20 strict voice sends with 100 existing entries need exactly 20 metadata writes, not 40',async()=>{
  const q=await import('../src/lib/roomOfflineQueue');
  const initial=Array.from({length:100},(_,i)=>entry('old'+i,i+1));
  await q.saveRoomQueue('owner',initial);
  const f=screenQueuePublisher(q,initial);state.getItem.mockClear();state.setItem.mockClear();
  for(let i=0;i<20;i++){
    const voice=entry('voice'+i,101+i);
    expect(await q.commitRoomQueueEntries('owner',[voice])).toBe('committed');
    f.publish([...f.queueRef.current,voice],{alreadyCommitted:true});
  }
  expect(state.getItem).toHaveBeenCalledTimes(20);
  expect(state.setItem).toHaveBeenCalledTimes(20);
  const writtenChars=state.setItem.mock.calls.reduce((total,call)=>total+call[1].length,0);
  expect(writtenChars).toBeGreaterThan(0);
  const normalized = (rows: QueuedRoomEntry[]) => rows.map(row => ({ ...row, original: !!row.original }));
  expect(normalized(stored())).toEqual(normalized(f.queueRef.current));expect(stored()).toHaveLength(120);
  expect(f.setQueue).toHaveBeenCalledTimes(20);
  const optimized=await q.loadRoomQueue('owner');
  // Replay the old second-save flow with the exact same seeded rows.
  state.data.clear();
  await q.saveRoomQueue('owner',initial);
  const baseline=screenQueuePublisher(q,initial);state.getItem.mockClear();state.setItem.mockClear();
  for(let i=0;i<20;i++){
    const voice=entry('voice'+i,101+i);
    expect(await q.commitRoomQueueEntries('owner',[voice])).toBe('committed');
    baseline.publish([...baseline.queueRef.current,voice]);
  }
  const baselineRows=await q.loadRoomQueue('owner'); // one extra barrier read
  expect(state.getItem).toHaveBeenCalledTimes(41);
  expect(state.setItem).toHaveBeenCalledTimes(40);
  const baselineChars=state.setItem.mock.calls.reduce((total,call)=>total+call[1].length,0);
  expect(writtenChars).toBeLessThan(baselineChars);
  expect(baselineRows).toEqual(optimized);
  console.log('strict voice metadata benchmark: baseline 40 reads/40 writes, '+baselineChars+' serialized chars; optimized 20 reads/20 writes, '+writtenChars+' chars, equal 120 parsed rows');
});
it('ordinary queue writes while a strict commit is in flight retain all current entries',async()=>{
  const q=await import('../src/lib/roomOfflineQueue');
  const initial=[entry('old',1)];await q.saveRoomQueue('owner',initial);
  const f=screenQueuePublisher(q,initial);
  let start!:()=>void,release!:()=>void;
  const started=new Promise<void>(r=>{start=r}),held=new Promise<void>(r=>{release=r});
  state.setItem.mockImplementationOnce(async(k,v)=>{start();await held;state.data.set(k,v);});
  const voice=entry('voice',2),commit=q.commitRoomQueueEntries('owner',[voice]);
  await started;
  f.publish([...f.queueRef.current,entry('concurrent',3)]);
  release();expect(await commit).toBe('committed');
  f.publish([...f.queueRef.current,voice],{alreadyCommitted:true});
  const rows=await q.loadRoomQueue('owner');
  expect(rows.map(row=>row.clientId)).toEqual(['old','voice','concurrent']);
  expect(f.queueRef.current.map(row=>row.clientId)).toEqual(['old','voice','concurrent']);
});
it('read-back-only success still retries an older failed unrelated snapshot',async()=>{
  const q=await import('../src/lib/roomOfflineQueue');
  const voice=entry('voice',2),other=entry('other',1);
  expect(await q.commitRoomQueueEntries('owner',[voice])).toBe('committed');
  state.failWrite=true;
  await q.saveRoomQueue('owner',[other]);
  expect(q.hasUnsettledRoomQueueSave('owner')).toBe(true);
  // The already-durable voice can be acknowledged by read-back while an
  // unrelated ordinary row remains in the retained failed batch.
  expect(await q.commitRoomQueueEntries('owner',[voice])).toBe('committed');
  expect(q.hasUnsettledRoomQueueSave('owner')).toBe(true);
  state.failWrite=false;
  const f=screenQueuePublisher(q,[other]);
  f.publish([other,voice],{alreadyCommitted:true});
  await q.loadRoomQueue('barrier'); // serialize without retrying owner's failed batch
  expect(stored().map(row=>row.clientId)).toEqual(['other','voice']);
  expect(q.hasUnsettledRoomQueueSave('owner')).toBe(false);
});
it('pre-hydration strict publication does not issue a snapshot save before the ordinary load merge',async()=>{
  const q=await import('../src/lib/roomOfflineQueue');
  const old=entry('old',1),voice=entry('voice',2);
  await q.saveRoomQueue('owner',[old]);expect(await q.commitRoomQueueEntries('owner',[voice])).toBe('committed');
  const f=screenQueuePublisher(q,[]);f.queueLoadedOwnerRef.current='';state.setItem.mockClear();
  f.publish([voice],{alreadyCommitted:true});expect(state.setItem).not.toHaveBeenCalled();
  const loaded=q.mergeLoadedQueue(await q.loadRoomQueue('owner'),f.queueRef.current);
  f.queueLoadedOwnerRef.current='owner';f.publish(loaded);
  expect((await q.loadRoomQueue('owner')).map(row=>row.clientId)).toEqual(['old','voice']);
});

it('strict ack while an unrelated ordinary save is in flight preserves its immediate retry opportunity',async()=>{
  const q=await import('../src/lib/roomOfflineQueue');
  const old=entry('old',1);await q.saveRoomQueue('owner',[old]);
  const f=screenQueuePublisher(q,[old]);
  let strictStarted!:()=>void,strictRelease!:()=>void,ordinaryStarted!:()=>void,ordinaryRelease!:()=>void;
  const strictReady=new Promise<void>(r=>{strictStarted=r}),strictHeld=new Promise<void>(r=>{strictRelease=r});
  const ordinaryReady=new Promise<void>(r=>{ordinaryStarted=r}),ordinaryHeld=new Promise<void>(r=>{ordinaryRelease=r});
  state.setItem.mockImplementationOnce(async(k,v)=>{strictStarted();await strictHeld;state.data.set(k,v);});
  state.setItem.mockImplementationOnce(async()=>{ordinaryStarted();await ordinaryHeld;throw new Error('transient ordinary write failure');});
  const voice=entry('voice',2),commit=q.commitRoomQueueEntries('owner',[voice]);
  await strictReady;f.publish([old,entry('other',3)]);strictRelease();expect(await commit).toBe('committed');
  await ordinaryReady;expect(q.hasUnsettledRoomQueueSave('owner')).toBe(true);
  f.publish([...f.queueRef.current,voice],{alreadyCommitted:true});
  ordinaryRelease();await q.loadRoomQueue('barrier');
  expect(stored().map(row=>row.clientId)).toEqual(['old','voice','other']);
  // The ordinary retry was scheduled before the verification load and
  // preserved the whole queue, so no failed batch remains.
  expect(q.hasUnsettledRoomQueueSave('owner')).toBe(false);
});
