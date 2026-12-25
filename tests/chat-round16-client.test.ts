import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  anchorAfterLoadingOlder,
  recomputeUnreadUnloaded,
  shouldCountNewBelow,
  unviewedUnreadAfterMark,
  type UnreadMessageLike,
} from '../shared/unreadChat';
import { resolveAlbumReaction } from '../shared/chatReactions';
import { attachmentPopoverLayout } from '../shared/attachmentPopover';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const swipe = readFileSync('client/MessageSwipe.tsx', 'utf8');

const msg = (id: string, userId: string, createdAt: number, extra: Partial<UnreadMessageLike> = {}): UnreadMessageLike => (
  { id, userId, createdAt, ...extra }
);

describe('round 16 unread anchor', () => {
  const anchor = { firstUnreadId: 'u1', firstUnreadAt: 100, count: 10, unloadedCount: 7 };

  it('recomputes unloaded from a fresh count and loaded rows', () => {
    const loaded = [msg('u8', 'friend', 800), msg('u9', 'friend', 900), msg('u10', 'friend', 1000)];
    expect(recomputeUnreadUnloaded(anchor, loaded, 'me', 12)).toEqual({
      ...anchor, count: 12, unloadedCount: 9,
    });
    expect(recomputeUnreadUnloaded(anchor, loaded, 'me').unloadedCount).toBe(7);
  });

  it('loading older moves unread from unloaded to loaded only', () => {
    const older = [msg('old', 'friend', 50), msg('u1', 'friend', 100), msg('mine', 'me', 110), msg('u2', 'friend', 120)];
    expect(anchorAfterLoadingOlder(anchor, older, 'me').unloadedCount).toBe(5);
    expect(anchorAfterLoadingOlder({ ...anchor, unloadedCount: 1 }, older, 'me').unloadedCount).toBe(0);
  });

  it('new below counts only arrivals missed while scrolled up', () => {
    const base = { atBottom: false, appActive: true, searchOpen: false, own: false, deleted: false, duplicate: false, stale: false };
    expect(shouldCountNewBelow(base)).toBe(true);
    expect(shouldCountNewBelow({ ...base, atBottom: true })).toBe(false);
    expect(shouldCountNewBelow({ ...base, appActive: false })).toBe(false);
    expect(shouldCountNewBelow({ ...base, searchOpen: true })).toBe(false);
    expect(shouldCountNewBelow({ ...base, own: true })).toBe(false);
    expect(shouldCountNewBelow({ ...base, duplicate: true })).toBe(false);
  });

  it('no anchor arrival unread clears when viewed', () => {
    const messages = [
      msg('a', 'friend', 200, { mentions: ['me'] }),
      msg('b', 'friend', 300),
      msg('c', 'me', 400),
    ];
    expect(unviewedUnreadAfterMark(messages, 'me', new Set(), 100)).toEqual({ count: 2, mentions: 1 });
    expect(unviewedUnreadAfterMark(messages, 'me', new Set(['a', 'b']), 300)).toEqual({ count: 0, mentions: 0 });
  });

  it('album viewer marks all photos and unread pill jumps to divider', () => {
    expect(screen).toContain('markMessagesViewed(passedAlbum && sortedAlbum ? sortedAlbum.filter(item => sameAlbum(item, message)).map(item => item.id) : [message.id])');
    expect(screen).toContain('markMessagesViewed(fullAlbum.map(item => item.id))');
    expect(screen).toContain('jumpToMessage(unreadAnchor.firstUnreadId)');
    expect(screen).toContain('unreadRemaining > 0 && chatAtBottom && !unreadDividerVisible');
    expect(screen).not.toContain('setNewBelowCount(remaining)');
  });
});

describe('round 16 album reactions', () => {
  const album = [
    { id: 'p1', albumId: 'a', albumCount: 3, albumIndex: 0, createdAt: 1, reactions: [] as { userId: string; emoji: string }[] },
    { id: 'p2', albumId: 'a', albumCount: 3, albumIndex: 1, createdAt: 2, reactions: [{ userId: 'me', emoji: '👍' }] },
    { id: 'p3', albumId: 'a', albumCount: 3, albumIndex: 2, createdAt: 3, reactions: [] as { userId: string; emoji: string }[] },
  ];

  it('changing emoji updates the photo holding my reaction', () => {
    const changed = resolveAlbumReaction(album, album[0]!, 'me', '❤️', false);
    expect(changed.targetId).toBe('p2');
    expect(changed.mine).toBe(false);
    expect(changed.existingEmoji).toBe('👍');
  });

  it('burst also updates the existing photo and same emoji toggles off', () => {
    expect(resolveAlbumReaction(album, album[2]!, 'me', '🔥', true).targetId).toBe('p2');
    expect(resolveAlbumReaction(album, album[2]!, 'me', '🔥', true).mine).toBe(false);
    expect(resolveAlbumReaction(album, album[0]!, 'me', '👍', false).mine).toBe(true);
    const fresh = album.map(item => ({ ...item, reactions: [] as { userId: string; emoji: string }[] }));
    expect(resolveAlbumReaction(fresh, fresh[2]!, 'me', '❤️', false).targetId).toBe('p1');
  });

  it('swipe and long press share one optimistic handler', () => {
    expect(screen).toContain('const handleReaction = (target: RoomMessage | null, emoji: string, burst: boolean, close: () => void)');
    expect(screen).toContain('handleReaction(reactionFor, emoji, Boolean(options?.burst), () => setReactionFor(null))');
    expect(screen).toContain('handleReaction(actionFor, emoji, Boolean(options?.burst), () => setActionFor(null))');
    expect(screen.match(/reactToMessage\(roomId, targetId/g)).toHaveLength(1);
  });
});

describe('round 16 list and header', () => {
  it('android list tuning with ios unchanged and clipped subviews off', () => {
    expect(screen).toContain("initialNumToRender={Platform.OS === 'android' ? 10 : 12}");
    expect(screen).toContain("initialNumToRender={Platform.OS === 'android' ? 6 : 8}");
    expect(screen).toContain("maxToRenderPerBatch={Platform.OS === 'android' ? 8 : 8}");
    expect(screen).toContain("updateCellsBatchingPeriod={Platform.OS === 'android' ? 32 : 16}");
    expect(screen).toContain("windowSize={Platform.OS === 'android' ? 5 : 7}");
    expect(screen).toContain("bounces={Platform.OS !== 'android'}");
    expect(screen).not.toContain('        bounces\n');
    expect(screen.match(/removeClippedSubviews=\{false\}/g)?.length).toBeGreaterThanOrEqual(2);
    expect(screen).toContain('maintainVisibleContentPosition={composerFollowRoom === activeRoomId');
    expect(screen).toContain('? undefined : { minIndexForVisible: 0 }}');
  });

  it('pinned banner solid on android and header clears actions', () => {
    expect(screen).toContain("backgroundColor: Platform.OS === 'android' ? dm.surfaceStrong : floatingGlass.pill");
    expect(screen).toContain("alignSelf: 'center', maxWidth: '100%'");
    expect(screen).toContain('width: floatingHeader.sideWidth');
    expect(screen).not.toContain('<AndroidLastSeenIsland');
    expect(screen).toContain('const normalChatTopClearance = floatingHeaderClearance');
  });

  it('search closes while typing and toast clears the ios keyboard', () => {
    expect(screen).toContain('accessibilityLabel="Close search" hitSlop={8} onPress={() => { change(\'\'); onClose(); }}');
    expect(screen).toContain("bottom: Platform.OS === 'ios' && keyboardOpen ? keyboardHeight + 84 : 130");
  });

  it('upload pill and error reserve list space with a solid error pill', () => {
    expect(screen).toContain('paddingTop: 8, paddingBottom: chatListBottomPadding');
    expect(screen).toContain('const normalChatTopClearance = floatingHeaderClearance');
    expect(screen).toContain('(error ? 52 : 0)');
    expect(screen).toContain('backgroundColor: dm.surfaceStrong, borderWidth: StyleSheet.hairlineWidth, borderColor: dm.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10');
  });
});

describe('round 16 presence secret and commands', () => {
  it('typing resends on reconnect and presence scroll needs true bottom', () => {
    expect(screen).toContain('socketRef.current?.sendTyping(typingRoomRef.current, true)');
    expect(screen).toContain('dragging: chatDraggingRef.current,');
  });

  it('secret hides on background only and reveal resets filters', () => {
    expect(screen).toContain("if (state === 'background' && !isSystemPickerActive()) hideSecretReveal();");
    expect(screen).not.toContain("if (state !== 'active') hideSecretReveal();");
    expect(screen).toContain("if (!secretRevealed && roomFilter === 'unread' && room.unread <= 0) return false;");
    expect(screen).toContain("if (!secretRevealed) setSearch('');");
  });

  it('silent reply command clears and never sends', () => {
    expect(screen).toContain('const silentCommand = editing ? null : silentChatCommand(draftRef.current);');
    expect(screen).not.toContain('editing || replyTo ? null : silentChatCommand');
  });

  it('long press is 350 and swipe trigger stays 18', () => {
    expect(swipe).toContain('MESSAGE_SWIPE_TRIGGER = 18');
    expect(swipe).toContain('MESSAGE_LONG_PRESS_DELAY = 350');
    expect(screen.match(/delayLongPress=\{350\}/g)?.length).toBeGreaterThanOrEqual(10);
    expect(screen).toContain('onLongPress={onLongPress ? () => onLongPress(message) : undefined} delayLongPress={350}');
  });
});

describe('round 16 sync and layout details', () => {
  it('pinned syncs on reconnect and undo unsend are guarded', () => {
    expect(screen).toContain('applyPinPage(pinPage, result.pinnedMessageIds ?? []);');
    expect(screen).toContain('runDeleteGuarded(`delete:${roomId}:${target.id}`');
    expect(screen).toContain('runDeleteGuarded(`undo:${roomId}:${target.id}`');
    expect(screen).toContain('runDeleteGuarded(`unsend:${roomId}:${target.id}`');
  });

  it('wallpaper uri is matched to room and version', () => {
    expect(screen).toContain('wallpaperPhoto?.roomId === activeRoom?.id');
    expect(screen).toContain('wallpaperPhoto?.updatedAt === (sharedWallpaper.updatedAt ?? 0)');
  });

  it('attach scrolls capped, mentions cap and shrink, composer 106', () => {
    expect(screen).toContain("position: 'absolute', ...attachmentLayout");
    const layout = attachmentPopoverLayout(390, 460, 44, 34, 106);
    expect(layout.maxHeight).toBe(252);
    expect(layout.bottom + layout.maxHeight).toBeLessThanOrEqual(460 - 44 - 16);
    expect(screen).toContain('.slice(0, 5)');
    expect(screen).toContain('maxHeight: compactChatChrome ? mentionPanelHeight : 248');
    expect(screen).toContain("flex: 1, flexShrink: 1, minWidth: 0, color: colors.text, fontWeight: '800'");
    expect(screen).toContain('minHeight: 44, maxHeight: inputMaxHeight ?? (keyboardOpen ? 66 : 106)');
  });

  it('caption widths tie to media and badges sit top right', () => {
    expect(screen).toContain('maxWidth: 264, alignSelf: own');
    expect(screen).toContain('maxWidth: captionWidth');
    expect(screen).toContain('maxWidth: 236, alignSelf: own');
    expect(screen.match(/right: 8, top: 8/g)?.length).toBeGreaterThanOrEqual(3);
    expect(screen).not.toContain('right: 8, bottom: 8');
  });

  it('sheets pad for the safe area and queued replies keep the quote', () => {
    expect(screen.match(/paddingBottom: Math\.max\(28, insets\.bottom \+ 16\)/g)).toHaveLength(4);
    expect(screen).not.toContain('visible={showIcon}');
    const wallpaperPicker = readFileSync('client/ChatWallpaperPicker.tsx', 'utf8');
    expect(wallpaperPicker).toContain('paddingTop: insets.top, paddingBottom: insets.bottom');
    expect(screen).toContain('const replyTarget = entry.replyTo');
    expect(screen).toContain('replyTo: replyTarget ? {');
  });
});
