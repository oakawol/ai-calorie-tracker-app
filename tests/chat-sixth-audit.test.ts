import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';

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
