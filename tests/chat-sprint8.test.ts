import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { clientMessageIdentity, compareMessageOrder, mergeMissingMessages, updateHistoryGaps, type HistoryGap } from '../shared/roomCacheLogic';
import { resortQueuedBubbles, mergeRoomMessageReceiptState } from '../shared/roomChatLogic';
const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const api=readFileSync('src/lib/roomChat.ts','utf8');
function run(source:string, result:string, scope:Record<string,unknown>) {
  return new Function(...Object.keys(scope),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return '+result)(...Object.values(scope));
}
function row(i:number, extra:Record<string,unknown>={}) {
  return {id:'m'+i,roomId:'r',userId:'u',seq:i,createdAt:i,read:false,delivered:false,...extra};
}
describe('Round8 actual callback replay',()=>{
  it('search scroll does not change real history anchor, geometry or badge',()=>{
    const start=screen.indexOf('onScroll={event => {\n          if (openRoomTokenRef.current');
    const end=screen.indexOf('keyboardDismissMode=',start);
    const offset={current:600},height={current:2000},badge={current:new Set(['unseen'])},atBottom={current:false};
    const callback=run('const fn='+screen.slice(start,end).trim().slice('onScroll={'.length,-1),'fn',{
      openRoomTokenRef:{current:2},renderedOpeningToken:2,showRoomSearch:true,showRoomSearchRef:{current:true},
      searchViewportRef:{current:{restoring:false}},listOffsetYRef:offset,listContentHeightRef:height,
      newBelowIdsRef:badge,atBottomRef:atBottom,
    });
    callback({nativeEvent:{contentOffset:{y:0},contentSize:{height:250},layoutMeasurement:{height:400}}});
    expect(offset.current).toBe(600);expect(height.current).toBe(2000);
    expect([...badge.current]).toEqual(['unseen']);expect(atBottom.current).toBe(false);
  });
  it('plain search close restores old history offset while jump supersedes restoration',()=>{
    const start=screen.indexOf('useLayoutEffect(() => {\n    if (showRoomSearch && activeRoomId)');
    const end=screen.indexOf('}, [showRoomSearch, activeRoomId, renderedOpeningToken]);',start);
    const effect=screen.slice(start,end)+'})';
    const frames:(()=>void)[]=[];
    const snapshot={current:{roomId:'r',token:2,intent:7,offset:600,atEnd:false,limit:75,restoring:false}};
    const intent={current:7},scrollToOffset=vi.fn(),setHeavyDisplayLimit=vi.fn();
    const scope={
      useLayoutEffect:(f:()=>void)=>f(),showRoomSearch:false,activeRoomId:'r',renderedOpeningToken:2,
      searchViewportRef:snapshot,manualJumpRequestRef:intent,showRoomSearchRef:{current:false},
      activeRoomRef:{current:'r'},openRoomTokenRef:{current:2},listContentHeightRef:{current:2000},
      listLayoutHeightRef:{current:400},listOffsetYRef:{current:0},listRef:{current:{scrollToOffset}},setHeavyDisplayLimit,
      requestAnimationFrame:(f:()=>void)=>{frames.push(f);return frames.length},cancelAnimationFrame:vi.fn(),
    };
    run(effect,'undefined',scope);
    frames.shift()!();frames.shift()!();
    expect(scrollToOffset).toHaveBeenCalledWith({offset:600,animated:false});expect(setHeavyDisplayLimit).toHaveBeenCalledWith(75);
    snapshot.current={roomId:'r',token:2,intent:7,offset:600,atEnd:false,limit:75,restoring:false};intent.current++;
    run(effect,'undefined',scope);
    expect(frames).toHaveLength(0);expect(scrollToOffset).toHaveBeenCalledTimes(1);
    snapshot.current={roomId:'r',token:2,intent:8,offset:600,atEnd:false,limit:75,restoring:false};
    run(effect,'undefined',scope);frames.shift()!();intent.current++;frames.shift()!();
    expect(snapshot.current).toBeNull();expect(scrollToOffset).toHaveBeenCalledTimes(1);
  });
  it('local cache retains live arrivals, receipt state and sender-scoped confirmed queue dedupe',()=>{
    const a=screen.indexOf('function withReceiptState('),b=screen.indexOf('function previewText(',a);
    const merge=run(screen.slice(a,b),'mergeOpeningRoomCache',{clientMessageIdentity,compareMessageOrder,mergeMissingMessages,resortQueuedBubbles,mergeRoomMessageReceiptState});
    const old=row(1,{text:'old'}),live=row(2,{text:'new',clientMessageId:'c',read:true,delivered:true}),cachedCopy={...live,text:'stale',read:false,delivered:false};
    const queued=row(3,{id:'local-1',queued:true,clientMessageId:'c'}),other=row(4,{id:'local-2',queued:true,clientMessageId:'c',userId:'other'});
    expect(merge([old,cachedCopy],[live],[queued,other],'r')).toEqual([old,live,other]);
  });
  it('delayed local page cannot repaint authoritative reconnect rows or metadata',()=>{
    const marker='if (openingPage.applied > 0) { setLoading(false); setUpdating(false); return; }';
    const start=screen.indexOf(marker),end=screen.indexOf('const atFetchStart = mergeOpeningRoomCache',start);
    const body=screen.slice(start,end);
    const setMessages=vi.fn(),setHasMore=vi.fn(),applyPinPage=vi.fn(),setLoading=vi.fn();
    run('const fn=()=>{'+body+'}; fn()','undefined',{openingPage:{applied:1},setLoading,setUpdating:vi.fn(),setMessages,setHasMore,applyPinPage});
    expect(setMessages).not.toHaveBeenCalled();expect(setHasMore).not.toHaveBeenCalled();expect(applyPinPage).not.toHaveBeenCalled();
    expect(setLoading).toHaveBeenCalledWith(false);
  });
  it('missing middle page fetch uses newer boundary and keeps oldest-page hasMore independent',async()=>{
    const start=screen.indexOf('onPress={() => void act(async () => {',screen.indexOf('accessibilityLabel={historyGapCursor ? "Load missing messages"'));
    const end=screen.indexOf('style={[styles.loadOlder',start);
    const body=screen.slice(start,end).trim().slice('onPress={'.length,-1);
    let rows=[row(1),row(21),row(971),row(1000)];
    let gaps:HistoryGap[]=[{afterId:'m21',beforeId:'m971',afterAt:21,beforeAt:971,afterSeq:21,beforeSeq:971}];
    const page=Array.from({length:30},(_,i)=>row(941+i));
    const roomMessages=vi.fn(async()=>({messages:page,hasMore:true,pinnedMessageIds:[]}));
    const setHasMore=vi.fn(),setHeavyAnchorKey=vi.fn();
    let complete!:Promise<unknown>;
    const messagesRef={current:rows};
    const press=run('const fn='+body,'fn',{
      act:(f:()=>Promise<unknown>)=>{complete=f();return complete},captureAccount:()=>({}),historyGapCursor:row(971),
      visibleHistoryGap:gaps[0],messages:rows,activeRoom:{id:'r'},openRoomTokenRef:{current:1},capturePinPage:()=>({}),
      messagesRef,roomMessages,isCapturedAccountCurrent:()=>true,activeRoomRef:{current:'r'},safeHistoryPage:(_r:string,m:unknown[])=>m,
      recordHistoryGaps:(_r:string,current:ReturnType<typeof row>[],incoming:ReturnType<typeof row>[],o:Parameters<typeof updateHistoryGaps>[3])=>{gaps=updateHistoryGaps(gaps,current,incoming,o)},
      setMessages:(f:(m:typeof rows)=>typeof rows)=>{rows=f(rows);messagesRef.current=rows},
      withReceiptState:(_c:unknown,n:unknown)=>n,mergeMissingMessages,anchorRef:{current:null},applyPinPage:vi.fn(),
      setHasMore,setHeavyDisplayLimit:vi.fn(),heavyChatRef:{current:true},setHeavyAnchorKey,
    });
    press();await complete;
    expect(roomMessages).toHaveBeenCalledWith('r','971:971');expect(setHasMore).not.toHaveBeenCalled();expect(setHeavyAnchorKey).not.toHaveBeenCalled();
    expect(rows.some(r=>r.seq===941)).toBe(true);
    expect(gaps).toEqual([expect.objectContaining({afterId:'m21',beforeId:'m941'})]);
  });
  it('old account notification completion cannot release new account lock',async()=>{
    const start=screen.indexOf('async function updateRoomNotifications('),end=screen.indexOf('const toggleRoomPin',start);
    let account='a';const busy={current:false},resolvers:((x:unknown)=>void)[]=[];
    const room={id:'r',muted:false,mentionNotifications:true};
    const muteChatRoom=vi.fn(()=>new Promise(r=>resolvers.push(r)));
    const fn=run(screen.slice(start,end),'updateRoomNotifications',{
      notificationBusyRef:busy,captureAccount:()=>account,isCapturedAccountCurrent:(a:string)=>a===account,
      roomsRef:{current:[room]},setNotificationBusy:vi.fn(),setError:vi.fn(),applyRooms:vi.fn(),hapticStrongSelection:vi.fn(),
      muteChatRoom,mergeRoomSnapshotFields:(a:unknown)=>a,roomDisplayTitle:()=>'',me:'me',showToast:vi.fn(),
    });
    const a=fn(room,true,false);account='b';busy.current=false;
    const b=fn(room,true,false);
    resolvers[0]!({room});await a;expect(busy.current).toBe(true);await fn(room,false,true);
    expect(muteChatRoom).toHaveBeenCalledTimes(2);
    resolvers[1]!({room});await b;expect(busy.current).toBe(false);
  });
});
describe('download completeness',()=>{
  it('rejects truncated/empty bytes and clears invalidated native temp; valid unknown size works',()=>{
    const start=api.indexOf('function validateRoomDownloadedPayload('),end=api.indexOf('export async function downloadRoomOriginal',start);
    const remove=vi.fn();class File {size=6;delete(){remove();}}
    const validate=run(api.slice(start,end),'validateRoomDownloadedPayload',{});
    expect(()=>validate(File,new Uint8Array(6),100,true)).toThrow(/incomplete/);
    expect(()=>validate(File,'native-temp',100,true)).toThrow(/incomplete/);
    expect(()=>validate(File,'native-temp',6,false)).toThrow(/deleted/);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(()=>validate(File,new Uint8Array(0),0,true)).toThrow(/incomplete/);
    expect(()=>validate(File,new Uint8Array(6),0,true)).not.toThrow();
    expect(()=>validate(File,'native-temp',6,true)).not.toThrow();
    for(const name of ['async function downloadRoomOriginalOnce','export async function downloadRoomDocument','async function roomVoiceFileUriOnce']) {
      const tail=api.slice(api.indexOf(name));
      expect(tail.indexOf('validateRoomDownloadedPayload(')).toBeLessThan(tail.indexOf('writeRoomFileAtomic('));
    }
  });
});
