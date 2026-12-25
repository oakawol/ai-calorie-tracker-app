import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  hiddenSecretRevealTapState,
  initialSecretRevealTapState,
  nextSecretRevealTap,
  notificationTapRoomId,
  notificationTapUrl,
  roomVisibleInSocial,
  secretChatCommand,
  socialUnreadRoomCount,
  socialUnreadTotal,
  visibleSocialRooms,
  SECRET_NOTIFICATION_TEXT,
} from '../shared/secretChat';
import { applyRoomFieldToRooms, type CacheRoomLike } from '../shared/roomCacheLogic';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
const notifications = readFileSync('src/services/chatNotifications.ts', 'utf8');

describe('secret chat command', () => {
  it('recognises only the exact commands as the full message', () => {
    expect(secretChatCommand('/secret')).toBe(true);
    expect(secretChatCommand('  /SECRET  ')).toBe(true);
    expect(secretChatCommand('/unsecret')).toBe(false);
    expect(secretChatCommand('  /UnSecret ')).toBe(false);
    expect(secretChatCommand('/secret please')).toBeNull();
    expect(secretChatCommand('hello /secret')).toBeNull();
    expect(secretChatCommand('/secret on')).toBeNull();
  });

  it('intercepts before sending, clears a reply, and never intercepts an edit', () => {
    expect(screen).toContain('const secretCommand = editing ? null : secretChatCommand(draftRef.current);');
    const intercept = screen.slice(screen.indexOf('const secretCommand'), screen.indexOf('if (sentEditingId)'));
    const runner = screen.slice(screen.indexOf('const runChatToggleCommand'), screen.indexOf('const sendText'));
    expect(intercept.indexOf('setReplyTo(current')).toBeLessThan(intercept.indexOf('await runChatToggleCommand'));
    expect(runner).toContain("fieldRevision: 'pending'");
    expect(runner).toContain('fields: [field]');
    expect(runner).toContain('await setChatSecret(roomId, command.value)');
    expect(intercept).not.toContain('enqueueMessage');
  });
});

describe('secret reveal triple tap', () => {
  it('reveals on the third quick tap and further taps keep showing', () => {
    let state = initialSecretRevealTapState();
    state = nextSecretRevealTap(state, 1000);
    expect(state.revealed).toBe(false);
    state = nextSecretRevealTap(state, 1300);
    expect(state.revealed).toBe(false);
    state = nextSecretRevealTap(state, 1600);
    expect(state).toEqual({ count: 0, lastTapAt: 0, revealed: true });
    state = nextSecretRevealTap(state, 2000);
    state = nextSecretRevealTap(state, 2300);
    state = nextSecretRevealTap(state, 2600);
    state = nextSecretRevealTap(state, 60000);
    expect(state).toEqual({ count: 0, lastTapAt: 0, revealed: true });
  });

  it('restarts the count after a slow tap and hides on reset', () => {
    let state = initialSecretRevealTapState();
    state = nextSecretRevealTap(state, 1000);
    state = nextSecretRevealTap(state, 5000);
    expect(state.count).toBe(1);
    state = nextSecretRevealTap(state, 5300);
    expect(state.revealed).toBe(false);
    expect(hiddenSecretRevealTapState()).toEqual({ count: 0, lastTapAt: 0, revealed: false });
  });
});

describe('secret visibility and badges', () => {
  const rooms = [
    { id: 'normal', secret: false, unread: 2 },
    { id: 'hidden', secret: true, unread: 5 },
    { id: 'old-cache', unread: 1 },
    { id: 'hidden-read', secret: true, unread: 0 },
  ];

  it('hides secret rooms normally and shows secret rooms only when revealed', () => {
    expect(visibleSocialRooms(rooms, false).map(room => room.id)).toEqual(['normal', 'old-cache']);
    expect(visibleSocialRooms(rooms, true).map(room => room.id)).toEqual(['hidden', 'hidden-read']);
    expect(roomVisibleInSocial({ secret: true }, false)).toBe(false);
    expect(roomVisibleInSocial({ secret: false }, true)).toBe(false);
  });

  it('keeps secret out of the normal total and adds it once for display', async () => {
    const { displayedSocialUnreadTotal, secretUnreadCount } = await import('../shared/secretChat');
    expect(socialUnreadTotal(rooms)).toBe(3);
    expect(secretUnreadCount(rooms)).toBe(5);
    expect(displayedSocialUnreadTotal(rooms)).toBe(8);
    expect(socialUnreadRoomCount(rooms)).toBe(2);
  });

  it('applies the secret field through the room cache logic', () => {
    const cached: CacheRoomLike[] = [{
      id: 'room-1', unread: 0, lastMessage: null, wallpaper: null, icon: null, secret: false,
    }];
    const next = applyRoomFieldToRooms(cached, 'room-1', 'secret', true);
    expect(next[0]?.secret).toBe(true);
    expect(applyRoomFieldToRooms(next, 'room-1', 'secret', true)).toBe(next);
  });
});

describe('secret notifications', () => {
  it('says only Check your steps and taps Home only', () => {
    expect(SECRET_NOTIFICATION_TEXT).toBe('Check your steps.');
    const data = { url: '/chat', roomId: 'room-1', messageId: 'message-1', secret: true };
    expect(notificationTapUrl(data)).toBe('/');
    expect(notificationTapRoomId(data)).toBeUndefined();
    expect(notificationTapUrl({ url: '/chat', roomId: 'room-1' })).toBe('/chat');
    expect(notificationTapRoomId({ url: '/chat', roomId: 'room-1' })).toBe('room-1');
  });

  it('uses the exact copy locally with no sender room or song preview', () => {
    expect(notifications).toContain('title: secret ? SECRET_NOTIFICATION_TEXT');
    expect(notifications).toContain('body: secret ? SECRET_NOTIFICATION_TEXT');
    expect(notifications).toContain('? secretNotificationData()');
    expect(notifications).not.toContain('roomId: message.roomId, messageId: message.id, secret: true');
    expect(notifications).not.toContain('roomId, musicInviteId: invite.id, secret: true');
    expect(notifications).toContain("categoryIdentifier: secret ? 'oakawol-health' : 'oakawol-chat'");
    expect(notifications).toContain("channelId: secret ? 'oakawol-steps' : 'oakawol-chat'");
    expect(notifications).toContain('if (isSecretNotificationData(data)) {');
    expect(notifications).toContain('setPendingChatRoom(null);');
    expect(notifications).toContain("onTap(notificationTapUrl(data) ?? '/');");
  });

  it('passes secret from the bridge and routes the root link Home', () => {
    expect(bridge).toContain('secret: room.secret');
    expect(bridge).toContain("router.navigate('/' as never);");
    expect(bridge).toContain('setPendingChatRoom(null);');
  });
});

describe('secret chat wiring', () => {
  it('adds the room type, socket event, setter and badge fallback', () => {
    expect(roomChat).toContain('secret?: boolean;');
    expect(roomChat).toContain("| { type: 'room_secret'; roomId: string; secret: boolean }");
    expect(roomChat).toContain('export async function setChatSecret');
    expect(roomChat).toContain('post(`/rooms/${roomId}/secret-room`, { secret })');
    expect(roomChat).toContain('return { total: socialUnreadTotal(rooms), secretCount: secretUnreadCount(rooms) };');
  });

  it('tracks secret, filters the list and search, and guards pending rooms', () => {
    expect(screen).toContain("'silentSend' | 'secret' | 'members'");
    expect(screen).toContain('if (!roomVisibleInSocial(room, secretRevealed)) return false;');
    expect(screen).toContain('setSocialUnread(socialUnreadTotal(merged), undefined, secretUnreadCount(merged));');
    expect(screen).toContain('socialUnreadRoomCount(rooms)');
    expect(screen).toContain('if (room?.secret) {');
    expect(screen).toContain('consumePendingChatRoom();');
    expect(screen).toContain("event.type === 'room_secret'");
    expect(screen).toContain("applyRoomFieldToRooms(roomsRef.current, event.roomId, 'secret', event.secret)");
  });

  it('reveals from Groups, keeps showing on further taps, and hides after grace or app close', () => {
    expect(screen).toContain('nextSecretRevealTap(secretTapRef.current, Date.now())');
    expect(screen).toContain('scheduleSecretHide();\n                    setRoomFilter(tab.id);');
    expect(screen).toContain('SECRET_REVEAL_GRACE_MS');
    expect(screen).toContain("if (state === 'background' && !isSystemPickerActive()) hideSecretReveal();");
    expect(screen).not.toContain("if (state !== 'active') hideSecretReveal();");
    expect(screen).toContain('cancelDeferredFocus(); if (isCapturedAccountCurrent(captured)) stopTypingRef.current(); flushRoomMessageCache(); scheduleSecretHide(); socket.close()');
    expect(screen).toContain('scheduleSecretHide();');
    expect(screen).not.toContain('AsyncStorage.setItem(\'oakawol.secret');
  });

  it('shows a Secret chip on revealed rows and an accessible lock in the header', () => {
    expect(screen).toContain('accessibilityLabel="Secret chat"');
    expect(screen).toContain('>Secret</Text>');
    expect(screen).toContain('accessibilityLabel="Secret chat on"');
    expect(screen).toContain('!!activeRoom.secret && <Lock accessibilityLabel="Secret chat on" size={12}');
    expect(screen).not.toContain('>Secret chat</Text>');
  });
});
