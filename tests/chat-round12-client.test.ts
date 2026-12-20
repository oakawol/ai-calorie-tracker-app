import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cacheableMessages, type CacheMessageLike } from '../shared/roomCacheLogic';
import { applyRoomReceipts, mergeRoomMessageReceiptState } from '../shared/roomChatLogic';
import { applyTypingEvent, typersVisibleEqual } from '../shared/typingPresence';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const aiChat = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');

describe('round 12 chat client', () => {
  it('keeps active presence arrays stable across other room presence', () => {
    expect(roomChat).toContain('const activeTyperSlice = activeRoomId ? typersByRoom[activeRoomId] : undefined;');
    expect(roomChat).toContain('[activeTyperSlice],');
    expect(roomChat).toContain('const activeRecorderSlice = activeRoomId ? voiceRecorders[activeRoomId] : undefined;');
    expect(roomChat).toContain('[activeRecorderSlice],');
    expect(roomChat).not.toContain('[activeRoomId, typersByRoom]');
    expect(roomChat).not.toContain('[activeRoomId, voiceRecorders]');
  });

  it('treats a typing heartbeat as the same visible typers', () => {
    const first = applyTypingEvent({}, { roomId: 'r', userId: '1', displayName: 'Aviral', avatarId: 'a', typing: true }, 1000);
    const heartbeat = applyTypingEvent(first, { roomId: 'r', userId: '1', displayName: 'Aviral', avatarId: 'a', typing: true }, 5000);
    expect(heartbeat).not.toBe(first);
    expect(typersVisibleEqual(Object.values(first.r!), Object.values(heartbeat.r!))).toBe(true);
    expect(typersVisibleEqual(Object.values(first.r!), [{ userId: '1', displayName: 'New', avatarId: 'a', expiresAt: 9000 }])).toBe(false);
    expect(typersVisibleEqual(Object.values(first.r!), [])).toBe(false);
    expect(roomChat).toContain('setShown(current => (typersVisibleEqual(current, typers) ? current : typers));');
    expect(roomChat).toContain('if (wasEmpty) Animated.timing(anim, { toValue: 1, duration: 220, useNativeDriver: true }).start();');
  });

  it('rerenders only the chat row whose stack, pin, highlight or game busy changed', () => {
    expect(roomChat).toContain('expanded={item.kind === \'stack\' && expandedStacks.has(item.key)}');
    expect(roomChat).toContain('jumpHighlighted={(item.kind === \'message\' || item.kind === \'album\') && highlightId === item.message.id}');
    expect(roomChat).toContain('pinned={(item.kind === \'message\' || item.kind === \'album\') && pinnedIdSet.has(item.message.id)}');
    expect(roomChat).toContain('gameBusy={(item.kind === \'message\' || item.kind === \'album\') && item.message.kind === \'game\' && (busy || gameBusyId !== null)}');
    expect(roomChat).not.toContain('expandedStacks.size');
    expect(roomChat).not.toContain('pinnedIds.join');
    expect(roomChat).toContain('activeRoom?.memberCount ?? 0');
    expect(roomChat).toContain('n.profile.profilePhotoUpdatedAt ?? \'\'');
  });

  it('rerenders only the social row with open actions when busy changes', () => {
    expect(roomChat).toContain('busy={expandedRoomActionsId === room.id && busy}');
    expect(roomChat).toContain('notificationBusy={expandedRoomActionsId === room.id && notificationBusy}');
  });

  it('keeps current message content when a duplicate socket message only upgrades receipts', () => {
    const current = { text: 'edited', reactions: [{ userId: '2', emoji: '🔥' }], delivered: false, read: false };
    const duplicate = { text: 'original', reactions: [], delivered: true, read: true };
    expect(mergeRoomMessageReceiptState(duplicate, current)).toEqual({ ...current, delivered: true, read: true });
    expect(roomChat).toContain('? mergeRoomMessageReceiptState(event.message, existing)');
  });

  it('avoids remapping messages for no-op presence and delivered events', () => {
    expect(roomChat).toContain('if (!current.some(renamed)) return current;');
    expect(roomChat).toContain('if (!current.some(qualifies)) return current;');
  });

  it('keeps receipt identity and upgrades only changed rows', () => {
    const messages = [
      { userId: 'me', createdAt: 10, delivered: false, read: false },
      { userId: 'other', createdAt: 20, delivered: true, read: true },
    ];
    expect(applyRoomReceipts(messages, [{ userId: 'other', deliveredAt: 5, readAt: 5 }])).toBe(messages);
    const next = applyRoomReceipts(messages, [{ userId: 'other', deliveredAt: 30, readAt: 5 }]);
    expect(next).not.toBe(messages);
    expect(next[0]).toEqual({ userId: 'me', createdAt: 10, delivered: true, read: false });
    expect(next[1]).toBe(messages[1]);
  });

  it('copies only the cached message window and strips local fields', () => {
    const messages: CacheMessageLike[] = Array.from({ length: 80 }, (_, index) => ({
      id: `m${index}`,
      roomId: 'r',
      userId: 'other',
      createdAt: index,
      seq: index,
      localUri: `file:///photo-${index}.jpg`,
    }));
    messages.push({ id: 'local-queued', roomId: 'r', userId: 'me', createdAt: 100, queued: true });
    const cached = cacheableMessages(messages);
    expect(cached).toHaveLength(60);
    expect(cached[0]?.id).toBe('m20');
    expect(cached.at(-1)?.id).toBe('m79');
    expect(cached.every(message => message.localUri === undefined && message.queued === undefined)).toBe(true);
    expect(messages[79]?.localUri).toBe('file:///photo-79.jpg');
  });

  it('does not let an old coach history load clear a newer load', () => {
    expect(aiChat).toContain('const loadingMoreToken = loadingMoreTokenRef.current + 1;');
    expect(aiChat).toContain('if (loadingMoreTokenRef.current === loadingMoreToken) {');
  });

  it('parses coach markdown once per mounted assistant message content', () => {
    expect(aiChat).toContain('const CoachAssistantText = memo(function CoachAssistantText');
    expect(aiChat).toContain('const segments = useMemo(() => parseChatMarkdown(content), [content]);');
    expect(aiChat).toContain('<CoachAssistantText content={message.content} messageId={message.id} activeAiTheme={activeAiTheme} themeMode={themeMode} />');
    expect(aiChat).not.toContain('parseChatMarkdown(message.content)');
  });
});
