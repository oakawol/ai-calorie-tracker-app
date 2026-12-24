import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { chatDistanceFromEnd, shouldSnapChatToEndOnLayoutChange, CHAT_TRULY_AT_END_DISTANCE_PX } from '../shared/roomChatLogic';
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
    if (ts.isVariableDeclaration(n) && n.name.getText(ast) === name && n.initializer && ts.isCallExpression(n.initializer)) node = n.initializer.arguments[0];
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
    expect(screen).toContain('if (activeRoomRef.current === room.id) return;\n          void roomMessages');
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
    };
    jsxCallback('onScrollToIndexFailed',scope)({index:5,averageItemLength:50});
    expect(scrollToOffset).toHaveBeenCalledTimes(1);
    scope.manualJumpRequestRef.current++;
    frames[0]!();
    expect(scrollToIndex).not.toHaveBeenCalled();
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
    expect(screen).toContain('if (!currentReconnect()) return;');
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
    const older=screen.slice(screen.indexOf('accessibilityLabel="Load older messages"'));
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
    const run=(active:boolean,shown:boolean,holdRemoval:boolean,reducedMotion:boolean)=>new Function('active','shown','holdRemoval','reducedMotion','progress','Animated','Easing','setShown',code+';return effect();')(active,shown,holdRemoval,reducedMotion,{}, {timing},{out:()=>null,cubic:null},setShown);
    expect(run(false,true,true,false)).toBeUndefined();
    expect(timing).not.toHaveBeenCalled();
    const cleanup=run(false,true,false,false);
    expect(timing.mock.calls[0]?.[1]).toMatchObject({toValue:0,duration:180});
    cleanup();
    const reverse=run(true,true,false,false);
    expect(timing.mock.calls[1]?.[1]).toMatchObject({toValue:1,duration:180});
    completed[0]!({finished:true});
    expect(setShown).not.toHaveBeenCalledWith(false);
    reverse();
    const stopAgain=run(false,true,false,true);
    expect(timing.mock.calls[2]?.[1]).toMatchObject({toValue:0,duration:0});
    completed[2]!({finished:true});
    expect(setShown).toHaveBeenCalledWith(false);
    stopAgain();
    expect(screen).not.toContain('handlePresenceLaneRemoving');
    expect(screen).not.toContain('const activeTyperCount =');
  });

  it('shrinking footer native clamp does not receive a competing extra scroll', () => {
    const follow=vi.fn(), content={current:1076};
    jsxCallback('onContentSizeChange',{
      openRoomTokenRef:{current:1},renderedOpeningToken:1,revealedOpeningRef:{current:1},
      listContentHeightRef:content,listLayoutHeightRef:{current:400},listOffsetYRef:{current:676},
      chatDistanceFromEnd,scrollChatToEndIfNeeded:follow,requestOpeningPosition:vi.fn(),
    })(0,1060);
    expect(content.current).toBe(1060);
    expect(follow).not.toHaveBeenCalled();
  });
});
