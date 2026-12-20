import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  countNotViewed,
  deriveUnreadAnchor,
  isUnreadMessage,
  remainingUnread,
  unreadMessageIds,
  viewedReadAt,
  type UnreadMessageLike,
} from '../shared/unreadChat';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');

const msg = (id: string, userId: string, createdAt: number, deleted = false): UnreadMessageLike => ({ id, userId, createdAt, deleted });
const messages = [
  msg('old1', 'friend', 100),
  msg('mine', 'me', 200),
  msg('new1', 'friend', 300),
  msg('gone', 'friend', 350, true),
  msg('new2', 'friend', 400),
  msg('new3', 'other', 500),
];

describe('unread chat opening', () => {
  it('finds the first unread message and count', () => {
    expect(isUnreadMessage(messages[2] as UnreadMessageLike, 'me', 250)).toBe(true);
    expect(isUnreadMessage(messages[1] as UnreadMessageLike, 'me', 250)).toBe(false);
    expect(deriveUnreadAnchor(messages, 'me', 250)).toEqual({ firstUnreadId: 'new1', firstUnreadAt: 300, count: 3 });
  });

  it('returns no anchor when everything is read so chat opens at bottom', () => {
    expect(deriveUnreadAnchor(messages, 'me', 600)).toBeNull();
    expect(deriveUnreadAnchor([], 'me', 0, { count: 0 })).toBeNull();
  });

  it('prefers the server first unread when the first page starts later', () => {
    const anchor = deriveUnreadAnchor(messages.slice(4), 'me', 250, { firstUnreadId: 'new1', firstUnreadAt: 300, count: 3 });
    expect(anchor).toEqual({ firstUnreadId: 'new1', firstUnreadAt: 300, count: 3 });
  });

  it('only viewed messages move the read receipt forward', () => {
    const viewed = new Set(['old1', 'mine', 'new1']);
    expect(viewedReadAt(messages, viewed, 250)).toBe(300);
    expect(viewedReadAt(messages, new Set(), 250)).toBe(250);
    const anchor = deriveUnreadAnchor(messages, 'me', 250);
    const ids = unreadMessageIds(messages, 'me', anchor);
    expect(ids).toEqual(['new1', 'new2', 'new3']);
    expect(countNotViewed(ids, viewed)).toBe(2);
    expect(remainingUnread(3, 1)).toBe(2);
    expect(remainingUnread(3, 9)).toBe(0);
  });

  it('renders the New messages divider with unread and new below pills', () => {
    expect(roomChat).toContain('New messages');
    expect(roomChat).toContain('unread messages above. Tap to jump to new messages');
    expect(roomChat).toContain('new messages');
    expect(roomChat).toContain('onViewableItemsChanged');
    expect(roomChat).toContain('deriveUnreadAnchor');
  });

  it('server reports first unread and accepts a viewed read time', () => {
    expect(server).toContain('firstUnreadId');
    expect(server).toContain('lastReadAt');
    expect(server).toContain('body.at');
  });
});
