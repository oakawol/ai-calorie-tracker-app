import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
const room=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const coach=readFileSync('client/screens/AiChatScreen.tsx','utf8');
function run(source:string,result:string,scope:Record<string,unknown>) {
  return new Function(...Object.keys(scope),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return '+result)(...Object.values(scope));
}
function roomFixture(operation:'create'|'join') {
  const awaitAt=room.indexOf(operation==='create'?'await createRoom(newRoomName.trim()':'await joinRoom(joinCode,');
  const start=room.lastIndexOf('onPress={() => void act(async () => {',awaitAt)+'onPress={() => void act(async () => '.length;
  const end=room.indexOf('})} style=',awaitAt)+1;
  const code='const handler=async()=>'+room.slice(start,end);
  const newRoom={id:'new'},roomsRef={current:[] as typeof newRoom[]};
  let resolve!:(v:unknown)=>void,owner='A';
  const mutation=vi.fn(()=>new Promise(r=>{resolve=r}));
  const refreshRooms=vi.fn(async()=>{throw new Error('auxiliary refresh offline')});
  const roomNavigationIntentRef={current:1},screenFocusedRef={current:true},activeRoomRef={current:null as string|null};
  const setJoinError=vi.fn(),setNewRoomName=vi.fn(),setShowCreate=vi.fn(),setShowJoin=vi.fn(),setJoinCode=vi.fn();
  const openRoom=vi.fn(async(r:typeof newRoom)=>{activeRoomRef.current=r.id;roomNavigationIntentRef.current++});
  const handler=run(code,'handler',{
    captureAccount:()=>({owner}),isCapturedAccountCurrent:(captured:{owner:string})=>captured.owner===owner,
    roomNavigationIntentRef,screenFocusedRef,activeRoomRef,newRoomName:'New chat',joinCode:'ABCDEF',n:{profile:{displayName:'A'}},ownAvatarRef:'avatar',
    createRoom:mutation,joinRoom:mutation,roomsRef,applyRooms:(rows:typeof newRoom[])=>{roomsRef.current=rows;},openRoom,refreshRooms,
    setJoinError,setNewRoomName,setShowCreate,setShowJoin,setJoinCode,showToast:vi.fn(),hapticTabSelect:vi.fn(),
  });
  return {handler,resolve:()=>resolve(operation==='create'?newRoom:{room:newRoom,alreadyMember:false}),openRoom,refreshRooms,roomsRef,roomNavigationIntentRef,screenFocusedRef,setJoinError,setShowCreate,setShowJoin,changeOwner:()=>{owner='B'}};
}
describe('confirmed create and join are independent of an auxiliary list refresh',()=>{
  for(const operation of ['create','join'] as const) {
    it(operation+' opens the committed room despite refresh failure',async()=>{
      const f=roomFixture(operation);const pending=f.handler();f.resolve();await expect(pending).resolves.toBeUndefined();
      expect(f.roomsRef.current).toEqual([{id:'new'}]);expect(f.openRoom).toHaveBeenCalledExactlyOnceWith({id:'new'});
      expect(f.refreshRooms).toHaveBeenCalledTimes(1);expect(f.setJoinError).not.toHaveBeenCalledWith('auxiliary refresh offline');
      expect(operation==='create'?f.setShowCreate:f.setShowJoin).toHaveBeenCalledWith(false);
    });
    it(operation+' never steals newer navigation or applies a different account result',async()=>{
      const f=roomFixture(operation);const pending=f.handler();f.roomNavigationIntentRef.current++;f.resolve();await pending;
      expect(f.roomsRef.current).toEqual([{id:'new'}]);expect(f.openRoom).not.toHaveBeenCalled();
      const other=roomFixture(operation);const late=other.handler();other.changeOwner();other.resolve();await late;
      expect(other.roomsRef.current).toEqual([]);expect(other.openRoom).not.toHaveBeenCalled();expect(other.refreshRooms).not.toHaveBeenCalled();
    });
  }
});
function coachListFixture(activeId:string|null) {
  const marker=coach.indexOf('const listIntent = conversationIntentRef.current;');
  const start=coach.lastIndexOf('    if (signedIn) {',marker),end=coach.indexOf('    return () => { active = false; };',marker);
  let resolve!:(rows:{id:string}[])=>void,reject!:(e:Error)=>void;
  const activeIdRef={current:activeId},conversationIntentRef={current:1},ownerRef={current:'A'},setLoading=vi.fn(),setError=vi.fn();
  const openConversation=vi.fn(async(id:string)=>{activeIdRef.current=id;conversationIntentRef.current++;});
  const refreshConversations=()=>new Promise((r,j)=>{resolve=r;reject=j});
  run(coach.slice(start,end),'undefined',{signedIn:true,active:true,activeIdRef,conversationIntentRef,conversationListEpochRef:{current:0},ownerRef,setLoading,setError,openConversation,refreshConversations,refreshMemories:async()=>{}});
  return {resolve,reject,activeIdRef,conversationIntentRef,setLoading,setError,openConversation};
}
describe('Coach list request cannot settle selected history spinner',()=>{
  it('manual selection during initial list refresh owns loading and errors',async()=>{
    const f=coachListFixture(null);f.activeIdRef.current='chosen';f.conversationIntentRef.current++;
    f.resolve([{id:'auto'}]);await Promise.resolve();await Promise.resolve();await Promise.resolve();
    expect(f.setLoading).toHaveBeenCalledExactlyOnceWith(true);expect(f.openConversation).not.toHaveBeenCalled();
    const failure=coachListFixture(null);failure.activeIdRef.current='chosen';failure.conversationIntentRef.current++;failure.reject(new Error('stale list'));
    await Promise.resolve();await Promise.resolve();await Promise.resolve();expect(failure.setError).not.toHaveBeenCalled();expect(failure.setLoading).not.toHaveBeenCalledWith(false);
  });
  it('empty current list settles its own spinner, but existing selected history is untouched',async()=>{
    const f=coachListFixture(null);f.resolve([]);await vi.waitFor(()=>expect(f.setLoading).toHaveBeenLastCalledWith(false));
    const selected=coachListFixture('chosen');selected.resolve([{id:'chosen'}]);await Promise.resolve();await Promise.resolve();await Promise.resolve();
    expect(selected.setLoading).not.toHaveBeenCalled();
  });
});
