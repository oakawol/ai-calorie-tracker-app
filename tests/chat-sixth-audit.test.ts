import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { chatDistanceFromEnd, shouldSnapChatToEndOnLayoutChange, CHAT_TRULY_AT_END_DISTANCE_PX, createBoundedComposerFollower, composerFollowEndOffset } from '../shared/roomChatLogic';
import { compareMessageOrder, mergeMissingMessages, reconcileRoomHistoryRows } from '../shared/roomCacheLogic';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const ast = ts.createSourceFile('RoomChatScreen.tsx', screen, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function jsxCallback(name: string, scope: Record<string, unknown>) {
  let node: ts.Expression | undefined;
  function visit(n: ts.Node) {
    if (ts.isJsxAttribute(n) && n.name.getText(ast) === name
      && n.initializer && ts.isJsxExpression(n.initializer) && n.initializer.expression) {
      node = n.initializer.expression;
    }
    ts.forEachChild(n, visit);
  }
  visit(ast);
  if (!node) throw new Error('Callback not found: ' + name);
  const code = ts.transpileModule('const handler = ' + node.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(scope), code + ';return handler;')(...Object.values(scope)) as (...args: unknown[]) => void;
}

function storedCallback(name: string, scope: Record<string, unknown>) {
  let node: ts.Expression | undefined;
  function visit(n: ts.Node) {
    if (ts.isVariableDeclaration(n) && n.name.getText(ast) === name && n.initializer) node = ts.isCallExpression(n.initializer) ? n.initializer.arguments[0] : n.initializer;
    ts.forEachChild(n, visit);
  }
  visit(ast);
  if (!node) throw new Error('Callback not found: ' + name);
  const code = ts.transpileModule('const handler = ' + node.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(scope), code + ';return handler;')(...Object.values(scope)) as (...args: unknown[]) => unknown;
}

describe('sixth-agent native callback guards', () => {
  it('drops all late room A momentum and drag-end callbacks in room B', () => {
    const drag = { current: true }, programmatic = { current: true };
    const scope = {
      openRoomTokenRef: {current:2}, renderedOpeningToken:1,
      chatDraggingRef:drag, androidProgrammaticFollowRef:programmatic,
      Platform:{OS:'android'}, chatScrollResumeRef:{current:null},
      heavyChatRef:{current:false}, setChatScrolling:vi.fn(),
      setTimeout:vi.fn(),clearTimeout:vi.fn(),
    };
    for(const name of ['onScrollEndDrag','onMomentumScrollBegin','onMomentumScrollEnd']) jsxCallback(name,scope)();
    expect(drag.current).toBe(true);
    expect(programmatic.current).toBe(true);
    expect(scope.setChatScrolling).not.toHaveBeenCalled();
    expect(scope.setTimeout).not.toHaveBeenCalled();
  });
  it('does not jump after a user drag or exhausted retry budget', () => {
    const scrollToOffset = vi.fn();
    const scope = {
      openRoomTokenRef:{current:1},renderedOpeningToken:1,revealedOpeningRef:{current:1},
      chatDraggingRef:{current:true},scrollToIndexRetryRef:{current:0}, listRef:{current:{scrollToOffset}},
      requestAnimationFrame:vi.fn(),requestOpeningPosition:vi.fn(),
    };
    const callback = jsxCallback('onScrollToIndexFailed',scope);
    callback({index: 3, averageItemLength: 80});
    scope.chatDraggingRef.current = false;
    scope.scrollToIndexRetryRef.current = 2;
    callback({index: 3, averageItemLength: 80});
    expect(scrollToOffset).not.toHaveBeenCalled();
    expect(scope.requestAnimationFrame).not.toHaveBeenCalled();
  });
  it('guards account-sensitive delete handlers before cache or tombstone writes', () => {
    for (const marker of ['const album = await deleteRoomMessageForMe(roomId, target.id);','const updated = await deleteRoomMessage(roomId, target.id);']) {
      const post = screen.split(marker)[1]!;
      expect(post.indexOf('if (!isCapturedAccountCurrent(captured)) return;')).toBeLessThan(post.indexOf('removeCachedRoomMedia(roomId, target)'));
      expect(post.indexOf('if (!isCapturedAccountCurrent(captured)) return;')).toBeLessThan(post.indexOf('handleDeletedMessage(roomId, target.id, target)'));
    }
    expect(screen).toContain("finally {\n      if (isCapturedAccountCurrent(captured)) {\n        busyRef.current = false;\n        setBusy(false);");
  });
  it('does not mark unrelated photos in the global gallery as viewed', () => {
    expect(screen).toContain('album.every(item => sameAlbum(item, message))');
  });
  it('prevents overlapping pin writes and avoids prefetching the active room', () => {
    const pin = screen.split('onPin={() => {')[1]!;
    expect(pin.indexOf('pinPendingRef.current > 0')).toBeLessThan(pin.indexOf('pinPendingRef.current += 1'));
    expect(screen).toContain('if (activeRoomRef.current === room.id) return;\n          const writeFence = captureRoomCacheWriteFence');
  });
});


describe('next audit active-window safety', () => {
  it('follows two peer arrivals to actual padded end without composer focus', () => {
    for (const padding of [8,12,76]) {
      const viewport = {current:400}, content={current:1000+padding}, offset={current:600+padding};
      const scrollToOffset=vi.fn(({offset:y}:{offset:number})=>{offset.current=y;});
      const callback=storedCallback('scrollChatToEndIfNeeded',{
        followComposerViewport:()=>false,atBottomRef:{current:true},revealedOpeningRef:{current:1},openRoomTokenRef:{current:1},
        listLayoutHeightRef:viewport,listContentHeightRef:content,listOffsetYRef:offset,chatDraggingRef:{current:false},
        chatDistanceFromEnd,shouldSnapChatToEndOnLayoutChange,CHAT_TRULY_AT_END_DISTANCE_PX,listRef:{current:{scrollToOffset}},
      });
      for(let i=0;i<2;i++){
        const before=chatDistanceFromEnd(content.current,viewport.current,offset.current);
        content.current+=50;
        callback(false,before);
        expect(chatDistanceFromEnd(content.current,viewport.current,offset.current)).toBe(0);
      }
      expect(scrollToOffset).toHaveBeenCalledTimes(2);
    }
  });
  it('superseded manual jump cannot fire its stale retry RAF', () => {
    const scrollToIndex=vi.fn(), scrollToOffset=vi.fn(), frames: (()=>void)[]=[];
    const scope={
      openRoomTokenRef:{current:1},renderedOpeningToken:1,revealedOpeningRef:{current:1},
      chatDraggingRef:{current:false},scrollToIndexRetryRef:{current:0},listRef:{current:{scrollToOffset,scrollToIndex}},
      requestAnimationFrame:(fn:()=>void)=>frames.push(fn),requestOpeningPosition:vi.fn(),
      activeRoomRef:{current:'r'},activeRoom:{id:'r'},manualJumpRequestRef:{current:10},
      screenFocusedRef:{current:true},AppState:{currentState:'active'},manualJumpTargetRef:{current:{token:1,request:10,messageId:'m5'}},
      displayItemsRef:{current:Array.from({length:10},(_,i)=>({kind:'message',message:{id:'m'+i}}))},
    };
    jsxCallback('onScrollToIndexFailed',scope)({index:5,averageItemLength:50});
    expect(scrollToOffset).toHaveBeenCalledTimes(1);
    scope.manualJumpRequestRef.current++;
    frames[0]!();
    expect(scrollToIndex).not.toHaveBeenCalled();
  });
  it('re-resolves the intended message after prepending and regrouping rows', () => {
    const scrollToIndex=vi.fn(), scrollToOffset=vi.fn(), frames: (()=>void)[]=[];
    const row=(id:string)=>({kind:'message',message:{id}});
    const displayItemsRef:{current:unknown[]}={current:Array.from({length:10},(_,i)=>row('m'+i))};
    const scope={
      openRoomTokenRef:{current:1},renderedOpeningToken:1,revealedOpeningRef:{current:1},
      chatDraggingRef:{current:false},scrollToIndexRetryRef:{current:0},listRef:{current:{scrollToOffset,scrollToIndex}},
      requestAnimationFrame:(fn:()=>void)=>frames.push(fn),requestOpeningPosition:vi.fn(),
      activeRoomRef:{current:'r'},activeRoom:{id:'r'},manualJumpRequestRef:{current:10},
      screenFocusedRef:{current:true},AppState:{currentState:'active'},manualJumpTargetRef:{current:{token:1,request:10,messageId:'m5'}},displayItemsRef,
    };
    const failed=jsxCallback('onScrollToIndexFailed',scope);
    failed({index:5,averageItemLength:50});
    displayItemsRef.current=[...Array.from({length:10},(_,i)=>row('old'+i)),...displayItemsRef.current];
    frames.shift()!();
    expect(scrollToIndex).toHaveBeenLastCalledWith(expect.objectContaining({index:15}));
    failed({index:5,averageItemLength:50});
    expect(scrollToOffset).toHaveBeenLastCalledWith({offset:750,animated:false});
    displayItemsRef.current=[row('old'),{kind:'album',messages:[{id:'m4'},{id:'m5'}]}];
    frames.shift()!();
    expect(scrollToIndex).toHaveBeenLastCalledWith(expect.objectContaining({index:1}));
    scope.scrollToIndexRetryRef.current=0;
    failed({index:1,averageItemLength:50});
    displayItemsRef.current=[row('other')];
    frames.shift()!();
    expect(scrollToIndex).toHaveBeenCalledTimes(2);
  });
  it('drops manual retry frames when Social blurs or app backgrounds', () => {
    for (const hidden of ['blur','background']) {
      const frames:(()=>void)[]=[],scrollToIndex=vi.fn(),scrollToOffset=vi.fn();
      const scope={openRoomTokenRef:{current:1},renderedOpeningToken:1,revealedOpeningRef:{current:1},
        chatDraggingRef:{current:false},scrollToIndexRetryRef:{current:0},listRef:{current:{scrollToOffset,scrollToIndex}},
        requestAnimationFrame:(fn:()=>void)=>frames.push(fn),requestOpeningPosition:vi.fn(),
        activeRoomRef:{current:'r'},activeRoom:{id:'r'},manualJumpRequestRef:{current:1},
        screenFocusedRef:{current:true},AppState:{currentState:'active'},
        manualJumpTargetRef:{current:{token:1,request:1,messageId:'m'}},displayItemsRef:{current:[{kind:'message',message:{id:'m'}}]}};
      const failed=jsxCallback('onScrollToIndexFailed',scope);
      failed({index:0,averageItemLength:50});
      if(hidden==='blur') scope.screenFocusedRef.current=false;else scope.AppState.currentState='background';
      frames[0]!();failed({index:0,averageItemLength:50});
      expect(scrollToIndex).not.toHaveBeenCalled();expect(scrollToOffset).toHaveBeenCalledTimes(1);
    }
  });
  it('stale around response cannot revive a search-only hidden message', () => {
    const head={id:'head',roomId:'r',createdAt:2,userId:'u'}, old={id:'old',roomId:'r',createdAt:1,userId:'u'};
    const setMessages=vi.fn(), recordHistoryGaps=vi.fn();
    const result=storedCallback('applyAroundMessages',{
      messagesRef:{current:[head]},safeHistoryPage:(roomId: string, rows: typeof head[])=>reconcileRoomHistoryRows(rows,roomId,new Set(['old'])),recordHistoryGaps,
      compareMessageOrder, mergeMissingMessages, setMessages,setHasMore:vi.fn(),
    })('r',{messages:[old],hasMore:true,hasMoreAfter:true},[head]);
    expect(result).toEqual([head]);
    expect(setMessages).toHaveBeenCalledWith([head]);
    expect(recordHistoryGaps.mock.calls[0]?.[2]).toEqual([]);
  });
  it('search results navigate before any full action UI and reconnect is focus/open/sequence fenced', () => {
    const render=screen.slice(screen.indexOf('const renderChatRow ='),screen.indexOf('const renderChatRowRef ='));
    expect(render.indexOf('accessibilityLabel="Jump to message"')).toBeLessThan(render.indexOf('<MessageSwipe'));
    expect(render).toContain('onPress={() => jumpToMessage(message.id)}');
    expect(screen).toContain('focusAlive && isCapturedAccountCurrent(captured) && reconnectSequence === reconnectRequest');
    expect(screen).toContain('activeRoomRef.current === roomId && openRoomTokenRef.current === token;');
    expect(screen).toContain('if (!currentReconnect() || (openingPage && pageRequest < openingPage.applied)) return;');
    expect(screen).toContain('focusAlive = false; cancelReconnectRefresh?.();');
  });
});


describe('round three historical and presence geometry', () => {
  it('reconciles old edits and hides only same-room IDs actually returned by page', () => {
    const old={id:'old',roomId:'r',createdAt:1,userId:'u',editedAt:1,text:'before'};
    const edited={...old,editedAt:2,text:'after'};
    const hidden={...old,id:'hidden'};
    const foreign={...old,id:'foreign',roomId:'other'};
    const unrelated={...edited,id:'unrelated'};
    expect(reconcileRoomHistoryRows([old,hidden,foreign],'r',new Set(['hidden']),new Map([['old',edited],['unrelated',unrelated]]))).toEqual([edited]);
    const older=screen.slice(screen.indexOf('accessibilityLabel={historyGapCursor ? "Load missing messages"'));
    expect(older).toContain('openRoomTokenRef.current !== token');
    expect(older).toContain('const incoming = safeHistoryPage(roomId, result.messages);');
    expect(older).toContain('mergeMissingMessages(current, incoming, atFetchStart)');
  });

  it('typing collapse is cancellable, held during drag, and reduced motion reaches zero', () => {
    let lane: ts.FunctionDeclaration | undefined;
    function find(n:ts.Node) { if(ts.isFunctionDeclaration(n)&&n.name?.text==='ChatPresenceLane') lane=n; ts.forEachChild(n,find); }
    find(ast);
    let callback: ts.Expression | undefined;
    function findEffect(n:ts.Node) {
      if(ts.isCallExpression(n)&&n.expression.getText(ast)==='useEffect') callback=n.arguments[0];
      ts.forEachChild(n,findEffect);
    }
    findEffect(lane!);
    const code=ts.transpileModule('const effect = '+callback!.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
    const completed: ((data:{finished:boolean})=>void)[]=[];
    const stop=vi.fn(), setShown=vi.fn(), timing=vi.fn((_progress:unknown, _config:unknown)=>({start:(fn:typeof completed[number])=>completed.push(fn),stop}));
    const target={current:44},settled={current:null};
    const animatedHeight={};
    const run=(active:boolean,shown:boolean,holdRemoval:boolean,reducedMotion:boolean,laneHeight=44)=>new Function('active','shown','holdRemoval','reducedMotion','animatedHeight','laneHeight','lastLaneTargetRef','settledLaneHeightRef','Animated','Easing','setShown','expansionFollowRef','pendingExpansionSettleRef',code+';return effect();')(active,shown,holdRemoval,reducedMotion,animatedHeight,laneHeight,target,settled,{timing},{out:()=>null,cubic:null},setShown,{current:undefined},{current:undefined});
    expect(run(false,true,true,false)).toBeUndefined();
    expect(timing).not.toHaveBeenCalled();
    const cleanup=run(false,true,false,false);
    expect(timing.mock.calls[0]?.[1]).toMatchObject({toValue:0,duration:180});
    cleanup();
    const reverse=run(true,true,false,false);
    expect(timing.mock.calls[1]?.[1]).toMatchObject({toValue:44,duration:180});
    completed[0]!({finished:true});
    expect(setShown).not.toHaveBeenCalledWith(false);
    reverse();
    const stopAgain=run(false,true,false,true);
    expect(timing.mock.calls[2]?.[1]).toMatchObject({toValue:0,duration:0});
    completed[2]!({finished:true});
    expect(setShown).toHaveBeenCalledWith(false);
    stopAgain();
    // Keyboard resize targets 40/44 typing and 66/76 recording.
    // A direct height animation retains the current height
    // instead of remapping progress to a new size in the same tick.
    for (const [typingHeight, recordingHeight] of [[40,66],[44,76]]) {
      target.current=typingHeight!;
      const expand=run(true,true,false,false,recordingHeight);
      expect(timing.mock.calls.at(-1)?.[0]).toBe(animatedHeight);
      expect(timing.mock.calls.at(-1)?.[1]).toMatchObject({toValue:recordingHeight,duration:180});
      expand();
      const calls=timing.mock.calls.length;
      expect(run(true,true,true,false,typingHeight)).toBeUndefined();
      expect(timing.mock.calls.length).toBe(calls);
      const collapse=run(true,true,false,true,typingHeight);
      expect(timing.mock.calls.at(-1)?.[1]).toMatchObject({toValue:typingHeight,duration:0});
      collapse();
    }
    expect(screen).toContain('height: animatedHeight');
    expect(screen).not.toContain('handlePresenceLaneRemoving');
    expect(screen).not.toContain('const activeTyperCount =');
  });

  it('shrinking footer native clamp does not receive a competing extra scroll', () => {
    const follow=vi.fn(), content={current:1076};
    jsxCallback('onContentSizeChange',{
      openRoomTokenRef:{current:1},renderedOpeningToken:1,revealedOpeningRef:{current:1},
      showRoomSearch:false,showRoomSearchRef:{current:false},searchViewportRef:{current:null},
      listContentHeightRef:content,listLayoutHeightRef:{current:400},listOffsetYRef:{current:676},
      chatDistanceFromEnd,scrollChatToEndIfNeeded:follow,requestOpeningPosition:vi.fn(),
    })(0,1060);
    expect(content.current).toBe(1060);
    expect(follow).not.toHaveBeenCalled();
  });
});


describe('round four guarded footer and page reconciliation', () => {
  it('exhausted Android text glide budget still follows completed typing expansion once', () => {
    const follower=createBoundedComposerFollower();
    follower.arm(true);
    expect(follower.takeScroll(1058,400,610,true,false)?.animated).toBe(true);
    expect(follower.hasBudget()).toBe(false);
    const content={current:1058}, offset={current:658}, intent={current:5}, glide={current:false};
    const pending={current:null as (()=>void)|null};
    const follow=vi.fn(()=>{const move=follower.takeScroll(content.current,400,offset.current,true,false); if(move) offset.current=move.offset;});
    const scope={Platform:{OS:'android'},activeRoomRef:{current:'r'},composerFollowRoomRef:{current:'r'},openRoomTokenRef:{current:1},revealedOpeningRef:{current:1},
      manualJumpRequestRef:intent,chatDraggingRef:{current:false},chatCoveredRef:{current:false},heavyCappedRef:{current:false},showRoomSearchRef:{current:false},AppState:{currentState:'active'},
      trulyAtEndRef:{current:true},atBottomRef:{current:true},androidProgrammaticFollowRef:glide,pendingPresenceFollowRef:pending,
      listContentHeightRef:content,listLayoutHeightRef:{current:400},listOffsetYRef:offset,
      chatDistanceFromEnd,CHAT_TRULY_AT_END_DISTANCE_PX,androidComposerFollower:follower,followComposerViewport:follow};
    const capture=storedCallback('capturePresenceExpansionFollow',scope);
    const finish=capture() as ()=>void;
    content.current+=76;
    finish();
    expect(offset.current).toBe(734);
    expect(follow).toHaveBeenCalledTimes(1);
    finish(); // no extra movement when already at actual end
    expect(follow).toHaveBeenCalledTimes(1);
    const stale=capture() as ()=>void;
    intent.current++; content.current+=76;
    stale();
    expect(follow).toHaveBeenCalledTimes(1);
    const deferred=capture() as ()=>void;
    glide.current=true;
    deferred();
    expect(pending.current).not.toBeNull();
    expect(follow).toHaveBeenCalledTimes(1);
    glide.current=false;
    pending.current?.();
    expect(offset.current).toBe(810);
    expect(follow).toHaveBeenCalledTimes(2);
  });

  it('stale delete rejection cannot unlock or suppress delete in a new account', async () => {
    let account={accountId:'a',generation:1};
    let rejectA!:(error:Error)=>void, resolveB!:()=>void;
    const setError=vi.fn(), pending=new Set<string>();
    const guarded=storedCallback('runDeleteGuarded',{
      captureAccount:()=>account,isCapturedAccountCurrent:(value:typeof account)=>value===account,deletePendingRef:{current:pending},setError,
    });
    guarded('same',()=>new Promise((_resolve,reject)=>{rejectA=reject;}));
    account={accountId:'b',generation:2};
    const workB=vi.fn(()=>new Promise<void>(resolve=>{resolveB=resolve;}));
    guarded('same',workB);
    expect(workB).toHaveBeenCalledTimes(1);
    rejectA(new Error('old error'));
    await Promise.resolve(); await Promise.resolve();
    expect(setError).not.toHaveBeenCalled();
    guarded('same',workB);
    expect(workB).toHaveBeenCalledTimes(1);
    resolveB();
    await Promise.resolve();
  });

  it('fresh open/reconnect and derived jump anchor use same safe history input', () => {
    const open=screen.slice(screen.indexOf('const openRoom = useCallback'),screen.indexOf('// Layout effect so old account'));
    expect(open).toContain('const incoming = safeHistoryPage(room.id, result.messages)');
    expect(open).toContain('const safeCachedMessages = safeHistoryPage(room.id, cachedMessages)');
    expect(open).toContain('mergeCachedWithFresh(safeCachedMessages, incoming');
    expect(open).toContain('const liveIds = incoming.filter');
    const reconnect=screen.slice(screen.indexOf('const currentReconnect ='),screen.indexOf('socketRef.current = socket;',screen.indexOf('const currentReconnect =')));
    expect(reconnect).toContain('const incoming = safeHistoryPage(roomId, result.messages)');
    expect(reconnect).toContain('mergeFetchedMessages(current, incoming');
    expect(screen).toContain('const newlyLoaded = safeHistoryPage(roomId, result.messages).filter');
    expect(screen).toContain('const incoming = safeHistoryPage(done.roomId, result.messages);');
    expect(screen).toContain('activeRoomRef.current !== done.roomId || openRoomTokenRef.current !== token');
  });

  it('one initial list failure after ready retries once, while successful initial and stale focus do not', async () => {
    const code=screen.slice(screen.indexOf('    const recoverInitialList ='),screen.indexOf('    const syncCurrentProfile ='));
    const js=ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
    for (const [failed,seq,expected] of [[false,1,1],[true,1,2],[true,2,1]] as const) {
      const refresh=vi.fn(async()=>[]);
      if (failed) refresh.mockRejectedValueOnce(new Error('offline'));
      const setError=vi.fn();
      const run=new Function('refreshRooms','setError','setLoading','seq','let initialRecoveryRequested=false, initialReadySequence=1, reconnectSequence=seq, initialListError=null, initialListSucceeded=false, initialListSettled=false, hasBeenLive=true, successfulReconnectSequence=0; const focusCurrent=()=>true;'+js+';return loadRooms();');
      await run(refresh,setError,vi.fn(),seq); await Promise.resolve(); await Promise.resolve();
      expect(refresh).toHaveBeenCalledTimes(expected);
    }
  });
});


describe('round five confirmed regressions', () => {
  it('pin snapshot cannot overwrite later socket/local pin truth, across room change or pending mutation', () => {
    let account={accountId:'a',generation:1};
    const revision={current:0}, token={current:1}, pending={current:0}, active={current:'r'};
    const setPinnedIds=vi.fn();
    const capture=storedCallback('capturePinPage',{openRoomTokenRef:token,pinSnapshotRevisionRef:revision,pinPendingRef:pending,captureAccount:()=>account});
    const apply=storedCallback('applyPinPage',{isCapturedAccountCurrent:(old:typeof account)=>old===account,activeRoomRef:active,openRoomTokenRef:token,pinSnapshotRevisionRef:revision,pinPendingRef:pending,setPinnedIds});
    const before=capture('r');
    revision.current++;
    apply(before,[]);
    expect(setPinnedIds).not.toHaveBeenCalled();
    const current=capture('r');
    apply(current,['remote']);
    expect(setPinnedIds).toHaveBeenLastCalledWith(['remote']);
    pending.current=1;
    const staleDuringPin=capture('r');
    pending.current=0;
    apply(staleDuringPin,[]);
    expect(setPinnedIds).toHaveBeenCalledTimes(1);
    token.current++; account={accountId:'b',generation:2};
    apply(current,[]);
    expect(setPinnedIds).toHaveBeenCalledTimes(1);
    expect(screen).toContain('deferredPinsRef.current = { roomId: event.roomId, token: openRoomTokenRef.current, ids: event.pinnedMessageIds };');
  });

  it('nonfocused footer follows real end on both platforms without yanking near-end readers', () => {
    for (const OS of ['android','ios']) {
      const content={current:1008}, offset={current:608}, intent={current:1}, truly={current:true};
      const scrollToOffset=vi.fn(({offset:y}:{offset:number})=>{offset.current=y;});
      const follow=vi.fn();
      const capture=storedCallback('capturePresenceExpansionFollow',{
        Platform:{OS},activeRoomRef:{current:'r'},composerFollowRoomRef:{current:null},openRoomTokenRef:{current:1},revealedOpeningRef:{current:1},
        manualJumpRequestRef:intent,chatDraggingRef:{current:false},chatCoveredRef:{current:false},heavyCappedRef:{current:false},showRoomSearchRef:{current:false},
        AppState:{currentState:'active'},trulyAtEndRef:truly,atBottomRef:{current:true},androidProgrammaticFollowRef:{current:false},
        listContentHeightRef:content,listLayoutHeightRef:{current:400},listOffsetYRef:offset,chatDistanceFromEnd,composerFollowEndOffset,CHAT_TRULY_AT_END_DISTANCE_PX,
        listRef:{current:{scrollToOffset}},requestAnimationFrame:(fn:()=>void)=>fn(),followComposerViewport:follow,
      });
      const finish=capture() as ()=>void;
      content.current+=76; offset.current+=8; truly.current=false;
      finish();
      expect(offset.current).toBe(684);
      finish();
      expect(scrollToOffset).toHaveBeenCalledTimes(1);
      expect(follow).not.toHaveBeenCalled();
      expect(capture()).toBeUndefined(); // near-end alone isn't follow intent
      truly.current=true;
      const stale=capture() as ()=>void;
      intent.current++; content.current+=76;
      stale();
      expect(scrollToOffset).toHaveBeenCalledTimes(1);
    }
  });

  it('newer successful reconnect prevents old initial error and blur stops typing before socket close', async () => {
    const code=screen.slice(screen.indexOf('    const recoverInitialList ='),screen.indexOf('    const syncCurrentProfile ='));
    const js=ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
    const setError=vi.fn();
    const refresh=vi.fn(async()=>{throw new Error('old initial failure');});
    const run=new Function('refreshRooms','setError','setLoading','let initialRecoveryRequested=false, initialReadySequence=1, reconnectSequence=3, initialListError=null, initialListSucceeded=false, initialListSettled=false, hasBeenLive=true, successfulReconnectSequence=3; const focusCurrent=()=>true;'+js+';return loadRooms();');
    await run(refresh,setError,vi.fn());
    expect(setError).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen).toContain("if (initialListError) setError(current => current === initialListError ? '' : current);");
    expect(screen).toContain('if (isCapturedAccountCurrent(captured)) stopTypingRef.current(); flushRoomMessageCache(); scheduleSecretHide(); socket.close();');
    expect(screen).toContain("if (state === 'background') { stopTypingRef.current(); flushRoomMessageCache(); }");
  });
});
