import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const bridge=readFileSync('client/ChatNotificationBridge.tsx','utf8');
function run(source:string,result:string,scope:Record<string,unknown>) {
  return new Function(...Object.keys(scope),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return '+result)(...Object.values(scope));
}
describe('Round11 account and viewport ownership',()=>{
  it('old-account leave never cancels or deletes the new account file',async()=>{
    const start=screen.indexOf('const leaveRoomAndClean ='),end=screen.indexOf('const resolveReactionAction',start);
    let owner='A';const queueOwnerRef={current:'A'},queueRef={current:[{clientId:'A-file',roomId:'r',fileUri:'A-uri'}]};
    let finish!:()=>void;
    const cancelled=vi.fn(),removeQueuedEntryFiles=vi.fn(),removeRoomQueueEntries=vi.fn(),applyRooms=vi.fn(),evictPhotoBubbleRoom=vi.fn(),removeCachedRoom=vi.fn(),discardPendingVoiceDraft=vi.fn();
    const callback=run(screen.slice(start,end),'leaveRoomAndClean',{
      captureAccount:()=>({accountId:owner}),queueOwnerRef,queueRef,leaveRoom:()=>new Promise<void>(r=>{finish=r}),
      isCapturedAccountCurrent:(a:{accountId:string})=>a.accountId===owner,
      markQueueClientCancelled:cancelled,markQueueAlbumCancelled:vi.fn(),clearQueueEntryRetry:vi.fn(),removeQueuedEntryFiles,
      removeRoomQueueEntries,applyRooms,evictPhotoBubbleRoom,removeCachedRoom,discardPendingVoiceDraft,
    });
    const pending=callback('r');owner='B';queueOwnerRef.current='B';queueRef.current=[{clientId:'B-file',roomId:'r',fileUri:'B-uri'}];
    finish();await expect(pending).resolves.toBe(false);
    expect(cancelled).toHaveBeenCalledExactlyOnceWith('A-file');expect(removeQueuedEntryFiles).toHaveBeenCalledExactlyOnceWith({clientId:'A-file',roomId:'r',fileUri:'A-uri'});
    expect(removeRoomQueueEntries).toHaveBeenCalledExactlyOnceWith('A',['A-file'],'cancelled');
    expect(discardPendingVoiceDraft).toHaveBeenCalledExactlyOnceWith('A','r');
    expect(removeCachedRoom).toHaveBeenCalledExactlyOnceWith('A','r');
    expect(applyRooms).not.toHaveBeenCalled();expect(evictPhotoBubbleRoom).not.toHaveBeenCalled();
    expect(queueRef.current[0]?.clientId).toBe('B-file');
  });
  it('hidden screen still updates its local room ref but cannot re-enable global chat chrome',()=>{
    const start=screen.indexOf('useLayoutEffect(() => {\n    activeRoomRef.current = activeRoomId;');
    const end=screen.indexOf('}, [activeRoomId, activeRoom?.secret, showAiChat, screenFocused]);',start);
    const effect=screen.slice(start,end)+'})';
    const activeRoomRef={current:null},setActiveChatRoom=vi.fn(),setChatImmersive=vi.fn(),setChatFullBleed=vi.fn();
    const scope={activeRoomRef,activeRoomId:'r',screenFocused:false,showAiChat:false,secretActiveRoomRef:{current:true},
      useLayoutEffect:(f:()=>void)=>f(),setActiveChatRoom,setChatImmersive,setChatFullBleed};
    run(effect,'undefined',scope);
    expect(activeRoomRef.current).toBe('r');expect(setActiveChatRoom).not.toHaveBeenCalled();expect(setChatImmersive).not.toHaveBeenCalled();expect(setChatFullBleed).not.toHaveBeenCalled();
    run(effect,'undefined',{...scope,screenFocused:true});
    expect(setActiveChatRoom).toHaveBeenCalledWith('r',true);expect(setChatImmersive).toHaveBeenCalledWith(true);expect(setChatFullBleed).toHaveBeenCalledWith(true);
  });
  it('fullscreen reply duplicate taps queue once and late completion preserves a new draft',async()=>{
    const start=screen.indexOf('const sendFullImageReply ='),end=screen.indexOf('const saveFullImage =',start);
    const lock={current:null},draft={current:'first'},revision={current:1},clear=vi.fn(),sent=vi.fn(),sending=vi.fn();
    let settle!:(ok:boolean)=>void;const enqueueMessage=vi.fn(()=>new Promise<boolean>(r=>{settle=r}));
    const callback=run(screen.slice(start,end),'sendFullImageReply',{
      fullImageReplyRef:draft,fullImageReplyRevisionRef:revision,fullImageReplySendRef:lock,
      activeRoom:{id:'r'},fullImage:{message:{id:'p',deleted:false,queued:false}},composerRoomCurrent:()=>true,
      captureAccount:()=>({}),isCapturedAccountCurrent:()=>true,activeRoomRef:{current:'r'},
      renderedFullImageRequest:4,fullImageRequestRef:{current:4},fullImageRef:{current:{message:{id:'p'}}},
      latestLiveMessage:()=>({id:'p'}),resolveViewerMessage:()=>({id:'p'}),setFullImageReply:clear,setFullImageReplySent:sent,setFullImageReplySending:sending,
      runChatToggleCommand:async()=>false,newClientMessageId:()=> 'c',enqueueMessage,hapticStrongSelection:vi.fn(),setError:vi.fn(),
    });
    callback();callback();await vi.waitFor(()=>expect(enqueueMessage).toHaveBeenCalledTimes(1));
    expect(lock.current).not.toBeNull();draft.current='next';revision.current++;settle(true);
    await vi.waitFor(()=>expect(lock.current).toBeNull());
    expect(clear).not.toHaveBeenCalled();expect(sent).not.toHaveBeenCalledWith(true);expect(draft.current).toBe('next');
    callback();await vi.waitFor(()=>expect(enqueueMessage).toHaveBeenCalledTimes(2));settle(true);
    await vi.waitFor(()=>expect(clear).toHaveBeenCalledExactlyOnceWith(''));
  });
});
describe('Round11 stale share and membership checks',()=>{
  for (const media of ['voice','document']) {
    it(media+' checks current owner/live message immediately before sharing',async()=>{
      const start=screen.indexOf(media==='voice'?'const saveOriginal = async () => {':'const download = async () => {',media==='voice'?screen.indexOf('function VoiceBubble('):screen.indexOf('function DocumentBubble('));
      const end=screen.indexOf(media==='voice'?'const seek =':'const openPreview =',start);
      const code=screen.slice(start,end).replace("import('expo-sharing')","sharingModule()");
      let owner='A',live=true,resolveAvailability!:(yes:boolean)=>void;
      const shareAsync=vi.fn(),share=vi.fn(),removeRoomDownloadsForMessage=vi.fn();
      const current=run(code,media==='voice'?'saveOriginal':'download',{
        message:{id:'m',deleted:false,queued:false,kind:media},roomId:'r',mountedRef:{current:true},messageIdRef:{current:'m'},
        activeChatMediaCacheAccount:()=>owner,isLiveMessage:()=>live,downloadRoomOriginal:async()=> 'file:///private',
        downloadRoomDocument:async()=> 'file:///private',downloadBusyRef:{current:false},
        setError:vi.fn(),setState:vi.fn(),removeRoomDownloadsForMessage,
        sharingModule:async()=>({shareAsync,isAvailableAsync:()=>new Promise(r=>{resolveAvailability=r})}),Share:{share},
      });
      const pending=current();await vi.waitFor(()=>expect(resolveAvailability).toBeDefined());
      owner='B';live=false;resolveAvailability(true);await pending;
      expect(shareAsync).not.toHaveBeenCalled();expect(share).not.toHaveBeenCalled();expect(removeRoomDownloadsForMessage).not.toHaveBeenCalled();
    });
  }
  it('only successful accepted server pages opt into membership restoration',()=>{
    const matches=screen.match(/verifiedMembership: true/g);
    expect(matches).toHaveLength(2);
    expect(screen).toContain('{ prefetchStartedAt: now, writeFence, verifiedMembership: true }');
    expect(screen).toContain('{ writeFence, verifiedMembership: true }');
    expect(screen).toContain('{ writeFence: pending.writeFence }');
    expect(bridge).toContain('isCurrent: () => !cancelled, shouldReplayInitial: () => !cancelled && navigationIntent === 0');
  });
});
