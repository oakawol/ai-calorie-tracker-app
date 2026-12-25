import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { pendingChatRoomForAccount } from '../shared/pendingChatRoom';
import { mergeChatMessages } from '../shared/chatText';

const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const coach=readFileSync('client/screens/AiChatScreen.tsx','utf8');
const lib=readFileSync('src/lib/roomChat.ts','utf8');
function run(source:string,result:string,scope:Record<string,unknown>) {
  return new Function(...Object.keys(scope),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return '+result)(...Object.values(scope));
}
function notificationFixture(pending:string) {
  const activeRoomRef={current:'a'},showAiChatRef={current:true},screenFocusedRef={current:true},roomNavigationIntentRef={current:1},openRoomTokenRef={current:1};
  const room={id:pending,secret:false};let entry:{roomId:string;accountId:string;setAt:number;expiresAt:number}|null={roomId:pending,accountId:'u',setAt:Date.now(),expiresAt:Date.now()+60000};
  let resolve!:(rows:typeof room[])=>void;
  const refreshRooms=vi.fn(()=>new Promise<typeof room[]>(r=>{resolve=r;}));
  const consume=vi.fn(()=>{entry=null});
  const opened=vi.fn((r:typeof room)=>{activeRoomRef.current=r.id;showAiChatRef.current=false;});
  const start=screen.indexOf('const tryOpenPendingRoom ='),end=screen.indexOf('const tryOpenPendingRoomRef',start);
  const callback=run(screen.slice(start,end),'tryOpenPendingRoom',{
    useCallback:(fn:unknown)=>fn,signedIn:true,accountId:'u',screenFocusedRef,roomNavigationIntentRef,openRoomTokenRef,
    activeRoomRef,showAiChatRef,peekPendingChatRoomEntry:()=>entry,pendingChatRoomForAccount,consumePendingChatRoom:consume,
    roomsRef:{current:[room]},pendingRefreshKeyRef:{current:''},refreshRoomsSeqRef:{current:0},refreshRooms,generationAccountRef:{current:'u'},openRoom:opened,
  });
  return {callback,activeRoomRef,showAiChatRef,screenFocusedRef,roomNavigationIntentRef,openRoomTokenRef,refreshRooms,consume,opened,entry:()=>entry,
    settle:async()=>{resolve([room]);await Promise.resolve();await Promise.resolve();}};
}
describe('Coach and notification navigation ownership',()=>{
  for (const pending of ['a','b']) it('valid notification '+pending+' exits Coach instead of consuming invisibly',async()=>{
    const f=notificationFixture(pending);f.callback();await f.settle();
    expect(f.opened).toHaveBeenCalledExactlyOnceWith({id:pending,secret:false});expect(f.showAiChatRef.current).toBe(false);
    const open=screen.slice(screen.indexOf('const openRoom ='),screen.indexOf('flushRoomMessageCache();',screen.indexOf('const openRoom =')));
    expect(open).toContain('showAiChatRef.current = false;');expect(open).toContain('setShowAiChat(false);');expect(open).toContain('setLeavingChat(false);');
  });
  it('superseded notification cannot override newer manual room or Coach intent',async()=>{
    const f=notificationFixture('b');f.callback();f.activeRoomRef.current='c';f.roomNavigationIntentRef.current++;f.openRoomTokenRef.current++;
    await f.settle();expect(f.opened).not.toHaveBeenCalled();expect(f.consume).toHaveBeenCalledTimes(1);expect(f.activeRoomRef.current).toBe('c');
  });
  it('native pending opens wait for focus and leave unresolved taps available on blur',async()=>{
    const f=notificationFixture('b');f.screenFocusedRef.current=false;f.callback();expect(f.refreshRooms).not.toHaveBeenCalled();
    f.screenFocusedRef.current=true;f.callback();f.screenFocusedRef.current=false;await f.settle();
    expect(f.opened).not.toHaveBeenCalled();expect(f.entry()?.roomId).toBe('b');
    f.screenFocusedRef.current=true;f.callback();await f.settle();expect(f.opened).toHaveBeenCalledTimes(1);
  });
  it('Coach cannot publish its covered DM as visible notification context',()=>{
    const start=screen.indexOf('useLayoutEffect(() => {\n    activeRoomRef.current = activeRoomId;');
    const end=screen.indexOf('}, [activeRoomId, activeRoom?.secret, showAiChat, screenFocused]);',start);
    const publish=vi.fn();
    run(screen.slice(start,end)+'})','undefined',{useLayoutEffect:(f:()=>void)=>f(),activeRoomRef:{current:null},activeRoomId:'a',
      screenFocused:true,showAiChat:true,secretActiveRoomRef:{current:true},setActiveChatRoom:publish,setChatImmersive:vi.fn(),setChatFullBleed:vi.fn()});
    expect(publish).toHaveBeenCalledExactlyOnceWith(null,false);
  });
});
describe('profile and Coach history ownership',()=>{
  it('account switch during async token lookup cannot write the previous profile',async()=>{
    const start=lib.indexOf('let lastRoomProfileKey'),end=lib.indexOf('// First page stays small',start);
    let owner='a',resolve!:(value:{token:string;key:string})=>void;
    const call=vi.fn(async(_path:string,_options:unknown)=>({}));
    const update=run(lib.slice(start,end).replace('export async function','async function'),'updateRoomProfile',
      {accountKey:()=>new Promise(r=>{resolve=r}),oracleSessionToken:async()=> 'b-token',call});
    const old=update('A name','A avatar',()=>owner==='a');
    owner='b';resolve({token:'b-token',key:'b-key'});await old;
    expect(call).not.toHaveBeenCalled();
    const current=update('B name','B avatar',()=>owner==='b');resolve({token:'b-token',key:'b-key'});await current;
    expect(call).toHaveBeenCalledTimes(1);expect(call.mock.calls[0]?.[1]).toMatchObject({method:'PUT',body:JSON.stringify({displayName:'B name',avatarId:'B avatar'})});
  });
  it('old earlier page from the same conversation cannot mutate a reopened conversation',async()=>{
    const start=coach.indexOf('const loadEarlierMessages ='),end=coach.indexOf('useFocusEffect',start);
    const activeIdRef={current:'same'},ownerRef={current:'user'},conversationIntentRef={current:1},loadingMoreTokenRef={current:1},loadingMoreRef={current:false};
    const setMessages=vi.fn(),setHasMoreHistory=vi.fn(),setLoadingMore=vi.fn();
    let resolve!:(v:unknown)=>void;
    const callback=run(coach.slice(start,end),'loadEarlierMessages',{
      useCallback:(f:unknown)=>f,activeId:'same',signedIn:true,hasMoreHistory:true,messages:[{id:'head',createdAt:10}],activeIdRef,ownerRef,conversationIntentRef,loadingMoreTokenRef,loadingMoreRef,
      setLoadingMore,setMessages,setHasMoreHistory,mergeChatMessages,oracleChatConversationMessages:()=>new Promise(r=>{resolve=r}),
    });
    const pending=callback();conversationIntentRef.current++;loadingMoreTokenRef.current++;loadingMoreRef.current=true;
    resolve({messages:[{id:'old',createdAt:1}],hasMore:false});await pending;
    expect(setMessages).not.toHaveBeenCalled();expect(setHasMoreHistory).not.toHaveBeenCalled();expect(setLoadingMore).not.toHaveBeenCalledWith(false);expect(loadingMoreRef.current).toBe(true);
  });
});

describe('Social delayed voice player owner',()=>{
  it('leaving the chat while the audio import is pending never changes native audio mode',async()=>{
    const start=screen.indexOf('async function createVoicePlayer'),end=screen.indexOf('function VoiceBubble',start);
    const code=screen.slice(start,end).replace("import('expo-audio')","loadAudio()");
    let current=true,finish!:(v:unknown)=>void;
    const audio={createAudioPlayer:vi.fn(()=>({})),setAudioModeAsync:vi.fn(async()=>{})};
    const chatVoiceMode={configurePlayback:vi.fn(async(_epoch:number,work:()=>Promise<void>)=>{await work();return true}),canPlayback:()=>true};
    const create=run(code,'createVoicePlayer',{loadAudio:()=>new Promise(r=>{finish=r}),chatVoiceMode});
    const attempt=create('voice',1,()=>{},()=>current);
    current=false;finish(audio);await expect(attempt).rejects.toThrow('unmounted');
    expect(chatVoiceMode.configurePlayback).not.toHaveBeenCalled();expect(audio.setAudioModeAsync).not.toHaveBeenCalled();expect(audio.createAudioPlayer).not.toHaveBeenCalled();
  });
  it('rechecks ownership when a previously queued mode change actually executes',async()=>{
    const start=screen.indexOf('async function createVoicePlayer'),end=screen.indexOf('function VoiceBubble',start);
    const code=screen.slice(start,end).replace("import('expo-audio')","loadAudio()");
    let current=true,execute!:()=>Promise<void>,finish!:(yes:boolean)=>void;
    const audio={createAudioPlayer:vi.fn(()=>({})),setAudioModeAsync:vi.fn(async()=>{})};
    const chatVoiceMode={configurePlayback:vi.fn((_epoch:number,work:()=>Promise<void>)=>{execute=work;return new Promise(r=>{finish=r})}),canPlayback:()=>true};
    const create=run(code,'createVoicePlayer',{loadAudio:async()=>audio,chatVoiceMode});
    const attempt=create('voice',1,()=>{},()=>current);
    await vi.waitFor(()=>expect(execute).toBeDefined());current=false;await execute();finish(true);await expect(attempt).rejects.toThrow('unmounted');
    expect(audio.setAudioModeAsync).not.toHaveBeenCalled();expect(audio.createAudioPlayer).not.toHaveBeenCalled();
  });
});

describe('secret room covered by Coach',()=>{
  it('focus never renews the hidden secret grace, and covered secret changes schedule rather than clear it',()=>{
    const focusStart=screen.indexOf('if (!showAiChatRef.current && (secretListShowingRef.current');
    const focusEnd=screen.indexOf('setActiveChatRoom(',focusStart);
    const clear=vi.fn(),coachVisible={current:true};
    const scope={showAiChatRef:coachVisible,secretListShowingRef:{current:false},secretActiveRoomRef:{current:true},clearSecretHideTimer:clear};
    run(screen.slice(focusStart,focusEnd),'undefined',scope);
    expect(clear).not.toHaveBeenCalled();
    coachVisible.current=false;run(screen.slice(focusStart,focusEnd),'undefined',scope);
    expect(clear).toHaveBeenCalledTimes(1);
    const effectStart=screen.indexOf('useEffect(() => {\n    if (!activeRoomId || !activeRoom?.secret) return;');
    const effectEnd=screen.indexOf('useEffect(() => () => { setChatImmersive',effectStart);
    const schedule=vi.fn();
    run(screen.slice(effectStart,effectEnd),'undefined',{useEffect:(f:()=>void)=>f(),activeRoomId:'r',activeRoom:{secret:true},showAiChat:true,screenFocused:true,clearSecretHideTimer:clear,scheduleSecretHide:schedule});
    expect(schedule).toHaveBeenCalledTimes(1);expect(clear).toHaveBeenCalledTimes(1);
  });
});
