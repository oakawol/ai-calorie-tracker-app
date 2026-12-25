import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { protectRoomReplyQuote, scrubRoomReplyQuotes, restoreRoomReplyQuotes } from '../shared/roomReplyPrivacy';
import { filterTombstonedMessages, reconcileRoomHistoryRows } from '../shared/roomCacheLogic';
import { filterDeletedChatSearchRows, mergeRoomMessageReceiptState } from '../shared/roomChatLogic';
const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
function run(source:string,result:string,scope:Record<string,unknown>) {
  return new Function(...Object.keys(scope),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return '+result)(...Object.values(scope));
}
describe('Round10 interaction and deleted quote privacy',()=>{
  it('stale rendered composer cannot send or mutate the new room draft',async()=>{
    const start=screen.indexOf('const renderedAccountGeneration =');
    const end=screen.indexOf('const startChatGame',start);
    const draft={current:'B private draft'},active={current:'B'},token={current:2};
    const enqueueMessage=vi.fn(),setDraft=vi.fn(),updateMentionQuery=vi.fn();
    let complete:Promise<unknown>;
    const scope={accountGenerationRef:{current:1},activeRoom:{id:'A'},activeRoomRef:active,openRoomTokenRef:token,renderedOpeningToken:1,
      generationAccountRef:{current:'a'},accountId:'a',screenFocusedRef:{current:true},draftRef:draft,enqueueMessage,setDraft,
      act:(f:()=>Promise<unknown>)=>{complete=f();return complete}};
    const callbacks=run(screen.slice(start,end),'({sendText,composerRoomCurrent})',scope);
    const base=screen.indexOf('<RoomComposer\n');
    const changeStart=screen.indexOf('onChangeText={value => {',base);
    const changeEnd=screen.indexOf('onSelectionChange={cursor',changeStart);
    const change=run('const fn='+screen.slice(changeStart,changeEnd).trim().slice('onChangeText={'.length,-1),'fn',{
      composerRoomCurrent:callbacks.composerRoomCurrent,draftRef:draft,updateMentionQuery,
    });
    change('late A input');callbacks.sendText();await complete!;
    expect(draft.current).toBe('B private draft');expect(enqueueMessage).not.toHaveBeenCalled();expect(updateMentionQuery).not.toHaveBeenCalled();
  });
  it('each open, including same-room reopen, stops old typing before changing the token',()=>{
    const open=screen.slice(screen.indexOf('const openRoom ='),screen.indexOf('const openingPage =',screen.indexOf('const openRoom =')));
    expect(open.indexOf('stopTypingRef.current()')).toBeGreaterThan(0);
    expect(open.indexOf('stopTypingRef.current()')).toBeLessThan(open.indexOf('++openRoomTokenRef.current'));
  });
  it('delayed game success cannot resurrect deleted card or overwrite new local metadata',async()=>{
    const start=screen.indexOf('const handleGameAction ='),end=screen.indexOf('const sendStickerEmoji',start);
    const original={id:'g',roomId:'r',kind:'game',game:{version:1},deleted:false,read:false,delivered:false,text:'old',reactions:[]};
    let rows=[original] as any[];
    let resolve!:(v:unknown)=>void;
    const callback=run(screen.slice(start,end),'handleGameAction',{
      useCallback:(f:unknown)=>f,me:'me',gameInFlightRef:{current:new Set()},captureAccount:()=>({}),isCapturedAccountCurrent:()=>true,
      activeRoomRef:{current:'r'},optimisticChatGameAction:()=>null,shouldApplyGameHttpUpdate:()=>true,
      setGameBusyIds:vi.fn(),setError:vi.fn(),setMessages:(f:(v:any[])=>any[])=>{rows=f(rows)},
      actOnRoomGame:()=>new Promise(r=>{resolve=r}),mergeRoomMessageReceiptState,
    });
    const pending=callback(original,{});
    rows=[{...original,deleted:true,kind:'deleted',text:'',game:undefined}];
    resolve({...original,game:{version:2}});await pending;
    expect(rows[0]).toMatchObject({deleted:true,text:'',kind:'deleted'});
    rows=[{...original,text:'local',read:true,reactions:[{emoji:'x'}]}];
    const second=callback(original,{});resolve({...original,game:{version:3}});await second;
    expect(rows[0]).toMatchObject({text:'local',read:true,reactions:[{emoji:'x'}],game:{version:3}});
  });
  it('confirmed room pin remains pinned when list refresh fails',async()=>{
    const start=screen.indexOf('const toggleRoomPin ='),end=screen.indexOf('const persistQueue',start);
    let room={id:'r',pinned:false};const roomsRef={current:[room]};
    const refreshRooms=vi.fn(async()=>{throw new Error('offline')});let complete:Promise<unknown>;
    const callback=run(screen.slice(start,end),'toggleRoomPin',{
      act:(f:()=>Promise<unknown>)=>{complete=f();return complete},captureAccount:()=>({}),isCapturedAccountCurrent:()=>true,
      roomsRef,applyRooms:(rows:typeof room[])=>{room=rows[0]!;roomsRef.current=rows},pinChatRoom:vi.fn(async()=>{}),refreshRooms,
    });
    callback(room);await complete!;await Promise.resolve();
    expect(room.pinned).toBe(true);expect(refreshRooms).toHaveBeenCalledTimes(1);
  });
  it('deleted and hidden target quotes scrub text/media from active/cache/search snapshots, confirmed undo restores',()=>{
    const target={id:'old',roomId:'r',userId:'u',senderName:'User',kind:'image',text:'private',deleted:false,createdAt:1,bytes:200,mimeType:'image/jpeg',width:100};
    const quote={id:'reply',roomId:'r',userId:'v',createdAt:2,replyTo:{...target,fileName:'private.jpg'},text:'reply'};
    const gone=new Set(['old']);
    const clean=scrubRoomReplyQuotes([quote],gone);
    expect(clean[0]?.replyTo).toEqual({id:'old',userId:'u',senderName:'User',kind:'deleted',text:'',deleted:true,durationMs:0,bytes:0});
    expect(scrubRoomReplyQuotes(clean,gone)).toBe(clean);
    for (const rows of [
      filterTombstonedMessages([quote],['old']),
      reconcileRoomHistoryRows([quote],'r',gone),
      filterDeletedChatSearchRows([quote],[],'r',gone),
    ]) expect(rows[0]?.replyTo).toMatchObject({deleted:true,text:'',kind:'deleted'});
    expect(restoreRoomReplyQuotes(clean,target)[0]?.replyTo).toMatchObject({deleted:false,text:'private',width:100});
    expect(restoreRoomReplyQuotes(clean,{...target,deleted:true})).toBe(clean);
  });
  it('delayed flush acknowledgement cannot restore scrubbed quote even after opening fence changes',()=>{
    const start=screen.indexOf('const confirmed = typeof entry.queueSeq');
    const end=screen.indexOf('} catch (e)',start);
    const oldReply={id:'target',senderName:'U',userId:'u',kind:'image',text:'private',deleted:false,fileName:'secret.jpg'};
    const confirmed={id:'server',roomId:'r',userId:'me',clientMessageId:'c',replyTo:oldReply,read:false,delivered:false};
    const queued={...confirmed,id:'local-c',queued:true,replyTo:{...oldReply,kind:'deleted',deleted:true,text:'',fileName:undefined}};
    let rows=[queued];
    run(screen.slice(start,end),'undefined',{
      entry:{roomId:'r',clientId:'c',queueSeq:1},message:confirmed,setMessages:(f:(v:any[])=>any[])=>{rows=f(rows)},
      mergeRoomMessageReceiptState,protectRoomReplyQuote,searchDeletedIds:()=>undefined,resortQueuedBubbles:(x:unknown)=>x,
    });
    expect(rows[0]).toMatchObject({id:'server',replyTo:{kind:'deleted',deleted:true,text:''}});
    expect(rows[0]?.replyTo.fileName).toBeUndefined();
    expect(screen).toContain('protectRoomReplyQuote(item, updated, searchDeletedIds(sentRoomId))');
    // Reaction acknowledgements now merge only reaction fields (see sprint12).
    expect(screen).toContain('updated.reactions.filter(reaction => reaction.userId === me)');
  });

});
describe('strict voice preview acknowledgment',()=>{
  function setup() {
    const start=screen.indexOf('const commitVoiceDraft ='),end=screen.indexOf('const enqueueAlbum =',start);
    const preview={uri:'file:///raw.m4a',roomId:'r',durationMs:1000,waveform:[1]};
    const pendingVoiceDraftRef={current:new Map()};
    const voiceRef={current:preview as typeof preview|null};
    const copies=vi.fn(async()=> 'file:///room-queue/one-voice.m4a'),id=vi.fn(()=> 'one');
    const commit=vi.fn().mockResolvedValueOnce('failed').mockResolvedValueOnce('uncertain').mockResolvedValueOnce('committed');
    const persistQueue=vi.fn(),deleteVoiceFile=vi.fn(),removeQueuedFile=vi.fn(),setVoicePreviewBoth=vi.fn((v:typeof preview|null)=>{voiceRef.current=v});
    let account='a';const activeRoomRef={current:'r'},queueOwnerRef={current:'a'},release=vi.fn(),generationAccountRef={current:'a'};
    let clearDraft:(()=>Promise<void>)|undefined;const unregister=vi.fn();
    const callback=run(screen.slice(start,end),'commitVoiceDraft',{
      pendingVoiceDraftRef,voicePreviewRef:voiceRef,generationAccountRef,registerStrictRoomQueueDraftCleanup:(_owner:string,_id:string,fn:()=>Promise<void>)=>{clearDraft=fn;return unregister;},removeQueuedFile,deferQueueFileCleanup:vi.fn(),captureAccount:()=>({accountId:'a'}),isCapturedAccountCurrent:(c:{accountId:string})=>c.accountId===account,
      activeRoomRef,queueOwnerRef,queueRef:{current:[]},meRef:{current:'a'},
      isQueueEntryTerminal:()=>false,isQueueEntryCancelled:()=>false,isQueueEntryDropped:()=>false,isQueueEntryClaimed:()=>false,
      reserveQueueOrder:()=>({seq:3,release}),newClientMessageId:id,persistQueuedFile:copies,commitRoomQueueEntries:commit,
      persistQueue,setMessages:vi.fn(),queuedToMessage:vi.fn(),resortQueuedBubbles:vi.fn(),deleteVoiceFile,setVoicePreviewBoth,setReplyTo:vi.fn(),flushQueue:vi.fn(),
    });
    return {callback,preview,pendingVoiceDraftRef,voiceRef,copies,id,commit,persistQueue,deleteVoiceFile,removeQueuedFile,setVoicePreviewBoth,unregister,activeRoomRef,queueOwnerRef,clearDraft:()=>clearDraft!(),changeAccount:(a:string)=>{account=a;generationAccountRef.current=a}};
  }
  it('failed and uncertain commit leave the original visible; retry same stable id and copied URI, only publish on ack',async()=>{
    const f=setup(),owner={accountId:'a'};
    await expect(f.callback(f.preview,owner,'reply')).rejects.toThrow(/could not be saved/);
    expect(f.voiceRef.current).toBe(f.preview);expect(f.persistQueue).not.toHaveBeenCalled();expect(f.deleteVoiceFile).not.toHaveBeenCalled();
    await expect(f.callback(f.preview,owner,'reply')).rejects.toThrow(/not confirmed/);
    expect(f.voiceRef.current).toBe(f.preview);expect(f.persistQueue).not.toHaveBeenCalled();
    await expect(f.callback(f.preview,owner,'reply')).resolves.toBe(true);
    expect(f.id).toHaveBeenCalledTimes(1);expect(f.copies).toHaveBeenCalledTimes(1);
    expect(f.commit.mock.calls.map(call=>call[1][0].clientId)).toEqual(['one','one','one']);
    expect(f.commit.mock.calls.map(call=>call[1][0].fileUri)).toEqual(Array(3).fill('file:///room-queue/one-voice.m4a'));
    expect(f.persistQueue).toHaveBeenCalledTimes(1);expect(f.persistQueue.mock.calls[0]?.[1]).toEqual({alreadyCommitted:true});expect(f.deleteVoiceFile).toHaveBeenCalledExactlyOnceWith(f.preview.uri);
    expect(f.voiceRef.current).toBeNull();expect(f.pendingVoiceDraftRef.current.size).toBe(0);
  });
  it('committed result after account switch preserves new account UI and durable queued copy',async()=>{
    const f=setup();
    let finish!:(v:string)=>void;
    f.commit.mockReset().mockImplementation(()=>new Promise(r=>{finish=r}));
    const pending=f.callback(f.preview,{accountId:'a'});
    await vi.waitFor(()=>expect(f.commit).toHaveBeenCalled());
    f.changeAccount('b');f.queueOwnerRef.current='b';f.activeRoomRef.current='other';
    finish('committed');await pending;
    expect(f.persistQueue).not.toHaveBeenCalled();expect(f.setVoicePreviewBoth).not.toHaveBeenCalled();
    expect(f.deleteVoiceFile).toHaveBeenCalledExactlyOnceWith(f.preview.uri);
    expect(f.pendingVoiceDraftRef.current.size).toBe(0);
  });
  it('explicit account clear forgets failed draft and both files, and late copy cannot resurrect it',async()=>{
    const f=setup();
    await expect(f.callback(f.preview,{accountId:'a'})).rejects.toThrow(/could not be saved/);
    await f.clearDraft();
    expect(f.pendingVoiceDraftRef.current.size).toBe(0);
    expect(f.deleteVoiceFile).toHaveBeenCalledWith(f.preview.uri);
    expect(f.removeQueuedFile).toHaveBeenCalledWith('file:///room-queue/one-voice.m4a');
    expect(f.voiceRef.current).toBeNull();
    const late=setup();let finish!:(v:string)=>void;late.copies.mockImplementation(()=>new Promise(r=>{finish=r}));
    const attempt=late.callback(late.preview,{accountId:'a'});
    await vi.waitFor(()=>expect(late.copies).toHaveBeenCalled());
    await late.clearDraft();finish('file:///room-queue/late.m4a');await expect(attempt).resolves.toBe(false);
    expect(late.commit).not.toHaveBeenCalled();expect(late.removeQueuedFile).toHaveBeenCalledWith('file:///room-queue/late.m4a');
    expect(late.pendingVoiceDraftRef.current.size).toBe(0);
  });

});
