import { readFileSync } from 'node:fs';
import { transpileModule, ScriptTarget } from 'typescript';
import { expect, it, vi } from 'vitest';
import type { QueuedRoomEntry } from '../shared/roomChatLogic';

const source = readFileSync('client/screens/RoomChatScreen.tsx','utf8');
function extract(start:string,end:string, env:Record<string,unknown>,name:string) {
  const a=source.indexOf(start), b=source.indexOf(end,a);
  const js=transpileModule(source.slice(a,b),{compilerOptions:{target:ScriptTarget.ES2022}}).outputText;
  return new Function(...Object.keys(env),js+';return '+name+';')(...Object.values(env));
}
const row:QueuedRoomEntry={
  clientId:'old-text',roomId:'shared',kind:'text',text:'private A',createdAt:1,attempts:0,
};
function screenFlushFixture() {
  const queueRef={current:[row]};
  const env={
    useCallback:(fn:unknown)=>fn,
    queueRef, queueOwnerRef:{current:'owner-A'}, queueLoadedOwnerRef:{current:'owner-A'},
    queueRetryAtRef:{current:0}, flushingRef:{current:false}, flushAgainRef:{current:null},
    flushQueueRef:{current:vi.fn()}, captureAccount:()=>({accountId:'owner-A',generation:1}),
    isCapturedAccountCurrent:()=>true, roomQueueAccountGeneration:()=>0,
    oracleSessionTokenForOwner:vi.fn(async(_owner:string):Promise<string>=>'token-A'),
    oracleSessionToken:vi.fn(async()=> 'token-A'),
    retryPendingUnsends:vi.fn(async()=>undefined), pruneOrphanQueueClaims:vi.fn(),
    isQueueEntryTerminal:()=>false,isQueueEntryCancelled:()=>false,isQueueEntryDropped:()=>false,
    queueEntryRetry:()=>null, nextQueuedEntry:(rows:QueuedRoomEntry[])=>rows[0]??null,
    claimQueueEntryWithToken:()=> 'claim',releaseQueueEntryClaim:vi.fn(),
    sendRoomMessage:vi.fn(async (_room:string,_data:unknown,_token?:string)=>({id:'landed',userId:'owner-A'})),
    markQueueEntryDone:vi.fn(), clearQueueEntryRetry:vi.fn(), setMessages:vi.fn(),
    removeQueuedFile:vi.fn(async()=>undefined), reportUploadProgress:vi.fn(),
    startUploadProgress:vi.fn(), clearUploadProgress:vi.fn(), unsendMessagesPersisted:vi.fn(),
    searchDeletedIds:vi.fn(),persistQueue:(rows:QueuedRoomEntry[])=>{queueRef.current=rows;},
    refreshRooms:vi.fn(async()=>undefined),setError:vi.fn(),
  };
  const run=extract('  const flushQueue = useCallback','  flushQueueRef.current = flushQueue',env,'flushQueue');
  return {env,run};
}

it('screen queue does not send owner A messages once the verified token belongs to B',async()=>{
  const {env,run}=screenFlushFixture();
  env.oracleSessionTokenForOwner.mockRejectedValueOnce(new Error('account changed'));
  await run();
  expect(env.sendRoomMessage).not.toHaveBeenCalled();
  expect(env.queueRef.current).toEqual([row]);
  expect(env.flushingRef.current).toBe(false);
});
it('screen queue uses only the verified token for its owner, not an implicit session read on request',async()=>{
  const {env,run}=screenFlushFixture();
  await run();
  expect(env.oracleSessionTokenForOwner).toHaveBeenCalledWith('owner-A');
  expect(env.sendRoomMessage).toHaveBeenCalledWith('shared',expect.objectContaining({text:'private A'}),'token-A');
  expect(env.queueRef.current).toEqual([]);
});
it('screen unsend completion cannot recreate metadata after account deletion',async()=>{
  let generation=0, settle!:()=>void;
  const env={
    useCallback:(fn:unknown)=>fn,
    queueOwnerRef:{current:'owner-A'},
    roomQueueAccountGeneration:()=>generation,
    oracleSessionTokenForOwner:vi.fn(async()=> 'token-A'),
    recordPendingMessageUnsends:vi.fn(async()=>undefined),
    clearPendingMessageUnsends:vi.fn(async()=>undefined),
    deleteRoomMessage:vi.fn(()=>new Promise<void>(resolve=>{settle=resolve;})),
    isPermanentPendingUnsendFailure:()=>false,
  };
  const run=extract('  const unsendMessagesPersisted = useCallback','  const retryPendingUnsends = useCallback',env,'unsendMessagesPersisted');
  const work=run('owner-A',[{roomId:'shared',messageId:'landed'}]);
  await vi.waitFor(()=>expect(settle).toBeTypeOf('function'));
  generation++;
  settle();
  await work;
  expect(env.clearPendingMessageUnsends).not.toHaveBeenCalled();
});
