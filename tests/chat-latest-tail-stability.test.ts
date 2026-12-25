import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { heavyWindowSlice, HEAVY_ANCHOR_GROWTH } from '../shared/roomChatLogic';

type Row = { key: string; height: number };
const row = (key: string, height = 48): Row => ({ key, height });
const keyOf = (item: Row) => item.key;
const heightOf = (items: readonly Row[]) => items.reduce((total, item) => total + item.height, 0);
const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('stable heavy chat latest window', () => {
  it('retains all old keys and increases measured content end by exactly the appended text height', () => {
    const items = Array.from({ length: 100 }, (_, i) => row('row-' + i, i === 75 ? 300 : 48));
    const before = heavyWindowSlice(items, 25, null, keyOf);
    const after = heavyWindowSlice([...items, row('new-text')], 25, null, keyOf, before.visible[0]!.key);
    expect(after.visible.map(keyOf)).toEqual([...before.visible.map(keyOf), 'new-text']);
    expect(heightOf(after.visible) - heightOf(before.visible)).toBe(48);
    expect(after.hidden).toBe(before.hidden);
    expect(after.hiddenBelow).toBe(0);
    expect(after.capped).toBe(false);
  });

  it('grows through consecutive sends, batches compaction at the cap, and always renders latest', () => {
    let items = Array.from({ length: 100 }, (_, i) => row('row-' + i, i === 75 ? 300 : 48));
    let window = heavyWindowSlice(items, 25, null, keyOf);
    let trims = 0;
    for (let i = 0; i < 80; i++) {
      const previous = window;
      items = [...items, row('new-' + i)];
      window = heavyWindowSlice(items, 25, null, keyOf, previous.visible[0]!.key);
      expect(window.visible.length).toBeLessThanOrEqual(25 + HEAVY_ANCHOR_GROWTH);
      expect(window.visible.at(-1)?.key).toBe('new-' + i);
      expect(window.hiddenBelow).toBe(0);
      if (window.hidden !== previous.hidden) {
        trims++;
        expect(previous.visible.length).toBe(25 + HEAVY_ANCHOR_GROWTH);
        expect(window.visible.length).toBe(25);
      } else expect(window.visible.slice(0, -1).map(keyOf)).toEqual(previous.visible.map(keyOf));
    }
    expect(trims).toBe(3);
  });

  it('preserves established history cap, growing older pages and deliberate reset', () => {
    const items = Array.from({ length: 100 }, (_, i) => row('row-' + i));
    const priorHead = 'row-75';
    expect(heavyWindowSlice(items, 25, 'row-10', keyOf, priorHead).visible.map(keyOf))
      .toEqual(items.slice(10, 60).map(keyOf));
    expect(heavyWindowSlice(items, 50, null, keyOf, priorHead).visible[0]?.key).toBe('row-50');
    expect(heavyWindowSlice(items, 25, null, keyOf, 'gone').visible[0]?.key).toBe('row-75');
    expect(heavyWindowSlice(items, 25, null, keyOf, null).visible[0]?.key).toBe('row-75');
  });

  it('scopes retention to an open room and excludes search/history and hidden opening', () => {
    expect(screen).toContain('const retainLatest = !searching && !historyAnchor && !openingHidden;');
    expect(screen).toContain('previous?.roomId === activeRoomId');
    expect(screen).toContain('previous.token === renderedOpeningToken ? previous.key : null');
    expect(screen).toContain('if (!searching && !historyAnchor)');
    expect(screen).toContain('latestHeavyHeadRef.current = null;\n            setHeavyAnchorKey(null);');
  });

  it('both platforms let measured layout own geometry during explicit composer follow', () => {
    const scroll = screen.slice(screen.indexOf('onScroll={event => {', screen.indexOf('{!chatListReady ?')), screen.indexOf('keyboardDismissMode="interactive"', screen.indexOf('{!chatListReady ?')));
    expect(scroll).toContain('if (!composerFollowing || revealedOpeningRef.current !== renderedOpeningToken)');
    expect(scroll).not.toContain('followComposerViewport()');
    expect(screen).toContain('maintainVisibleContentPosition={composerFollowRoom === activeRoomId');
    expect(screen).toContain('setComposerFollowRoom(roomId);');
    expect(screen).toContain('setComposerFollowRoom(null);');
    expect(screen).toContain('onBlur={() => { if (composerRoomCurrent()) cancelComposerFollow(); }}');
  });
});
