import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { musicDriftDecision, shouldApplyMusicSync, shouldApplyMusicCorrection, shouldClearMusicEndedSent, MUSIC_SYNC_MIN_GAP_MS, MUSIC_CORRECTION_MIN_GAP_MS, MUSIC_PAUSED_SEEK_DIFF_MS } from '../shared/roomMusic';
import { applyRoomFieldToRooms } from '../shared/roomCacheLogic';

const room = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const party = readFileSync('client/RoomMusicParty.tsx', 'utf8');
const between = (source: string, a: string, b: string) => source.slice(source.indexOf(a), source.indexOf(b, source.indexOf(a)));
const compile = (source: string) => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
function run(source: string, result: string, scope: Record<string, unknown>) {
  return new Function(...Object.keys(scope), compile(source) + ';return ' + result)(...Object.values(scope));
}
const ref = <T>(current: T) => ({ current });
function deferred() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }

describe('shared transport command intent, synthetic counters only', () => {
  for (const change of ['pause-noop', 'seek-throttle', 'leave', 'new-song', 'new-player', 'new-room', 'same-control-native-tick', 'unmount']) {
    it(change, async () => {
      vi.useFakeTimers(); vi.setSystemTime(10000);
      try {
        const seek = deferred();
        const player = { seekTo: vi.fn(() => seek.promise), play: vi.fn(), pause: vi.fn() };
        const playerRef = ref(player), mountedRef = ref(true);
        const syncIntentRef = ref({ fields: [], generation: 0 });
        const syncCommandRef = ref(0), lastSyncRef = ref(0);
        const scope = {
          roomId: 'r', me: 'owner', joined: true, music: { status: 'playing', positionMs: 4000, updatedAt: 10000, serverNow: 10000, durationMs: 60000 },
          currentSong: { id: 's', streamUrl: 'synthetic-only', durationMs: 60000 }, player, playerRef,
          playerStatus: { isLoaded: true, isBuffering: false, playing: false, didJustFinish: false, currentTime: 0, duration: 60 },
          syncIntentRef, syncCommandRef, lastSyncRef, mountedRef, lastCorrectionRef: ref(0), activeSongKeyRef: ref(''), endedSentRef: ref(''), endedArmedRef: ref(false),
          clockOffsetMs: 0, setSyncRetry: vi.fn(), syncRetry: 0, musicDriftDecision, shouldApplyMusicSync, shouldApplyMusicCorrection, shouldClearMusicEndedSent,
          MUSIC_SYNC_MIN_GAP_MS, MUSIC_CORRECTION_MIN_GAP_MS, MUSIC_PAUSED_SEEK_DIFF_MS,
          useEffect: (fn: () => unknown) => fn(),
        };
        const fields = between(party, '  const syncFields =', '  const clockOffsetMs =');
        const effect = between(party, '  // Synchronize expo-audio player state', '  // Report the loaded track length');
        const render = () => run(fields + effect, 'syncGeneration', scope);
        const first = render();
        expect(player.seekTo).toHaveBeenCalledTimes(1); expect(player.play).not.toHaveBeenCalled();
        if (change === 'pause-noop') {
          scope.music = { ...scope.music, status: 'paused' }; scope.playerStatus.currentTime = 4;
        } else if (change === 'seek-throttle') scope.music = { ...scope.music, positionMs: 9000 };
        else if (change === 'leave') scope.joined = false;
        else if (change === 'new-song') scope.currentSong = { ...scope.currentSong, id: 'other' };
        else if (change === 'new-player') { scope.player = { seekTo: vi.fn(() => new Promise<void>(() => {})), play: vi.fn(), pause: vi.fn() }; playerRef.current = scope.player; }
        else if (change === 'new-room') scope.roomId = 'next';
        else if (change === 'same-control-native-tick') scope.playerStatus.currentTime = 4;
        else if (change === 'unmount') mountedRef.current = false;
        if (change !== 'unmount') {
          // A new track may issue a legitimate separate pending command.
          // Our check is only whether the older deferred seek can play.
          if (change === 'new-song') player.seekTo.mockImplementationOnce(() => new Promise<void>(() => {}));
          const next = render();
          expect(next === first).toBe(change === 'same-control-native-tick');
        }
        seek.resolve(); await seek.promise; await Promise.resolve();
        expect(player.play).toHaveBeenCalledTimes(change === 'same-control-native-tick' ? 1 : 0);
      } finally { vi.useRealTimers(); }
    });
  }
});
describe('pin navigation during search debounce', () => {
  for (const opening of [false, true]) it(opening ? 'opening anchor keeps search state' : 'manual pin closes even empty committed query and cancels debounce', () => {
    vi.useFakeTimers();
    try {
      let query = '', visible = true, cleanup: (() => void) | undefined;
      const rows = [{ id: 'pin', kind: 'text', userId: 'other' }];
      const displayItemsRef = ref([{ kind: 'message', message: rows[0] }]);
      const setRoomSearch = vi.fn((next: string) => {
        query = next;
        displayItemsRef.current = next ? [] : [{ kind: 'message', message: rows[0] }];
      });
      const hook = run(between(room, 'function useDebouncedSearchText', 'const RoomListSearch'), 'useDebouncedSearchText', {
        useState: (value: string) => [value, vi.fn()], useRef: ref, useCallback: (fn: unknown) => fn,
        useEffect: (fn: () => unknown) => { const result = fn(); if (typeof result === 'function') cleanup = result as () => void; },
      });
      hook('', setRoomSearch, 'r').change('not the pin');
      vi.advanceTimersByTime(150);
      const scroll = vi.fn(); const showRoomSearchRef = ref(true);
      const scope = {
        useCallback: (fn: unknown) => fn, me: 'me', messages: rows, roomSearch: query, unreadAnchor: null,
        openRoomTokenRef: ref(1), manualJumpRequestRef: ref(0), manualJumpTargetRef: ref(null), searchViewportRef: ref(null),
        chatDraggingRef: ref(false), screenFocusedRef: ref(true), AppState: { currentState: 'active' }, revealOpeningPosition: vi.fn(), cancelComposerFollow: vi.fn(),
        scrollToIndexRetryRef: ref(0), activeRoomRef: ref('r'), mediaBatchIdentity: () => null, setHighlightId: vi.fn(),
        jumpTimerRef: ref(null), highlightTimerRef: ref(null), requestAnimationFrame: (fn: () => void) => setTimeout(fn, 16),
        displayItemsRef, listRef: ref({ scrollToIndex: scroll }), showRoomSearchRef,
        setRoomSearch, setShowRoomSearch: (next: boolean) => { visible = next; showRoomSearchRef.current = next; if (!next) cleanup?.(); },
        setHeavyAnchorKey: vi.fn(), setHeavyDisplayLimit: vi.fn(), captureAccount: vi.fn(), isCapturedAccountCurrent: () => true,
        applyAroundMessages: vi.fn(), safeHistoryPage: vi.fn(), capturePinPage: vi.fn(), applyPinPage: vi.fn(),
      };
      const jump = run(between(room, '  const jumpToMessage =', '  jumpToMessageRef.current ='), 'jumpToMessage', scope);
      jump('pin', opening);
      vi.advanceTimersByTime(200);
      expect(visible).toBe(opening);
      expect(query).toBe(opening ? 'not the pin' : '');
      expect(scroll).toHaveBeenCalledTimes(opening ? 0 : 1);
      if (!opening) expect(scroll).toHaveBeenCalledWith({ index: 0, animated: true, viewPosition: 0.35 });
    } finally { vi.useRealTimers(); }
  });
});
describe('shared theme socket ordering', () => {
  it('older queued event does not rewind confirmed server wallpaper; equal and unversioned events remain accepted', () => {
    const ocean = { kind: 'preset', id: 'ocean', updatedAt: 3 };
    const roomsRef = ref([{ id: 'r', wallpaper: ocean }, { id: 'other', wallpaper: { ...ocean, id: 'other' } }]);
    const applyRooms = vi.fn((rooms: typeof roomsRef.current) => { roomsRef.current = rooms; });
    const handler = run('function handle(event){' + between(room, "      if (event.type === 'wallpaper')", "      if (event.type === 'room_icon')") + '}', 'handle',
      { roomsRef, applyRoomFieldToRooms, applyRooms });
    handler({ type: 'wallpaper', roomId: 'r', wallpaper: { kind: 'preset', id: 'rain', updatedAt: 2 } });
    expect(applyRooms).not.toHaveBeenCalled(); expect(roomsRef.current[0]?.wallpaper).toEqual(ocean);
    handler({ type: 'wallpaper', roomId: 'r', wallpaper: { ...ocean } });
    expect(applyRooms).toHaveBeenCalledTimes(1);
    handler({ type: 'wallpaper', roomId: 'r', wallpaper: { kind: 'preset', id: 'new', updatedAt: 4 } });
    expect(roomsRef.current[0]?.wallpaper.id).toBe('new');
    handler({ type: 'wallpaper', roomId: 'r', wallpaper: null });
    expect(roomsRef.current[0]?.wallpaper).toBeNull();
    expect(roomsRef.current[1]?.wallpaper.id).toBe('other');
  });
});
