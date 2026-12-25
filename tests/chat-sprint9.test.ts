import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { reconcileVoicePlaybackIntent } from '../shared/voicePlaybackRate';
const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
function run(source:string,result:string,scope:Record<string,unknown>) {
  return new Function(...Object.keys(scope),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return '+result)(...Object.values(scope));
}
describe('Round9 presence and playback',()=>{
  it('typing to recording interruption retains initial eligible settle once',()=>{
    const start=screen.indexOf('useEffect(() => {\n    if (!active) pendingExpansionSettleRef.current');
    const end=screen.indexOf('}, [active, holdRemoval, animatedHeight, laneHeight, reducedMotion, shown]);',start);
    const effect=screen.slice(start,end)+'})';
    const settle=vi.fn(),capture=vi.fn().mockReturnValueOnce(settle).mockReturnValue(undefined);
    const finishes:((v:{finished:boolean})=>void)[]=[];
    const pending={current:undefined};
    const target={current:0};
    const base={active:true,shown:true,holdRemoval:false,reducedMotion:false,animatedHeight:{},lastLaneTargetRef:target,settledLaneHeightRef:{current:null},
      pendingExpansionSettleRef:pending,expansionFollowRef:{current:capture},setShown:vi.fn(),
      Animated:{timing:()=>({start:(cb:typeof finishes[number])=>finishes.push(cb),stop:vi.fn()})},
      Easing:{out:()=>null,cubic:null}};
    const mount=(laneHeight:number,active=true)=>run('let cleanup;const useEffect=f=>{cleanup=f()};'+effect,'cleanup',{...base,laneHeight,active});
    const cancel=mount(44);cancel();mount(76);
    finishes[0]!({finished:true});expect(settle).not.toHaveBeenCalled();
    finishes[1]!({finished:true});expect(settle).toHaveBeenCalledTimes(1);expect(capture).toHaveBeenCalledTimes(1);
    expect(pending.current).toBeUndefined();
  });
  it('established native pause resets desired play while buffering and loading do not',()=>{
    expect(reconcileVoicePlaybackIntent(true,false,{playing:false,isBuffering:false,isLoaded:false})).toEqual({desired:true,established:false});
    const playing=reconcileVoicePlaybackIntent(true,false,{playing:true,isLoaded:true});
    expect(playing).toEqual({desired:true,established:true,playing:true});
    expect(reconcileVoicePlaybackIntent(playing.desired,playing.established,{playing:false,isBuffering:true,isLoaded:true})).toEqual({desired:true,established:true});
    const paused=reconcileVoicePlaybackIntent(playing.desired,playing.established,{playing:false,isBuffering:false,isLoaded:true});
    expect(paused).toEqual({desired:false,established:false,playing:false});
    expect(!paused.desired).toBe(true);
    expect(screen.match(/const intent = reconcileVoicePlaybackIntent\(desiredPlayingRef.current, establishedPlaybackRef.current, status\)/g)).toHaveLength(2);
  });
  it('cached room list arriving after authoritative empty result cannot revive deleted chat',async()=>{
    const start=screen.indexOf('if (accountRef.current && !roomsRef.current.length && freshRoomListGenerationRef.current');
    const end=screen.indexOf('// Tab switch paints',start);
    let finish!:(value:unknown)=>void;
    const fresh={current:-1},applyRooms=vi.fn(),rooms={current:[]};
    run(screen.slice(start,end),'undefined',{
      accountRef:{current:'a'},roomsRef:rooms,freshRoomListGenerationRef:fresh,captured:{accountId:'a',generation:2},
      setLoading:vi.fn(),loadCachedRooms:()=>new Promise(r=>{finish=r}),focusCurrent:()=>true,applyRooms,
    });
    fresh.current=2;finish({me:'a',rooms:[{id:'deleted'}]});await Promise.resolve();await Promise.resolve();
    expect(applyRooms).not.toHaveBeenCalled();
    expect(screen).toContain('freshRoomListGenerationRef.current = captured.generation');
    expect(screen).toContain('saveCachedRooms(captured.accountId, [], result.me, { immediate: true })');
  });
});

describe('Round9 screen retention cache integration',()=>{
  it('one cleanup event records all IDs once while retaining per-message UI/media cleanup',()=>{
    const start=screen.indexOf("if (event.type === 'message_cleanup') {"),end=screen.indexOf("if (event.type === 'typing')",start);
    const ids=Array.from({length:500},(_,i)=>'m'+i);
    const recordRoomTombstones=vi.fn(),handleDeletedMessage=vi.fn(),setMessages=vi.fn(),setPinnedIds=vi.fn();
    run(screen.slice(start,end),'undefined',{
      event:{type:'message_cleanup',roomId:'r',messageIds:ids},activeRoomRef:{current:'r'},
      messagesRef:{current:[{id:'m0',roomId:'r',userId:'u'}]},captured:{accountId:'a'},
      setLibraryRevision:vi.fn(),recordRoomTombstones,handleDeletedMessage,setMessages,setPinnedIds,setSearchResults:vi.fn(),
      pinSnapshotRevisionRef:{current:0},refreshForUnknownRoom:vi.fn(),
    });
    expect(recordRoomTombstones).toHaveBeenCalledExactlyOnceWith('a','r',ids);
    expect(handleDeletedMessage).toHaveBeenCalledTimes(500);
    expect(handleDeletedMessage).toHaveBeenNthCalledWith(1,'r','m0',{id:'m0',roomId:'r',userId:'u'},false);
    expect(setMessages).toHaveBeenCalledTimes(1);
  });
  it('each delayed room save carries fence captured before IO or debounce',()=>{
    const warm=screen.slice(screen.indexOf('const warmRooms ='),screen.indexOf('return result.rooms;',screen.indexOf('const warmRooms =')));
    expect(warm.indexOf('const writeFence = captureRoomCacheWriteFence(')).toBeLessThan(warm.indexOf('void roomMessages('));
    expect(warm).toContain('prefetchStartedAt: now, writeFence, verifiedMembership: true');
    const open=screen.slice(screen.indexOf('const request = ++openingPage.request;'),screen.indexOf('// Fresh unread info'));
    expect(open.indexOf('const writeFence = captureRoomCacheWriteFence(')).toBeLessThan(open.indexOf('await roomMessages('));
    expect(open).toContain('{ writeFence, verifiedMembership: true }');
    expect(screen).toContain('writeFence: captureRoomCacheWriteFence(captured.accountId, activeRoomId)');
    expect(screen).toContain('{ writeFence: pending.writeFence }');
  });
});
