import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8').replace(/\r\n/g, '\n');

describe('Social and chat open performance guards', () => {
  it('defers non-critical work behind interactions and one painted frame', () => {
    expect(roomChat).toContain('InteractionManager.runAfterInteractions');
    expect(roomChat).toContain('function runAfterNextFrame');
    // Double rAF: the shell paints before heavy children mount.
    const helper = roomChat.slice(roomChat.indexOf('function runAfterNextFrame'));
    expect(helper.slice(0, 400)).toContain('requestAnimationFrame(() => {');
    expect(helper.slice(0, 400)).toContain('inner = requestAnimationFrame');
  });

  it('paints chat shell first and mounts messages, wallpaper and music after', () => {
    expect(roomChat).toContain('const chatListReady = !!activeRoomId && chatListReadyRoomId === activeRoomId');
    expect(roomChat).toContain('return runAfterNextFrame(() => setChatListReadyRoomId(activeRoomId))');
    expect(roomChat).toContain('{!chatListReady ? <View style={{ flex: 1 }} /> : (');
    expect(roomChat).toContain('data={visibleDisplayItems}');
    expect(roomChat).toContain('{chatListReady && !heavyChat && !showWallpaperPhoto && activeTheme && <AnimatedChatWallpaper');
    expect(roomChat).toContain('{chatListReady && (\n      <RoomMusicParty');
    // Header and composer are part of the first frame, never gated.
    expect(roomChat).toContain('accessibilityLabel="Back to Social list"');
    expect(roomChat).not.toContain('{chatListReady && (\n      <RoomComposer');
  });

  it('opens unread at first unread and read at newest', () => {
    expect(roomChat).toContain('if (!activeRoomId || !messages.length || !chatListReady) return;');
    expect(roomChat).toContain('jumpToMessageRef.current(anchor.firstUnreadId)');
    expect(roomChat).toContain('openingSettleUntilRef.current = Date.now() + 900;');
    expect(roomChat).toContain('const timers = [0, 90, 240, 480].map(delay => setTimeout(() => {');
    expect(roomChat).toContain('listRef.current?.scrollToEnd({ animated: false })');
    expect(roomChat).toContain('onScrollBeginDrag={() => {\n          openingSettleUntilRef.current = 0;');
    expect(roomChat).not.toContain('scrollToIndex({ index: dividerIndex');
  });

  it('does not prime music or media synchronously on room open', () => {
    const openRoom = roomChat.slice(roomChat.indexOf('const openRoom = useCallback'));
    const deferred = openRoom.slice(0, openRoom.indexOf('Cached messages show instantly'));
    expect(deferred).toContain('runAfterInteractions(() => {');
    expect(deferred).toContain('roomMusicState(room.id)');
    expect(deferred).toContain('primeRoomMediaCacheFromLibrary(room.id)');
    expect(deferred.indexOf('runAfterInteractions')).toBeLessThan(deferred.indexOf('roomMusicState(room.id)'));
    // Message media priming is deferred too.
    expect(roomChat).toContain('primeRoomMediaCache(activeRoomId, messages.slice(-8))');
  });

  it('defers Social focus work and cache warming behind the first frame', () => {
    expect(roomChat).toContain('const cancelDeferredFocus = roomsRef.current.length');
    expect(roomChat).toContain('cancelDeferredFocus(); flushRoomMessageCache(); scheduleSecretHide(); socket.close()');
    const refresh = roomChat.slice(roomChat.indexOf('const refreshRooms = useCallback'));
    const prefetch = refresh.slice(0, refresh.indexOf('const openRoom = useCallback'));
    expect(prefetch.indexOf('runAfterInteractions')).toBeLessThan(prefetch.indexOf('warmRooms.forEach'));
  });

  it('memoises Social rows so typing and presence do not rerender the list', () => {
    expect(roomChat).toContain('const MemoSocialRow = React.memo');
    expect(roomChat).toContain('renderItem={renderSocialItem}');
    expect(roomChat).toContain('typers={typersByRoom[room.id]}');
    expect(roomChat).toContain('recorders={voiceRecorders[room.id]}');
    expect(roomChat).toContain('socialRowRenderRef.current = (room, _index) => {');
    expect(roomChat).not.toContain('<StaggeredGlassRoom');
    expect(roomChat).not.toContain('<SocialBreathingAura');
    expect(roomChat).not.toContain('<AmbientGlowBackdrop');
  });

  it('keeps heavy chat limits and swipe behaviour unchanged', () => {
    expect(roomChat).toContain('setHeavyDisplayLimit(25)');
    expect(roomChat).toContain('heavyWindowSlice(');
    expect(roomChat).toContain('<MessageSwipe');
    expect(roomChat).toContain("initialNumToRender={Platform.OS === 'android' ? 6 : 8}");
    expect(roomChat).toContain("initialNumToRender={Platform.OS === 'android' ? 10 : 12}");
  });
});

describe('Android chat header and pinned bar guards', () => {
  it('keeps presence text small, single line and cleanly ellipsised', () => {
    expect(roomChat).toContain("fontSize: Platform.OS === 'android' ? 13 : Math.min(floatingHeader.statusFontSize, 13)");
    expect(roomChat).toContain('ellipsizeMode="tail" maxFontSizeMultiplier={1.1}');
    expect(roomChat).toContain('maxFontSizeMultiplier={1.15}');
    // Name and presence both flex inside the pill instead of overflowing it.
    expect(roomChat).toContain("flex: 1, flexShrink: 1, minWidth: 0, height: floatingHeader.pillHeight");
    const header = roomChat.slice(roomChat.indexOf('accessibilityLabel="Open chat profile"'));
    expect(header.slice(0, 2600)).toContain('flex: 1, flexShrink: 1, minWidth: 0, color: floatingGlass.text');
    expect(header.slice(0, 2600)).toContain('flex: 1, flexShrink: 1, minWidth: 0, color: status.kind');
  });

  it('reserves full pinned bar clearance above the first bubble', () => {
    expect(roomChat).toContain('const PINNED_BAR_CLEARANCE = 64;');
    expect(roomChat).toContain('const chatTopClearance = floatingHeaderClearance + (showRoomSearch ? 60 : 0) + (pinnedIds.length ? PINNED_BAR_CLEARANCE : 0) + (error ? 52 : 0);');
    expect(roomChat).toContain('paddingTop: floatingHeaderClearance, paddingBottom: keyboardOpen && !roomUploadBarVisible ? 12 : 76');
    expect(roomChat).toContain('viewOffset: chatTopClearance');
    expect(roomChat).not.toContain('(pinnedIds.length ? 52 : 0)');
  });
});
