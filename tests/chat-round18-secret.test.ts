import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  initialSecretRevealTapState,
  isSecretNotificationData,
  nextSecretRevealTap,
  notificationTapRoomId,
  notificationTapUrl,
  secretNotificationData,
  SECRET_REVEAL_GRACE_MS,
} from '../shared/secretChat';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const notifications = readFileSync('src/services/chatNotifications.ts', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
const push = readFileSync('server/calorie-api/push.mjs', 'utf8');

describe('round 18 secret unlock and grace', () => {
  it('three taps unlock, further taps keep showing, grace is ten minutes', () => {
    let state = initialSecretRevealTapState();
    state = nextSecretRevealTap(state, 1000);
    state = nextSecretRevealTap(state, 1200);
    expect(state.revealed).toBe(false);
    state = nextSecretRevealTap(state, 1400);
    expect(state.revealed).toBe(true);
    state = nextSecretRevealTap(state, 999999);
    expect(state.revealed).toBe(true);
    expect(SECRET_REVEAL_GRACE_MS).toBe(10 * 60 * 1000);
  });

  it('leaveChat does not kill the grace and secret list return cancels it', () => {
    const leaveChat = screen.slice(
      screen.indexOf('const leaveChat = useCallback'),
      screen.indexOf('secretHideCleanupRef.current ='),
    );
    expect(leaveChat).not.toContain('hideSecretReveal');
    expect(screen).toContain('if (secretActiveRoomRef.current) {');
    expect(screen).toContain("setRoomFilter('all');\n          setSecretRevealed(true);");
    expect(screen).toContain('setSecretRevealed(true);\n          clearSecretHideTimer();');
  });

  it('first leave starts grace and All or Unread never renew it', () => {
    const schedule = screen.slice(
      screen.indexOf('const scheduleSecretHide = useCallback'),
      screen.indexOf('const [expandedRoomActionsId'),
    );
    // A running timer is kept as is. Only the first leave arms it.
    expect(schedule).toContain('if (secretHideTimerRef.current) return;');
    expect(schedule).not.toContain('clearSecretHideTimer();\n    secretHideTimerRef.current = setTimeout');
    expect(screen).toContain('setSecretRevealed(false);\n                    scheduleSecretHide();\n                    setRoomFilter(tab.id);');
  });

  it('background hides and closes, inactive does not hide', () => {
    expect(screen).toContain("if (state === 'background' && !isSystemPickerActive()) hideSecretReveal();");
    expect(screen).not.toContain("if (state !== 'active') hideSecretReveal();");
    const hide = screen.slice(
      screen.indexOf('const hideSecretReveal = useCallback'),
      screen.indexOf('const scheduleSecretHide = useCallback'),
    );
    expect(hide).toContain('const closeSecretRoom = secretActiveRoomRef.current;');
    expect(hide).toContain('secretHideCleanupRef.current(closeSecretRoom);');
    expect(hide).toContain('secretTapRef.current = hiddenSecretRevealTapState();');
  });

  it('tab away schedules grace with an open secret chat and return cancels it', () => {
    expect(screen).toContain('cancelDeferredFocus(); if (isCapturedAccountCurrent(captured)) stopTypingRef.current(); flushRoomMessageCache(); scheduleSecretHide(); socket.close()');
    expect(screen).not.toContain('if (!activeRoomRef.current) scheduleSecretHide()');
    expect(screen).toContain('if (!showAiChatRef.current && (secretListShowingRef.current || secretActiveRoomRef.current)) clearSecretHideTimer();');
    // Expiry closes a secret room still open behind the tab and
    // lands on the normal list. Round 20: in a normal room or
    // Coach it resets only the secret tap state.
    const schedule = screen.slice(
      screen.indexOf('const scheduleSecretHide = useCallback'),
      screen.indexOf('const [expandedRoomActionsId'),
    );
    expect(schedule).toContain('expireSecretGrace();');
    expect(screen).toContain('setActiveRoomId(null);');
    expect(screen).toContain("setRoomFilter('all');");
  });

  it('full hide clears sheets, actions and search', () => {
    const cleanup = screen.slice(
      screen.indexOf('secretHideCleanupRef.current ='),
      screen.indexOf('useEffect(() => {\n    if (!activeRoomId && !showAiChat) return;'),
    );
    for (const clear of [
      "setSearch('');",
      "setRoomSearch('');",
      'setSearchResults(null);',
      'setShowRoomSearch(false);',
      'setExpandedRoomActionsId(null);',
      'setNotificationRoomId(null);',
      'setShowCreate(false);',
      'setShowJoin(false);',
      'setActionFor(null);',
      'setReactionFor(null);',
      'setShowMembers(false);',
      'discardWallpaperDraft();',
      'setPfpView(null);',
      'setFullImage(null);',
      'setFullVideo(null);',
      'setAlbumDraft(null);',
    ]) {
      expect(cleanup).toContain(clear);
    }
  });

  it('Groups further taps keep the secret search', () => {
    expect(screen).toContain("if (!secretRevealed) setSearch('');");
    expect(screen).not.toContain("setRoomFilter('all');\n                      setSearch('');");
  });
});

describe('round 18 secret push', () => {
  it('accepts the string true flag and taps Home with no room', () => {
    for (const data of [
      { secret: true, url: '/chat', roomId: 'room-1' },
      { secret: 'true', url: '/chat', roomId: 'room-1', messageId: 'message-1' },
      { type: 'secret_steps', url: '/chat', roomId: 'room-1' },
    ]) {
      expect(isSecretNotificationData(data)).toBe(true);
      expect(notificationTapUrl(data)).toBe('/');
      expect(notificationTapRoomId(data)).toBeUndefined();
    }
    expect(isSecretNotificationData({ secret: 'false', url: '/chat' })).toBe(false);
    expect(notificationTapUrl({ secret: 'false', url: '/chat', roomId: 'room-1' })).toBe('/chat');
  });

  it('visible secret data carries no room, message or music ids', () => {
    expect(secretNotificationData()).toEqual({ url: '/', type: 'secret_steps', secret: true });
    expect(notifications).toContain('? secretNotificationData()');
    expect(notifications).not.toContain('roomId: message.roomId, messageId: message.id, secret: true');
    expect(notifications).not.toContain('roomId, musicInviteId: invite.id, secret: true');
    expect(notifications).toContain('setPendingChatRoom(null);');
    expect(notifications).toContain("onTap(notificationTapUrl(data) ?? '/');");
  });

  it('server secret data drops ids and ack rides outside the data', () => {
    expect(server.match(/\{ url: '\/', type: 'secret_steps', secret: true \}/g)).toHaveLength(3);
    expect(server).not.toContain('secretPushData({ roomId: room.id');
    expect(server).toContain('ackRoomId: room.id, ackMessageId: message.id');
    expect(server).toContain('ackRoomId: room.id, ackMessageId: messageId');
  });

  it('push routes strip secret ids and use a generic thread id', () => {
    expect(push).toContain("if (isSecretPush(message)) return { url: '/', type: SECRET_PUSH_TYPE, secret: true };");
    expect(push).toContain("'thread-id': isSecretPush(message) ? 'oakawol-health'");
    expect(push).toContain('...stringData(visiblePushData(message))');
    expect(push).toContain('data: visiblePushData(message)');
    expect(push).toContain('ackRoomId, ackMessageId, ackCreatedAt, ackSeq, aps: _aps');
    expect(push).not.toContain("'thread-id': message.data?.roomId || 'oakawol-chat',\n    },\n    ...stringData(message.data)");
  });
});

describe('round 18 secret unread badge disguise', () => {
  it('counts secret unread exactly and adds it once for display', async () => {
    const { displayedSocialUnreadTotal, secretUnreadCount, socialUnreadTotal } = await import('../shared/secretChat');
    const rooms = [
      { secret: true, unread: 3 },
      { secret: true, unread: 2, muted: true },
      { secret: false, unread: 4 },
      { secret: false, unread: 9, mentionUnread: 1, muted: true, mentionNotifications: true },
    ];
    expect(secretUnreadCount(rooms)).toBe(5);
    // Normal total never includes secret, so display adds it once.
    expect(socialUnreadTotal(rooms)).toBe(5);
    expect(displayedSocialUnreadTotal(rooms)).toBe(10);
    // Reading the secret rooms clears their share only.
    const read = rooms.map(room => room.secret ? { ...room, unread: 0 } : room);
    expect(secretUnreadCount(read)).toBe(0);
    expect(displayedSocialUnreadTotal(read)).toBe(5);
    expect(secretUnreadCount([{ secret: true, unread: -4 }])).toBe(0);
    expect(secretUnreadCount([])).toBe(0);
  });

  it('store adds normal plus secret once and mirrors secret for AI Coach', async () => {
    const store = await import('../shared/socialUnread');
    store.resetSocialUnread();
    const coachSeen: number[] = [];
    const displayedSeen: number[] = [];
    const offCoach = store.subscribeSecretUnreadCount(value => coachSeen.push(value));
    const offDisplayed = store.subscribeSocialUnread(value => displayedSeen.push(value));
    store.setSocialUnread(2, undefined, 3);
    expect(store.getNormalSocialUnread()).toBe(2);
    expect(store.getSecretUnreadCount()).toBe(3);
    expect(store.getSocialUnread()).toBe(5);
    // Same displayed total with swapped parts still updates Coach.
    store.setSocialUnread(3, undefined, 2);
    expect(store.getSocialUnread()).toBe(5);
    expect(store.getSecretUnreadCount()).toBe(2);
    // Older server poll with no secret count keeps the current one
    // and never folds it into the normal total.
    store.setSocialUnread(4);
    expect(store.getSocialUnread()).toBe(6);
    expect(store.getSecretUnreadCount()).toBe(2);
    // Reading the secret room clears Coach and drops the tab total
    // by the secret share only.
    store.setSocialUnread(4, undefined, 0);
    expect(store.getSocialUnread()).toBe(4);
    expect(store.getSecretUnreadCount()).toBe(0);
    // Internal count stays exact past the 99+ display cap.
    store.setSocialUnread(2, undefined, 150);
    expect(store.getSocialUnread()).toBe(152);
    expect(store.getSecretUnreadCount()).toBe(150);
    // Negative input clamps to zero, never below.
    store.setSocialUnread(-3, undefined, -1);
    expect(store.getSocialUnread()).toBe(0);
    expect(coachSeen).toContain(3);
    expect(displayedSeen).toContain(5);
    offCoach();
    offDisplayed();
  });

  it('stale poll and stale bridge lookup cannot revive a cleared count', async () => {
    const store = await import('../shared/socialUnread');
    store.resetSocialUnread();
    store.setSocialUnread(1, undefined, 3);
    const revisionAtPollStart = store.getSocialUnreadRevision();
    // Local read clear lands while the poll is in flight.
    store.setSocialUnread(1, undefined, 0);
    expect(store.setSocialUnread(1, revisionAtPollStart, 3)).toBe(false);
    expect(store.getSecretUnreadCount()).toBe(0);
    expect(store.getSocialUnread()).toBe(1);
    // Bridge lookup uses the same revision guard.
    const revisionAtLookupStart = store.getSocialUnreadRevision();
    store.setSocialUnread(2, undefined, 0);
    expect(store.setSecretUnreadCount(3, revisionAtLookupStart)).toBe(false);
    expect(store.getSecretUnreadCount()).toBe(0);
    // A fresh bridge lookup applies and moves the displayed total.
    expect(store.setSecretUnreadCount(3, store.getSocialUnreadRevision())).toBe(true);
    expect(store.getSocialUnread()).toBe(5);
    store.setSocialUnread(0, undefined, 0);
  });

  it('account switch and sign out clear both counts', async () => {
    const store = await import('../shared/socialUnread');
    store.setSocialUnread(0, undefined, 4);
    expect(store.getSocialUnread()).toBe(4);
    store.resetSocialUnread();
    expect(store.getSocialUnread()).toBe(0);
    expect(store.getSecretUnreadCount()).toBe(0);
    expect(store.isSocialUnreadHydrated()).toBe(false);
    store.setSocialUnread(3, undefined, 2);
    // Sign out write, as the tab layout does with no user.
    store.setSocialUnread(0, undefined, 0);
    expect(store.getSocialUnread()).toBe(0);
    expect(store.getSecretUnreadCount()).toBe(0);
  });

  it('shows the number beside AI Coach and no lock in normal mode', () => {
    const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
    const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
    // No lock reveal on the Social tab or Groups pill.
    expect(layout).not.toContain('Secret unread');
    expect(layout).not.toContain('secretUnread');
    expect(layout).not.toContain("from 'lucide-react-native/icons/lock'");
    expect(screen).not.toContain("'Groups, secret unread'");
    expect(screen).not.toContain('accessibilityLabel="Secret unread"');
    // Social tab badge is the displayed total with the usual cap.
    expect(layout).toContain("socialUnread > 99 ? '99+' : socialUnread");
    expect(layout).toContain('setSocialUnread(summary.total, revision, summary.secretCount)');
    expect(layout).toContain('setSocialUnread(0, undefined, 0)');
    // AI Coach badge mirrors the secret count with the room badge
    // style and cap, labelled as plain unread only.
    expect(screen).toContain('subscribeSecretUnreadCount(setCoachUnreadCount)');
    expect(screen).toContain('coachUnreadCount > 0');
    expect(screen).toContain("coachUnreadCount > 99 ? '99+' : coachUnreadCount");
    expect(screen).toContain('styles.unreadBadge, { backgroundColor: UNREAD_ACCENT }');
    expect(screen).toContain('`Open AI Coach, ${coachUnreadCount} unread`');
    expect(screen).toContain('setSocialUnread(socialUnreadTotal(merged), undefined, secretUnreadCount(merged));');
    // Revealed secret list and inside chat labels stay.
    expect(screen).toContain('accessibilityLabel="Secret chat"');
    expect(screen).toContain('!!activeRoom.secret && <Lock accessibilityLabel="Secret chat on" size={12}');
    // Bridge lookup is revision guarded.
    expect(bridge).toContain('const revision = getSocialUnreadRevision();');
    expect(bridge).toContain('setSocialUnread(socialUnreadTotal(result.rooms), revision, secretUnreadCount(result.rooms));');
    expect(bridge.indexOf('const revision = getSocialUnreadRevision();'))
      .toBeLessThan(bridge.indexOf('const result = await listRooms();'));
    // Client summary keeps normal and secret apart.
    expect(roomChat).toContain('secretCount: typeof body.secretCount');
    expect(roomChat).toContain('return { total: socialUnreadTotal(rooms), secretCount: secretUnreadCount(rooms) };');
    // Server sends the exact count only, no room detail, and the
    // push badge includes secret once like the tab.
    expect(server).toContain('secretCount, secretUnread: secretCount > 0');
    const unreadTotalBlock = server.slice(
      server.indexOf("url.pathname === '/rooms/unread-total'"),
      server.indexOf("url.pathname === '/rooms'", server.indexOf("url.pathname === '/rooms/unread-total'")),
    );
    expect(unreadTotalBlock).not.toContain('room.id');
    expect(unreadTotalBlock).not.toContain('rooms.name');
    expect(server).toContain("COALESCE(rooms.secret, 0) = 1 OR room_members.muted = 0");
  });
});
