import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { chatDistanceFromEnd, CHAT_AT_BOTTOM_DISTANCE_PX, CHAT_TRULY_AT_END_DISTANCE_PX } from '../shared/roomChatLogic';
import { ownReadCursorIds, unreadMessageIds, countNotViewed, gatedViewedReadMark } from '../shared/unreadChat';
const room=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const profile=readFileSync('client/RoomProfile.tsx','utf8');
const between=(s:string,a:string,b:string)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
function run(source:string,result:string,scope:Record<string,unknown>){
  return new Function(...Object.keys(scope),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return '+result)(...Object.values(scope));
}
const ref=<T>(current:T)=>({current});
const row=(id:string,seq:number)=>({id,roomId:'r',userId:'peer',kind:'text',createdAt:seq,seq,deleted:false});

describe('honest native file handoff, no real media',()=>{
  for(const surface of ['voice','document','profile'])for(const scenario of ['android-missing','android-native','ios-fallback','android-stale','android-error']){
    it(surface+' '+scenario,async()=>{
      const source=surface==='profile'?between(profile,'  const openDocument =','  const openVideo =')
        :surface==='voice'?between(room,'  const saveOriginal = async','  const seek =')
        :between(room,'  const download = async','  const openPreview =');
      let available= scenario==='android-native'||scenario==='android-error'||scenario==='android-stale';
      let live=true;
      const native=vi.fn(async()=>{if(scenario==='android-error')throw new Error('native failed');});
      const share=vi.fn(async(_payload: unknown)=>undefined),setError=vi.fn(),setState=vi.fn(),onToast=vi.fn(),openingDocumentRef=ref('');
      const message={id:'m',kind:surface==='voice'?'voice':'document',deleted:false,queued:false,fileName:'file.mock',mimeType:'application/octet-stream'};
      const module=async()=>available?{shareAsync:native,isAvailableAsync:async()=>{if(scenario==='android-stale')live=false;return true}}:null;
      const scope={
        roomId:'r',message,room:{id:'r'},me:'owner',ownerRef:ref('owner'),roomIdRef:ref('r'),
        visibleRef:{get current(){return live}},mountedRef:ref(true),documentOpenSeqRef:ref(0),openingDocumentRef,setOpeningDocument:vi.fn(),
        messageIdRef:ref('m'),activeChatMediaCacheAccount:()=> 'owner',isLiveMessage:()=>live,messageAvailable:(item:typeof message)=>!item.deleted && live,downloadBusyRef:ref(false),
        setState,setError,onToast,removeRoomDownloadsForMessage:vi.fn(),downloadRoomOriginal:async()=> 'file:///synthetic-original',
        downloadRoomDocument:async()=> 'file:///synthetic-document',sharingModule:module,Share:{share},
        Platform:{OS:scenario==='ios-fallback'?'ios':'android'}
      };
      const callback=run(source.replace("import('expo-sharing')","sharingModule()"),surface==='profile'?'openDocument':surface==='voice'?'saveOriginal':'download',scope);
      await callback(message);
      if(scenario==='android-native'){
        expect(native).toHaveBeenCalledTimes(1);expect(share).not.toHaveBeenCalled();
        if(surface==='document')expect(setState).toHaveBeenLastCalledWith('saved');
      }else if(scenario==='ios-fallback'){
        expect(share).toHaveBeenCalledTimes(1);expect(native).not.toHaveBeenCalled();
        expect(share.mock.calls[0]?.[0]).toMatchObject({url:expect.stringContaining('file:///synthetic')});
        if(surface==='document')expect(setState).toHaveBeenLastCalledWith('saved');
      }else if(scenario==='android-missing'){
        expect(share).not.toHaveBeenCalled();expect(native).not.toHaveBeenCalled();
        expect(surface==='profile'?onToast:setError).toHaveBeenLastCalledWith(expect.stringContaining('File sharing is unavailable'));
        if(surface==='document')expect(setState).toHaveBeenLastCalledWith('idle');
      }else if(scenario==='android-stale'){
        expect(native).not.toHaveBeenCalled();expect(share).not.toHaveBeenCalled();
        expect(setState).not.toHaveBeenCalledWith('saved');
      }else{
        expect(native).toHaveBeenCalledTimes(1);expect(share).not.toHaveBeenCalled();
        expect(setState).not.toHaveBeenCalledWith('saved');
        if(surface==='document')expect(setState).toHaveBeenLastCalledWith('idle');
      }
      expect(openingDocumentRef.current).toBe('');
    });
  }
});

describe('new-below IDs remain until genuine view/read or removal',()=>{
  it('covered near-bottom, layout change and measured true bottom do not falsely consume unseen IDs; actual read does',()=>{
    const source=between(room,'onScroll={event => {\n          if (openRoomTokenRef.current','keyboardDismissMode=').trim().slice('onScroll={'.length,-1);
    const badge=ref(new Set(['a','b'])),count=vi.fn(),atBottom=ref(false),trulyAtEnd=ref(false);
    const scroll=run('const fn='+source,'fn',{
      openRoomTokenRef:ref(1),renderedOpeningToken:1,showRoomSearch:false,showRoomSearchRef:ref(false),searchViewportRef:ref(null),listOffsetYRef:ref(0),
      listContentHeightRef:ref(1040),listLayoutHeightRef:ref(400),composerFollowRoomRef:ref(null),activeRoomId:'r',revealedOpeningRef:ref(1),
      positionedKeyRef:ref('r'),messageScroll:vi.fn(),atBottomRef:atBottom,trulyAtEndRef:trulyAtEnd,heavyCappedRef:ref(false),
      chatDistanceFromEnd,CHAT_AT_BOTTOM_DISTANCE_PX,CHAT_TRULY_AT_END_DISTANCE_PX,heavyLatchAnchorRef:ref(null),setHeavyAnchorKey:vi.fn(),setHeavyDisplayLimit:vi.fn(),
      setChatAtBottom:vi.fn(),newBelowIdsRef:badge,setNewBelowCount:count,
      heavyBottomExitAnchor:()=>null,displayItemsRef:ref([]),heavyChat:false,roomSearch:'',chatDisplayItemKey:vi.fn(),displayItemMessageIds:vi.fn(),
    });
    scroll({nativeEvent:{contentOffset:{y:560},contentSize:{height:1040},layoutMeasurement:{height:400}}});
    expect(atBottom.current).toBe(true);expect(trulyAtEnd.current).toBe(false);expect([...badge.current]).toEqual(['a','b']);
    scroll({nativeEvent:{contentOffset:{y:740},contentSize:{height:1040},layoutMeasurement:{height:300}}});
    expect(trulyAtEnd.current).toBe(true);expect([...badge.current]).toEqual(['a','b']);expect(count).not.toHaveBeenCalled();
    const viewedIdsRef=ref(new Set(['a'])),messagesRef=ref([row('a',1),row('b',2)]);
    const apply=run(between(room,'  const applyViewedChange =','  applyViewedChangeRef.current ='),'applyViewedChange',{
      useCallback:(fn:unknown)=>fn,messagesRef,newBelowIdsRef:badge,viewedIdsRef,setNewBelowCount:count,anchorRef:ref(null),
      lastMarkedReadRef:ref(0),lastMarkedReadSeqRef:ref(0),meRef:ref('me'),gatedViewedReadMark,unreadMessageIds,
      noAnchorUnreadRoomRef:ref(null),queuePendingRead:vi.fn(),
    });
    apply('r');expect([...badge.current]).toEqual(['b']);expect(count).toHaveBeenLastCalledWith(1);
    viewedIdsRef.current.add('b');apply('r');expect(badge.current.size).toBe(0);expect(count).toHaveBeenLastCalledWith(0);
  });
  it('own read from another device completes anchor and clears only cursor-covered badge',()=>{
    const badge=ref(new Set(['a','b'])),count=vi.fn(),messages=[row('a',1),row('b',2)];
    const apply=run('function eventHandler(event){'+between(room,"      if (event.type === 'read' && event.userId === meRef.current && activeRoomRef.current === event.roomId)","      if (event.type === 'read' && event.userId === meRef.current && activeRoomRef.current !== event.roomId)")+'}','eventHandler',{
      meRef:ref('me'),activeRoomRef:ref('r'),messagesRef:ref(messages),lastMarkedReadRef:ref(0),lastMarkedReadSeqRef:ref(0),
      owned:ref(null),viewedIdsRef:ref(new Set()),newBelowIdsRef:badge,setNewBelowCount:count,ownReadCursorIds,
      anchorRef:ref({roomId:'r',count:1,firstUnreadId:'a',at:1,seq:1,unloadedCount:0}),unreadMessageIds:()=>['a'],countNotViewed,
      setUnreadAnchor:vi.fn(),setUnreadRemaining:vi.fn(),applyRooms:vi.fn(),clearUnreadInRooms:vi.fn(),roomsRef:ref([]),applyViewedChangeRef:ref(vi.fn()),
    });
    apply({type:'read',userId:'me',roomId:'r',seq:1,at:1});expect([...badge.current]).toEqual(['b']);expect(count).toHaveBeenLastCalledWith(1);
  });
  it('late first-page summary preserves arrivals tracked since cached reveal',()=>{
    const marker='      // A fresh-page summary can arrive after cached content was';
    const badge=ref(new Set(['a','b'])),count=vi.fn();
    const source=between(room,marker,'    } catch (e) {\n      // Offline with cache');
    for(const freshAnchor of [null,{roomId:'r'}]){
      run(source,'undefined',{
        newBelowIdsRef:badge,setNewBelowCount:count,freshAnchor,revealedOpeningRef:ref(1),token:1,
        atBottomRef:ref(false),trulyAtEndRef:ref(false),setUnreadHighlight:vi.fn(),freshUnreadIds:[],setTimeout:vi.fn(),
      });
      expect(count).toHaveBeenLastCalledWith(2);expect(badge.current.size).toBe(2);
    }
  });
  it('removed message drops badge even if server unread already reconciled',()=>{
    const badge=ref(new Set(['a','b'])),count=vi.fn(),unread=vi.fn();
    const start=room.indexOf('  const removedUnreadInfo =');
    const end=room.indexOf('}, [messageUnreadInfo]);',start)+'}, [messageUnreadInfo]);'.length;
    const remove=run(room.slice(start,end),'removedUnreadInfo',{
      useCallback:(fn:unknown)=>fn,messageUnreadInfo:()=>({wasUnread:false,mentioned:false}),anchorRef:ref(null),activeRoomRef:ref('r'),newBelowIdsRef:badge,setNewBelowCount:count,setUnreadRemaining:unread,
    });
    remove('r',row('a',1));expect([...badge.current]).toEqual(['b']);expect(count).toHaveBeenLastCalledWith(1);expect(unread).not.toHaveBeenCalled();
  });
});

describe('deferred delete cannot erase newer reply',()=>{
  it('deletion A keeps reply B and removes A through actual onDeleteForMe callback',async()=>{
    const a=row('a',1),b=row('b',2);let reply=a,rows=[a,b],resolve!:()=>void;const pending=new Promise<void>(done=>{resolve=done});let operation:Promise<void>|undefined;
    const setter=(next:any)=>{reply=typeof next==='function'?next(reply):next};
    const actualClear=room.match(/setReplyTo\(current => current\?\.id === messageId \? null : current\);/)?.[0];
    const clear=run('function clear(messageId){'+actualClear+'}','clear',{setReplyTo:setter});
    const code=between(room,'        onDeleteForMe={() => {','        onUnsend=').trim().slice('onDeleteForMe={'.length,-1);
    const callback=run('const handler='+code,'handler',{
      actionFor:a,me:'me',latestLiveMessage:()=>a,captureAccount:()=>({accountId:'owner'}),activeRoom:{id:'r'},setActionFor:vi.fn(),runDeleteGuarded:(_key:string,fn:()=>Promise<void>)=>{operation=fn()},
      deleteRoomMessageForMe:()=>pending,isCapturedAccountCurrent:()=>true,removeCachedRoomMedia:vi.fn(),handleDeletedMessage:(_room:string,id:string)=>clear(id),
      removedUnreadInfo:()=>({}),applyRooms:vi.fn(),applyHiddenToRooms:()=>[],roomsRef:ref([]),meRef:ref('me'),activeRoomRef:ref('r'),setMessages:(fn:(current:typeof rows)=>typeof rows)=>{rows=fn(rows)},
      refreshAlbumCountsAfterRemoval:(current:typeof rows)=>current,pinSnapshotRevisionRef:ref(0),setPinnedIds:vi.fn(),showToast:vi.fn(),refreshRooms:async()=>undefined,replyTo:a,setReplyTo:setter,
    });
    callback();reply=b;resolve();await operation;
    expect(rows.map(item=>item.id)).toEqual(['b']);expect(reply).toBe(b);
  });
});
