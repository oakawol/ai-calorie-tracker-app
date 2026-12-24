import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCoalescedLookup, createCoalescedSync } from '../shared/badgeSync';
import {
  createPendingChatRoomStore,
  pendingChatRoomForAccount,
  PENDING_CHAT_ROOM_TTL_MS,
} from '../shared/pendingChatRoom';
import { createPendingReadBatch } from '../shared/pendingRead';
import { socialRowPropsEqual } from '../shared/socialRowMemo';

const motion = readFileSync('client/Motion.tsx', 'utf8');
const swipe = readFileSync('client/MessageSwipe.tsx', 'utf8');
const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
const notifications = readFileSync('src/services/chatNotifications.ts', 'utf8');

describe('round 19 finding 1 android wobble', () => {
  it('feedback false renders a plain Pressable with no animation', () => {
    const plain = motion.slice(
      motion.indexOf('function PlainFeedbackPressable'),
      motion.indexOf('function AnimatedFeedbackPressable'),
    );
    expect(plain).toContain('<Pressable');
    expect(plain).not.toContain('Animated');
    expect(plain).not.toContain('animate(');
    expect(plain).not.toContain('onPressOut');
    // Ripple, accessibility, hit slop and style pass through.
    expect(plain).toContain('android_ripple={props.android_ripple ?? null}');
    expect(plain).toContain("accessibilityRole={props.accessibilityRole ?? 'button'}");
    expect(plain).toContain('hitSlop={props.hitSlop ?? 6}');
    expect(plain).toContain("style={style as PressableProps['style']}");
    expect(motion).toContain('props.feedback === false');
    // The animated path keeps its press feedback for other buttons.
    expect(motion).toContain('animate(0.97, 0.88, 70)');
    expect(motion).toContain('animate(1, 1, 110)');
  });

  it('MessageSwipe keeps one outer tree and guards disabled inside', () => {
    expect(swipe).not.toContain('if (disabled) return');
    expect(swipe).toContain('if (isDisabled() || touchGuardRef.current.cancelled()) return false;');
    expect(swipe).toContain('touchGuardRef.current.setDisabled(disabled);');
    expect(swipe).toContain('if (!isDisabled() && !touchGuardRef.current.cancelled()');
    // Finger right is Reply, finger left is Reactions, 18px trigger.
    expect(swipe).toContain('export const MESSAGE_SWIPE_TRIGGER = 18;');
    expect(swipe).toContain('if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();');
    expect(swipe).toContain('else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();');
    // Axis lock, scroll lock and long press guard stay.
    expect(swipe).toContain('messageSwipeAxis(gesture.dx, gesture.dy, axis.current)');
    expect(swipe).toContain('onPanResponderTerminationRequest: () => false');
    expect(swipe).toContain('MESSAGE_LONG_PRESS_DELAY');
    expect(swipe).toContain('callbacks.current.onLockChange?.(true)');
  });

  it('SlideInMessage always renders the same wrapper', () => {
    const slide = screen.slice(
      screen.indexOf('function SlideInMessage'),
      screen.indexOf('type RoomComposerHandle'),
    );
    expect(slide).not.toContain('if (!fresh) return <>{children}</>;');
    expect(slide).toContain('return <Animated.View style={style}>{children}</Animated.View>;');
    expect(slide).toContain('progress.setValue(1);');
  });

  it('chat FlatList stage one settings stay', () => {
    expect(screen).toContain("initialNumToRender={Platform.OS === 'android' ? 10 : 12}");
    expect(screen).toContain("maxToRenderPerBatch={Platform.OS === 'android' ? 8 : 8}");
    expect(screen).toContain("windowSize={Platform.OS === 'android' ? 5 : 7}");
    expect(screen).toContain('removeClippedSubviews={false}');
    expect(screen).toContain('maintainVisibleContentPosition={Platform.OS === \'android\' && androidComposerFollowRoom === activeRoomId');
    expect(screen).toContain('? undefined : { minIndexForVisible: 0 }}');
  });
});

describe('round 19 finding 2 badge live outside Social', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('twenty event burst is two badge sync calls, first immediate', async () => {
    let calls = 0;
    const sync = createCoalescedSync(async () => { calls += 1; });
    for (let index = 0; index < 20; index += 1) sync.request();
    // First sync started at once, the other nineteen folded in.
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(450);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toBe(2);
    sync.dispose();
  });

  it('spaced burst inside the cooldown still folds to one trailing', async () => {
    let calls = 0;
    const sync = createCoalescedSync(async () => { calls += 1; });
    sync.request();
    await vi.advanceTimersByTimeAsync(0);
    for (let index = 0; index < 19; index += 1) {
      sync.request();
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(450);
    expect(calls).toBe(2);
    sync.dispose();
  });

  it('trailing only sync waits for the burst to end', async () => {
    let calls = 0;
    const sync = createCoalescedSync(async () => { calls += 1; });
    for (let index = 0; index < 20; index += 1) {
      sync.requestTrailing();
      await vi.advanceTimersByTimeAsync(50);
    }
    expect(calls).toBe(0);
    await vi.advanceTimersByTimeAsync(450);
    expect(calls).toBe(1);
    sync.dispose();
  });

  it('twenty banner lookups share one full room list', async () => {
    let calls = 0;
    const lookup = createCoalescedLookup(async () => {
      calls += 1;
      return { rooms: ['room'], me: 'me' };
    });
    const results = await Promise.all(
      Array.from({ length: 20 }, () => lookup.lookup()),
    );
    expect(calls).toBe(1);
    expect(results.every(result => result.me === 'me')).toBe(true);
    // Reuse window, then a fresh list after it.
    await lookup.lookup();
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(600);
    await lookup.lookup();
    expect(calls).toBe(2);
    // Invalidate forces a fresh list for the next banner.
    lookup.invalidate();
    await lookup.lookup();
    expect(calls).toBe(3);
  });

  it('bridge writes normal and secret once with revision guard', () => {
    expect(bridge).toContain(
      'setSocialUnread(socialUnreadTotal(result.rooms), revision, secretUnreadCount(result.rooms));',
    );
    expect(bridge).not.toContain('setSecretUnreadCount');
    expect(bridge).toContain('const summary = await getUnreadSummary();');
    expect(bridge).toContain('setSocialUnread(summary.total, revision, summary.secretCount);');
    expect(bridge).toContain("if (pathnameRef.current === '/chat') return;");
  });

  it('bridge syncs read, secret, update, hidden and incoming', () => {
    expect(bridge).toContain("if (event.type === 'read')");
    expect(bridge).toContain('if (event.userId === capturedOwner) scheduleBadgeSync();');
    expect(bridge).toContain("if (event.type === 'room_secret')");
    expect(bridge).toContain('roomLookup.invalidate();');
    expect(bridge).toContain("event.type === 'message_update' || event.type === 'message_hidden'");
    expect(bridge).toContain('badgeSync.requestTrailing();');
    expect(bridge).toContain('void roomLookup.lookup()');
    expect(bridge).not.toContain('void lookupRooms()');
    // Silent messages count unread and sync with no banner.
    expect(bridge).toContain('suppressNotification');
    // Dispose on cleanup so no sync outlives the account.
    expect(bridge).toContain('badgeSync.dispose();');
  });
});

describe('round 19 finding 3 read receipts batch', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('twenty arrivals are one read request with the newest mark', async () => {
    const sent: { roomId: string; at: number; seq?: number }[] = [];
    const batch = createPendingReadBatch({
      send: async mark => { sent.push(mark); },
      onRollback: () => undefined,
    });
    for (let index = 1; index <= 20; index += 1) {
      batch.queue({
        roomId: 'room', at: index * 1000, seq: index,
        prevReadAt: 0, prevReadSeq: undefined,
      });
      await vi.advanceTimersByTimeAsync(50);
    }
    expect(sent).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(450);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ roomId: 'room', at: 20000, seq: 20, prevReadAt: 0 });
  });

  it('flush sends at once and a failure rolls back', async () => {
    const rolledBack: number[] = [];
    const batch = createPendingReadBatch({
      send: async () => { throw new Error('offline'); },
      onRollback: mark => { rolledBack.push(mark.prevReadAt); },
    });
    batch.queue({ roomId: 'room', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
    batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 5000, prevReadSeq: 5 });
    batch.flush();
    await vi.advanceTimersByTimeAsync(0);
    // Rollback point stays at the first mark in the batch.
    expect(rolledBack).toEqual([1000]);
    expect(batch.peek()).toBeNull();
  });

  it('socket at bottom queues through the batch and skips own and deleted', () => {
    expect(screen).toContain('applyViewedChangeRef.current(event.roomId, mergedMessages);');
    expect(screen).not.toContain('void markRoomRead(event.roomId');
    expect(screen).toContain("event.message.userId !== meRef.current");
    expect(screen).toContain("const joinsSystemStack =");
    expect(screen).toContain('!event.message.deleted');
    // Hole guard unchanged.
    expect(screen).toContain('countNotViewed(anchorIds, viewedIdsRef.current)');
    expect(screen).toContain('seenAtBottom && !hasUnviewedHole');
    expect(screen).toContain('pendingReadBatchRef.current.clearIfRoom(roomId);');
    // Viewed marks share the same batch.
    expect(screen).toContain('queuePendingRead(roomId, mark.at, mark.seq);');
  });
});

describe('round 19 finding 4 pending room listener', () => {
  it('setting pending notifies at once with timestamp and account', () => {
    const store = createPendingChatRoomStore();
    const seen: (string | null)[] = [];
    const unsubscribe = store.subscribe(pending => seen.push(pending?.roomId ?? null));
    store.set('room1', 'account1', 1000);
    expect(seen).toEqual(['room1']);
    expect(store.peek(1000)).toEqual({ roomId: 'room1', setAt: 1000, accountId: 'account1' });
    // A repeat tap for the same room refreshes expiry and
    // notifies again so Social retries at once.
    store.set('room1', 'account1', 2000);
    expect(seen).toEqual(['room1', 'room1']);
    expect(store.peek(2000)?.setAt).toBe(2000);
    store.set(null);
    expect(seen).toEqual(['room1', 'room1', null]);
    expect(store.peek()).toBeNull();
    unsubscribe();
  });

  it('pending expires and another account never opens', () => {
    const store = createPendingChatRoomStore();
    store.set('room1', 'account1', 1000);
    expect(store.peek(1000 + PENDING_CHAT_ROOM_TTL_MS)).not.toBeNull();
    expect(store.peek(1000 + PENDING_CHAT_ROOM_TTL_MS + 1)).toBeNull();
    const entry = { roomId: 'room1', setAt: 1000, accountId: 'account1' };
    expect(pendingChatRoomForAccount(entry, 'account1')).toBe(true);
    expect(pendingChatRoomForAccount(entry, 'account2')).toBe(false);
    expect(pendingChatRoomForAccount(entry, '')).toBe(false);
    // Round 20: an unstamped hold never opens for any account.
    expect(pendingChatRoomForAccount({ roomId: 'room1', setAt: 1000 }, 'account2')).toBe(false);
    expect(pendingChatRoomForAccount(null, 'account1')).toBe(false);
  });

  it('screen listens immediately and drops a deleted room after refresh', () => {
    expect(screen).toContain('subscribePendingChatRoom(() => {');
    expect(screen).toContain('tryOpenPendingRoomRef.current();');
    expect(screen).toContain('peekPendingChatRoomEntry()');
    expect(screen).toContain('pendingChatRoomForAccount(entry, accountId)');
    expect(screen).toContain('const freshRoom = freshRooms.find(item => item.id === pending);');
    expect(screen).toContain('if (freshRoom && !freshRoom.secret && !localRoom?.secret) void openRoom(freshRoom);');
    // Secret room pending still drops, secret tap still clears.
    expect(screen).toContain('if (room?.secret) {');
    expect(notifications).toContain('setPendingChatRoom(null);');
    expect(bridge).toContain('if (roomId) stampPendingRoom(roomId);');
    expect(bridge).toContain('if (parsed.roomId) stampPendingRoom(parsed.roomId);');
    expect(bridge).toContain('setPendingChatRoom(roomId, ownerRef.current);');
  });
});

describe('round 19 finding 5 secret grace', () => {
  it('grace starts leaving secret list into normal room or Coach', () => {
    const openRoom = screen.slice(
      screen.indexOf('const openRoom = useCallback'),
      screen.indexOf('const pendingRefreshKeyRef'),
    );
    expect(openRoom).toContain('} else if (secretRevealedRef.current) {');
    expect(openRoom).toContain('setSecretRevealed(false);\n      scheduleSecretHide();');
    const coach = screen.slice(
      screen.indexOf('const openAiCoach = useCallback'),
      screen.indexOf('const routeParams'),
    );
    expect(coach).toContain('scheduleSecretHide();');
  });

  it('secret room and secret list return cancel, no renew later', () => {
    expect(screen).toContain('if (room.secret) {\n      // Secret room return cancels the grace.\n      clearSecretHideTimer();');
    expect(screen).toContain('setSecretRevealed(true);\n          clearSecretHideTimer();');
    expect(screen).toContain('if (secretRevealedRef.current) clearSecretHideTimer();');
    const schedule = screen.slice(
      screen.indexOf('const scheduleSecretHide = useCallback'),
      screen.indexOf('const openAiCoach'),
    );
    expect(schedule).toContain('if (secretHideTimerRef.current) return;');
    // Groups unlock still cancels and further taps keep showing.
    expect(screen).toContain('clearSecretHideTimer();\n                      setRoomFilter');
  });

  it('background hides and inactive does not', () => {
    expect(screen).toContain("if (state === 'background' && !isSystemPickerActive()) hideSecretReveal();");
    expect(screen).not.toContain("if (state !== 'active') hideSecretReveal();");
  });
});

describe('round 19 finding 7 coach bot and social rows', () => {
  it('hidden Coach bot loop is focus gated in Social', () => {
    expect(screen).toContain('function FocusGatedCoachBot');
    expect(screen).toContain('const active = useSocialAnimationActive();');
    expect(screen).toContain('active={active}');
    expect(screen).toContain('<FocusGatedCoachBot volume={coachVolume} reducedMotion={reducedMotion} size={50} />');
    expect(screen).toContain('<FocusGatedCoachBot volume={coachVolume} reducedMotion={reducedMotion} size={56} />');
    expect(screen).not.toContain('<OrbitCoachBot state="listening" volume={coachVolume}');
  });

  it('MemoSocialRow compare ignores index and keeps other fields', () => {
    const colors = {};
    const dm = {};
    const room = { id: 'room' };
    const renderRowRef = { current: () => null };
    const base = {
      room, index: 0, actionsOpen: false, typers: undefined, recorders: undefined,
      me: 'me', colors, dm, busy: false, notificationBusy: false, renderRowRef,
    };
    expect(socialRowPropsEqual(base, { ...base, index: 5 })).toBe(true);
    expect(socialRowPropsEqual(base, { ...base, room: { id: 'room' } })).toBe(false);
    expect(socialRowPropsEqual(base, { ...base, actionsOpen: true })).toBe(false);
    expect(socialRowPropsEqual(base, { ...base, typers: {} })).toBe(false);
    expect(socialRowPropsEqual(base, { ...base, recorders: {} })).toBe(false);
    expect(socialRowPropsEqual(base, { ...base, me: 'other' })).toBe(false);
    expect(socialRowPropsEqual(base, { ...base, colors: {} })).toBe(false);
    expect(socialRowPropsEqual(base, { ...base, dm: {} })).toBe(false);
    expect(socialRowPropsEqual(base, { ...base, busy: true })).toBe(false);
    expect(socialRowPropsEqual(base, { ...base, notificationBusy: true })).toBe(false);
    // First index captured for the stagger.
    expect(screen).toContain('const firstIndexRef = useRef(index);');
    expect(screen).toContain('renderRowRef.current(room, firstIndexRef.current)');
    expect(screen).toContain('}, socialRowPropsEqual);');
  });
});
