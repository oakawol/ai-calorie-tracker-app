import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { createChatVoiceModeCoordinator } from '../shared/voicePlaybackRate';
const screen = readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const api = readFileSync('src/lib/roomChat.ts','utf8');
function executable(source: string, result: string, scope: Record<string, unknown>) {
  const code = ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  return new Function(...Object.keys(scope),code+';return '+result)(...Object.values(scope));
}
function overlayReply(scope: Record<string,unknown>) {
  const start=screen.indexOf('onReply={() => {',screen.indexOf('<MessageActionOverlay'));
  const end=screen.indexOf('onSaveVideo=',start);
  return executable('const handler = '+screen.slice(start,end).trim().slice('onReply={'.length,-1),'handler',scope);
}
describe('sprint7 actual callback replay',()=>{
  it('reply focus survives only the intended open and target',()=>{
    const frames:(()=>void)[]=[];
    const focus=vi.fn(), target={id:'m',queued:false};
    const ref={current:target}, token={current:1}, room={current:'A'};
    const scope={
      actionFor:target,latestLiveMessage:()=>target,captureAccount:()=>({accountId:'a',generation:1}),
      activeRoomRef:room,openRoomTokenRef:token,isCapturedAccountCurrent:()=>true,
      replyTargetRef:ref,screenFocusedRef:{current:true},chatCoveredRef:{current:false},
      AppState:{currentState:'active'},composerRef:{current:{focus}},
      setReplyTo:vi.fn(),setActionFor:vi.fn(),setEditing:vi.fn(),
      replyFocusTimerRef:{current:null},clearTimeout:vi.fn(),
      setTimeout:(fn:()=>void)=>{frames.push(fn);return frames.length},
    };
    const reply=overlayReply(scope);
    reply();room.current='B';token.current++;frames.shift()!();
    expect(focus).not.toHaveBeenCalled();
    reply();scope.screenFocusedRef.current=false;frames.shift()!();
    expect(focus).not.toHaveBeenCalled();
    scope.screenFocusedRef.current=true;reply();frames.shift()!();
    expect(focus).toHaveBeenCalledTimes(1);
  });
  it('nickname callback changes name metadata but preserves deletion and newer edits',()=>{
    const start=screen.indexOf('onNicknameSaved={');
    const end=screen.indexOf('onToast=',start);
    const messages=[{id:'m',userId:'u',deleted:true,text:'',reactions:[1],editedAt:2,senderName:'old',replyTo:{userId:'u',senderName:'old',deleted:true,text:''}}];
    let next=messages;
    const callback=executable('const handler = '+screen.slice(start,end).trim().slice('onNicknameSaved={'.length,-1),'handler',{
      generationAccountRef:{current:'a'},accountId:'a',captureAccount:()=>({}),memberDisplayName:(m:{nickname:string})=>m.nickname,
      roomsRef:{current:[]},activeRoomRef:{current:'r'},applyRooms:vi.fn(),
      setMessages:(fn:(x:typeof messages)=>typeof messages)=>{next=fn(messages);},
    });
    callback({id:'r'},[{userId:'u',nickname:'new'}]);
    expect(next[0]).toMatchObject({senderName:'new',deleted:true,text:'',reactions:[1],editedAt:2,replyTo:{senderName:'new',deleted:true,text:''}});
  });
  it('join double press shares synchronous busy gate until request settles',async()=>{
    const start=screen.indexOf('onPress={() => void act(async () => {',screen.indexOf('disabled={busy || joinCode.length < 6}'));
    const end=screen.indexOf('style={[styles.primaryButton',start);
    const body=screen.slice(start,end).trim().slice('onPress={'.length,-1);
    const actStart=screen.indexOf('const act = async');
    const actEnd=screen.indexOf('function showToast',actStart);
    let resolve!:(v:unknown)=>void;
    const joinRoom=vi.fn(()=>new Promise(r=>{resolve=r}));
    const scope={busyRef:{current:false},captureAccount:()=>({}),isCapturedAccountCurrent:()=>true,
      setBusy:vi.fn(),setError:vi.fn(),setJoinError:vi.fn(),joinRoom,joinCode:'ABC123',n:{profile:{displayName:'me'}},
      ownAvatarRef:'x',setJoinCode:vi.fn(),setShowJoin:vi.fn(),roomsRef:{current:[]},applyRooms:vi.fn(),refreshRooms:async()=>{},
      screenFocusedRef:{current:true},roomNavigationIntentRef:{current:0},openRoom:vi.fn()};
    const callback=executable(screen.slice(actStart,actEnd)+'const handler='+body,'handler',scope);
    callback();callback();
    expect(joinRoom).toHaveBeenCalledTimes(1);
    resolve({room:{id:'r'}});
    await vi.waitFor(()=>expect(scope.busyRef.current).toBe(false));
  });
  it('cold-open music error does not overwrite a new playing state',async()=>{
    const line=screen.split('\n').find(x=>x.includes('roomMusicState(room.id).then(next'))!;
    let reject!:(e:Error)=>void;
    const setMusic=vi.fn(),musicRef={current:{status:'playing'}};
    executable(line,'undefined',{room:{id:'r'}, token:1,openRoomTokenRef:{current:1},captured:{},isCapturedAccountCurrent:()=>true,
      roomMusicState:()=>new Promise((_r,j)=>{reject=j}),applyMusic:vi.fn(),setMusic,musicRef});
    reject(new Error('offline'));await Promise.resolve();await Promise.resolve();
    expect(musicRef.current?.status).toBe('playing');expect(setMusic).not.toHaveBeenCalled();
  });
  it('stale camera context cannot initiate a send into an earlier room',()=>{
    const start=screen.indexOf('const takeCameraContext =');
    const end=screen.indexOf('const sendCameraText',start);
    const ctx={current:{roomId:'A',token:1}};
    const callback=executable(screen.slice(start,end),'takeCameraContext',{
      busyRef:{current:false},cameraContextRef:ctx,setShowCamera:vi.fn(),isCapturedAccountCurrent:()=>true,
      activeRoomRef:{current:'B'},openRoomTokenRef:{current:2},screenFocusedRef:{current:true},
    });
    expect(callback()).toBeNull(); expect(ctx.current).toBeNull();
  });
  it('library prime exits stale opening and lets quick same-room reopen replace it',async()=>{
    const start=api.indexOf('const libraryPrimeJobs =');
    const end=api.indexOf('export async function roomImageLocalBase64',start);
    const handlers:(()=>void)[]=[];
    const roomLibrary=vi.fn(async()=>({items:[{kind:'image'}],hasMore:false}));
    const primeRoomMediaCache=vi.fn();
    const prime=executable(api.slice(start,end).replace('export async','async'),'primeRoomMediaCacheFromLibrary',{
      activeChatMediaCacheAccount:()=> 'a', setTimeout:(fn:()=>void)=>handlers.push(fn),roomLibrary,primeRoomMediaCache,
    });
    let current=true;
    const old=prime('r',()=>current);current=false;
    const next=prime('r',()=>true);
    handlers.shift()!(); await old;
    handlers.shift()!(); await next;
    expect(roomLibrary).toHaveBeenCalledTimes(1); expect(primeRoomMediaCache).toHaveBeenCalledTimes(1);
  });
  it('continuous cache updates save at bounded intervals with recent snapshot',()=>{
    const start=screen.indexOf('useEffect(() => {\n    if (!activeRoomId || !accountId) return;\n    if (!messages.length');
    const end=screen.indexOf('\n  }, [messages, activeRoomId',start);
    let now=0, timer:{at:number;fn:()=>void}|null=null;
    const pending={current:null as null|{messages:unknown[];firstAt:number}};
    const saves:number[]=[];
    const run=executable('const effect = '+screen.slice(start,end).replace('useEffect(() =>','() =>')+'}','effect',{
      activeRoomId:'r',accountId:'a',messages:[{roomId:'r'}],hasMore:false,pinnedIds:[],historyGapsRef:{current:null},
      pendingRoomMessageCacheRef:pending,cacheSaveTimerRef:{current:null},captureAccount:()=>({accountId:'a',generation:1}),
      captureRoomCacheWriteFence:()=>({}),safeHistoryPage:(_r:unknown,m:unknown)=>m,searchDeletedIds:()=>undefined,
      Date:{now:()=>now},clearTimeout:()=>{timer=null},setTimeout:(fn:()=>void,delay:number)=>{timer={fn,at:now+delay};return 1;},
      flushRoomMessageCache:()=>{saves.push(now);pending.current=null;timer=null;},
    });
    for(now=0;now<=10000;now+=500){ if(timer && (timer as {at:number}).at<=now)(timer as {fn:()=>void}).fn();run(); }
    expect(saves).toEqual([3000,6000,9000]);
  });
});
describe('chat audio mode lease',()=>{
  it('waits for already-issued playback mode and rejects delayed fetch playback while recording',async()=>{
    const pause=vi.fn(), coordinator=createChatVoiceModeCoordinator(pause);
    const oldEpoch=coordinator.epoch();
    let resolve!:(v:unknown)=>void;
    const configure=vi.fn(()=>new Promise(r=>{resolve=r}));
    const pending=coordinator.configurePlayback(oldEpoch,configure);
    await vi.waitFor(()=>expect(configure).toHaveBeenCalled());
    const lease=coordinator.beginCapture()!;
    expect(pause).toHaveBeenCalledTimes(1);
    let ready=false;void lease.ready.then(()=>{ready=true});
    await Promise.resolve();expect(ready).toBe(false);
    const stale=vi.fn(async()=>{});
    expect(await coordinator.configurePlayback(oldEpoch,stale)).toBe(false);
    expect(stale).not.toHaveBeenCalled();
    resolve(null);expect(await pending).toBe(false);await lease.ready;
    expect(coordinator.canPlayback(coordinator.epoch())).toBe(false);
    coordinator.endCapture(lease.token);
    expect(coordinator.canPlayback(oldEpoch)).toBe(false);
    expect(await coordinator.configurePlayback(coordinator.epoch(),stale)).toBe(true);
  });
});
