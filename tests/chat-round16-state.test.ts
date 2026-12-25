import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { badgeUnreadForRoom, socialUnreadRoomCount, socialUnreadTotal } from '../shared/secretChat';
import {
  getSocialUnread, isSocialUnreadHydrated, resetSocialUnread, setSocialUnread, subscribeSocialUnread,
} from '../shared/socialUnread';

const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const notifications = readFileSync('src/services/chatNotifications.ts', 'utf8');
const oracleAuth = readFileSync('src/lib/oracleAuth.ts', 'utf8');
const store = readFileSync('src/store.tsx', 'utf8');

describe('round16 muted badge rule', () => {
  const rooms = [
    { secret: false, unread: 4, mentionUnread: 1, muted: false },
    { secret: false, unread: 9, mentionUnread: 2, muted: true, mentionNotifications: true },
    { secret: false, unread: 7, mentionUnread: 3, muted: true, mentionNotifications: false },
    { secret: true, unread: 5, mentionUnread: 5, muted: false },
    { secret: false, unread: 0, mentionUnread: 0, muted: true },
  ];

  it('counts muted rooms by mentions only, secret not in the normal total', () => {
    expect(badgeUnreadForRoom(rooms[0]!)).toBe(4);
    expect(badgeUnreadForRoom(rooms[1]!)).toBe(2);
    expect(badgeUnreadForRoom(rooms[2]!)).toBe(0);
    expect(badgeUnreadForRoom(rooms[3]!)).toBe(0);
    expect(socialUnreadTotal(rooms)).toBe(6);
    expect(socialUnreadRoomCount(rooms)).toBe(2);
  });

  it('never counts more mentions than unread', () => {
    expect(badgeUnreadForRoom({ unread: 1, mentionUnread: 9, muted: true })).toBe(1);
    expect(badgeUnreadForRoom({ unread: 3, muted: true })).toBe(0);
  });
});

describe('round16 OS badge hydration', () => {
  it('stays unhydrated until the first real total, then notifies', () => {
    resetSocialUnread();
    expect(isSocialUnreadHydrated()).toBe(false);
    expect(getSocialUnread()).toBe(0);
    const seen: number[] = [];
    const unsubscribe = subscribeSocialUnread(value => seen.push(value));
    // A stale poll write does not hydrate.
    expect(setSocialUnread(9, 999999)).toBe(false);
    expect(isSocialUnreadHydrated()).toBe(false);
    // First real total at the same zero still notifies listeners.
    setSocialUnread(0);
    expect(isSocialUnreadHydrated()).toBe(true);
    expect(seen[seen.length - 1]).toBe(0);
    setSocialUnread(3);
    expect(getSocialUnread()).toBe(3);
    // Account switch drops back to unhydrated zero.
    resetSocialUnread();
    expect(isSocialUnreadHydrated()).toBe(false);
    expect(getSocialUnread()).toBe(0);
    setSocialUnread(0);
    unsubscribe();
  });

  it('bridge writes the OS badge only after hydration and layout resets per account', () => {
    expect(bridge).toContain('subscribeSocialUnreadBadgeSnapshot(writer.submit)');
    expect(layout).toContain('resetSocialUnread();');
  });
});

describe('round16 push token repair and session expiry', () => {
  it('reposts the same token on a cadence instead of short circuiting forever', () => {
    expect(notifications).toContain('export const PUSH_TOKEN_REPOST_MS');
    expect(notifications).toContain('registrationKey === lastRegisteredKey && !pushTokenRepostDue(lastRegisteredAt, Date.now())');
    expect(notifications).toContain('lastRegisteredAt = Date.now();');
  });

  it('local banner suppression expires with a stale registration', () => {
    expect(notifications).toContain('export const PUSH_BANNER_SUPPRESS_MS');
    expect(notifications).toContain('if (localBannerSuppressedByPush()) return;');
    expect(notifications).toContain('options?.muted || localBannerSuppressedByPush()');
    expect(notifications).not.toContain('if (lastRegisteredToken) return;');
  });

  it('unregisters with the expiring token before the session clear', () => {
    expect(oracleAuth).toContain('await runSessionExpiredHandler(usedToken);');
    expect(oracleAuth.indexOf('runSessionExpiredHandler(usedToken)'))
      .toBeLessThan(oracleAuth.indexOf('await clearTokenIfSame(usedToken);', oracleAuth.indexOf('runSessionExpiredHandler(usedToken)')));
    expect(notifications).toContain('onOracleSessionExpired(async token => {');
    expect(notifications).toContain('await unregisterChatNotifications(token);');
    expect(notifications).toContain('Promise.resolve<string | null>(knownSession)');
    expect(store).toContain('if (expiringToken) await unregisterChatNotifications(expiringToken)');
    expect(store.indexOf('unregisterChatNotifications(expiringToken'))
      .toBeLessThan(store.indexOf("setAuthKind('guest');", store.indexOf('unregisterChatNotifications(expiringToken')));
  });
});

describe('round16 offline queue flush from the bridge', () => {
  it('flushes on cold start sign in, socket live and foreground', () => {
    expect(bridge).toContain('if (owner) void flushRoomOfflineQueue(owner)');
    expect(bridge).toContain('if (capturedOwner) void flushRoomOfflineQueue(capturedOwner)');
    expect(bridge.match(/flushRoomOfflineQueue\(/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('headless flush dedupes by client id and deletes only deferred cancel files', () => {
    expect(roomChat).toContain('export function flushRoomOfflineQueue(ownerId: string): Promise<number>');
    expect(roomChat).toContain('clientMessageId: entry.clientId');
    const flush = roomChat.slice(roomChat.indexOf('export function flushRoomOfflineQueue'));
    expect(flush).toContain('removeHeadlessQueueFiles(entry)');
    expect(flush).not.toContain('removeQueuedFile(entry.fileUri)');
    expect(flush).toContain('await oracleSessionToken().catch(() => null) === token');
    expect(flush).toContain('ownerTokenCurrent()');
    expect(flush).toContain('queueRetryDelayMs(failures)');
  });
});

describe('round16 search pagination client shape', () => {
  it('keeps the before cursor with search and returns total plus next cursor', () => {
    expect(roomChat).toContain("before ? `&before=${encodeURIComponent(String(before))}` : ''");
    expect(roomChat).toContain('searchTotal?: number; nextCursor?: string | null');
    expect(roomChat).toContain("searchTotal: typeof body.searchTotal === 'number' ? body.searchTotal : undefined");
  });

  it('carries the room owner socket event type', () => {
    expect(roomChat).toContain("| { type: 'room_owner'; roomId: string; ownerId: string }");
  });
});
