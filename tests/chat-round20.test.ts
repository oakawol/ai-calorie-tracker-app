import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCoalescedLookup } from '../shared/badgeSync';
import {
  createPendingChatRoomStore,
  pendingChatRoomForAccount,
} from '../shared/pendingChatRoom';
import { createPendingReadBatch, type PendingReadMark } from '../shared/pendingRead';
import {
  cachedPhotoBubbleSize,
  cachedPhotoBubbleUri,
  clearPhotoBubbleCache,
  photoBubbleIdentity,
  rememberPhotoBubbleSize,
  rememberPhotoBubbleUri,
} from '../shared/photoBubbleCache';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
const notifications = readFileSync('src/services/chatNotifications.ts', 'utf8');

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const tick = async () => { await Promise.resolve(); await Promise.resolve(); };

describe('round 20 finding 1 coalesced lookup invalidate', () => {
  it('secret toggle during a slow list detaches and no waiter banners stale state', async () => {
    const fetches: ReturnType<typeof deferred<{ secret: boolean; title: string }>>[] = [];
    const lookup = createCoalescedLookup(() => {
      const next = deferred<{ secret: boolean; title: string }>();
      fetches.push(next);
      return next.promise;
    });
    // A message starts a slow room list while the room is normal.
    const first = lookup.lookup();
    expect(fetches).toHaveLength(1);
    // The room turns secret before the list lands.
    lookup.invalidate();
    // The next banner lookup starts a fresh fetch instead of
    // joining the pre toggle one.
    const second = lookup.lookup();
    expect(fetches).toHaveLength(2);
    fetches[1]!.resolve({ secret: true, title: 'Check your steps' });
    await expect(second).resolves.toEqual({ secret: true, title: 'Check your steps' });
    // The detached waiter drops its stale snapshot too. It reads
    // the fresh secret state, never the real title and text.
    fetches[0]!.resolve({ secret: false, title: 'Real room title' });
    await expect(first).resolves.toEqual({ secret: true, title: 'Check your steps' });
    expect(fetches).toHaveLength(2);
  });

  it('invalidate with no second lookup refetches for the waiting banner', async () => {
    const fetches: ReturnType<typeof deferred<string>>[] = [];
    const lookup = createCoalescedLookup(() => {
      const next = deferred<string>();
      fetches.push(next);
      return next.promise;
    });
    const waiting = lookup.lookup();
    lookup.invalidate();
    fetches[0]!.resolve('normal');
    await tick();
    expect(fetches).toHaveLength(2);
    fetches[1]!.resolve('secret');
    await expect(waiting).resolves.toBe('secret');
  });

  it('dispose stops reuse and refetch after cleanup', async () => {
    let calls = 0;
    const pending = deferred<string>();
    const lookup = createCoalescedLookup(() => { calls += 1; return pending.promise; });
    const waiting = lookup.lookup();
    lookup.dispose();
    pending.resolve('stale');
    await expect(waiting).resolves.toBe('stale');
    await expect(lookup.lookup()).rejects.toThrow('lookup disposed');
    expect(calls).toBe(1);
    // Room secret still invalidates, cleanup disposes.
    expect(bridge).toContain("if (event.type === 'room_secret')");
    expect(bridge).toContain('roomLookup.invalidate();');
    expect(bridge).toContain('roomLookup.dispose();');
  });
});

describe('round 20 finding 2 pending room account guard', () => {
  it('unstamped hold never opens and the bridge stamp notifies once', () => {
    const store = createPendingChatRoomStore();
    const seen: (string | null)[] = [];
    store.subscribe(pending => seen.push(
      pending ? `${pending.roomId}:${pending.accountId ?? 'unstamped'}` : null,
    ));
    store.set('room1', null, 1000);
    const hold = store.peek(1000);
    expect(pendingChatRoomForAccount(hold, 'account1')).toBe(false);
    expect(pendingChatRoomForAccount(hold, 'account2')).toBe(false);
    expect(pendingChatRoomForAccount(hold, '')).toBe(false);
    // Stamp refreshes the set time and notifies so Social
    // retries now that the entry can open.
    store.set('room1', 'account1', 2000);
    expect(store.peek(2000)).toEqual({ roomId: 'room1', setAt: 2000, accountId: 'account1' });
    expect(pendingChatRoomForAccount(store.peek(2000), 'account1')).toBe(true);
    expect(pendingChatRoomForAccount(store.peek(2000), 'account2')).toBe(false);
    store.set('room1', 'account1', 3000);
    expect(seen).toEqual(['room1:unstamped', 'room1:account1', 'room1:account1']);
    expect(store.peek(3000)?.setAt).toBe(3000);
  });

  it('tap handler sets nothing and the bridge stamps before opening', () => {
    const handler = notifications.slice(
      notifications.indexOf('export async function addNotificationTapListener'),
    );
    expect(handler).not.toContain('if (roomId) setPendingChatRoom(roomId);');
    expect(handler).toContain('if (url) onTap(url, roomId);');
    expect(bridge).toContain('if (ownerRef.current) setPendingChatRoom(roomId, ownerRef.current);');
    expect(bridge).toContain('else if (!readyRef.current) setPendingChatRoom(roomId);');
    expect(bridge).toContain('else setPendingChatRoom(null);');
    expect(bridge).toContain('if (roomId) stampPendingRoom(roomId);');
    expect(bridge).toContain('if (parsed.roomId) stampPendingRoom(parsed.roomId);');
    // Cold start stamp and ready signed out clear.
    expect(bridge).toContain('if (entry && !entry.accountId) setPendingChatRoom(entry.roomId, owner);');
    expect(bridge).toContain('else if (n.ready && peekPendingChatRoomEntry())');
    // Secret tap still clears pending and opens Home only.
    expect(handler).toContain('setPendingChatRoom(null);');
    expect(handler).toContain("onTap(notificationTapUrl(data) ?? '/');");
    expect(bridge).toContain("router.navigate('/' as never);");
  });

  it('refresh completion rechecks the exact entry and current account', () => {
    const pending = screen.slice(
      screen.indexOf('const tryOpenPendingRoom = useCallback'),
      screen.indexOf('const tryOpenPendingRoomRef'),
    );
    expect(pending).toContain('if (entry.accountId) consumePendingChatRoom();');
    expect(pending).toContain('currentEntry.roomId !== pending || currentEntry.setAt !== entry.setAt');
    expect(pending).toContain(
      'pendingChatRoomForAccount(currentEntry, generationAccountRef.current)',
    );
    expect(pending).toContain('if (freshRoom && !freshRoom.secret && !localRoom?.secret) void openRoom(freshRoom);');
  });
});

describe('round 20 finding 3 secret grace expiry scope', () => {
  it('expiry in a normal room or Coach resets only secret tap state', () => {
    const expire = screen.slice(
      screen.indexOf('const expireSecretGrace = useCallback'),
      screen.indexOf('const scheduleSecretHide = useCallback'),
    );
    expect(expire).toContain(
      'if (secretActiveRoomRef.current || secretListShowingRef.current)',
    );
    expect(expire).toContain('hideSecretReveal();');
    expect(expire).toContain('secretTapRef.current = hiddenSecretRevealTapState();');
    expect(expire).toContain('setSecretRevealed(false);');
    expect(expire).not.toContain('setRoomFilter');
    // Normal work survives expiry.
    for (const clear of [
      'setReplyTo', 'setEditing', 'setActionFor', 'setReactionFor',
      'setFullImage', 'setFullVideo', 'setAlbumDraft', 'setShowAttach',
      'setShowEmoji', 'setSearch', 'secretHideCleanupRef.current(',
    ]) {
      // The full cleanup call is only inside the secret surface
      // branch through hideSecretReveal, never in the tap only path.
      if (clear === 'secretHideCleanupRef.current(') {
        expect(expire).not.toContain(clear);
      } else {
        expect(expire).not.toContain(clear);
      }
    }
    // The timer runs expiry, background still runs full hide.
    const schedule = screen.slice(
      screen.indexOf('const scheduleSecretHide = useCallback'),
      screen.indexOf('const [expandedRoomActionsId'),
    );
    expect(schedule).toContain('expireSecretGrace();');
    expect(screen).toContain("if (state === 'background' && !isSystemPickerActive()) hideSecretReveal();");
    expect(screen).toContain(
      'secretListShowingRef.current = secretRevealed && !activeRoomId && !showAiChat;',
    );
  });

  it('full cleanup still clears every secret naming surface', () => {
    const cleanup = screen.slice(
      screen.indexOf('secretHideCleanupRef.current ='),
      screen.indexOf('useEffect(() => {\n    if (!activeRoomId && !showAiChat) return;'),
    );
    for (const clear of [
      'setReplyTo(null);', 'setEditing(null);', 'setActionFor(null);',
      'setFullImage(null);', 'setFullVideo(null);', 'setAlbumDraft(null);',
      "setSearch('');", 'setNotificationRoomId(null);',
    ]) {
      expect(cleanup).toContain(clear);
    }
  });
});

describe('round 20 finding 4 nested bubble pressables', () => {
  it('photo album video document link reply reaction avatar are plain', () => {
    expect(screen).toContain(
      "const BUBBLE_NESTED_RIPPLE = { color: 'rgba(127,127,127,0.16)', borderless: false };",
    );
    // Eighteen nested pressables keep the animated ripple exactly.
    expect(screen.match(/android_ripple=\{BUBBLE_NESTED_RIPPLE\}/g)).toHaveLength(18);
    const slices: [string, string, number][] = [
      ['function LinkPreviewCard', 'function isHeavyRoom', 3],
      ['function DocumentBubble', 'function localPhotoNeedsOrientedDisplay', 2],
      ['function ImageBubble', 'function AlbumTile', 4],
      ['function AlbumTile', 'function AlbumVideoTile', 1],
      ['function AlbumVideoTile', 'function AlbumBubble', 1],
      ['function AlbumBubble', 'function VideoBubble', 3],
      ['function VideoBubble', 'function SheetModal', 1],
    ];
    for (const [from, to, count] of slices) {
      const slice = screen.slice(screen.indexOf(from), screen.indexOf(to));
      expect(slice.match(/feedback=\{false\}/g)).toHaveLength(count);
      expect(slice.match(/android_ripple=\{BUBBLE_NESTED_RIPPLE\}/g)).toHaveLength(count);
      // Long press and accessibility labels are preserved.
      expect(slice).toContain('accessibilityLabel=');
    }
    expect(screen).toContain(
      'feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel={`View ${message.senderName} profile photo`}',
    );
    const reply = screen.slice(
      screen.indexOf('accessibilityLabel="Go to original message"') - 220,
      screen.indexOf('accessibilityLabel="Go to original message"'),
    );
    expect(reply).toContain('feedback={false}');
    expect(reply).toContain('android_ripple={BUBBLE_NESTED_RIPPLE}');
    const reaction = screen.slice(
      screen.indexOf('accessibilityLabel="Message reactions"') - 220,
      screen.indexOf('accessibilityLabel="Message reactions"'),
    );
    expect(reaction).toContain('feedback={false}');
    expect(reaction).toContain('android_ripple={BUBBLE_NESTED_RIPPLE}');
    // Long press delays stay on the media and document surfaces.
    expect(screen.match(/delayLongPress=\{350\}/g)!.length).toBeGreaterThanOrEqual(10);
  });

  it('small voice buttons keep animated feedback', () => {
    const voice = screen.slice(
      screen.indexOf('function VoiceBubble'),
      screen.indexOf('function VoicePreviewBar'),
    );
    expect(voice).not.toContain('feedback={false}');
    expect(voice).toContain("accessibilityLabel={playing ? 'Pause voice note' : 'Play voice note'}");
    expect(voice).toContain('accessibilityLabel="Save original audio"');
    expect(voice).toContain('accessibilityLabel="Voice speed"');
  });
});

describe('round 20 finding 5 pending read rollback chain', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('burst of twenty is still one request', async () => {
    const sent: PendingReadMark[] = [];
    const batch = createPendingReadBatch({
      send: async mark => { sent.push(mark); },
      onRollback: () => undefined,
    });
    for (let index = 1; index <= 20; index += 1) {
      batch.queue({
        roomId: 'room', at: index * 1000, seq: index,
        prevReadAt: (index - 1) * 1000, prevReadSeq: index - 1,
      });
      await vi.advanceTimersByTimeAsync(50);
    }
    await vi.advanceTimersByTimeAsync(450);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ at: 20000, seq: 20, prevReadAt: 0 });
  });

  it('consecutive failures roll back to the earliest unconfirmed point', async () => {
    const rollbacks: PendingReadMark[] = [];
    const batch = createPendingReadBatch({
      send: async () => { throw new Error('offline'); },
      onRollback: mark => { rollbacks.push(mark); },
    });
    batch.queue({ roomId: 'room', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
    batch.flush();
    await tick();
    // The retry queues with the failed point as its prev, as the
    // screen does before the rollback lands. It still inherits
    // the earliest unconfirmed point.
    batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 5000, prevReadSeq: 5 });
    expect(batch.peek()?.prevReadAt).toBe(1000);
    batch.flush();
    await tick();
    expect(rollbacks.map(mark => [mark.at, mark.prevReadAt])).toEqual([
      [5000, 1000],
      [9000, 1000],
    ]);
  });

  it('a mark queued behind a failing send rolls back once to earliest', async () => {
    const sends: ReturnType<typeof deferred<void>>[] = [];
    const rollbacks: PendingReadMark[] = [];
    const batch = createPendingReadBatch({
      send: () => {
        const next = deferred<void>();
        sends.push(next);
        return next.promise;
      },
      onRollback: mark => { rollbacks.push(mark); },
    });
    batch.queue({ roomId: 'room', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
    batch.flush();
    batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 5000, prevReadSeq: 5 });
    sends[0]!.reject(new Error('offline'));
    await tick();
    // No rollback yet: the pending newer mark carries the chain.
    expect(rollbacks).toHaveLength(0);
    expect(batch.peek()?.prevReadAt).toBe(1000);
    batch.flush();
    sends[1]!.reject(new Error('offline'));
    await tick();
    expect(rollbacks).toHaveLength(1);
    expect(rollbacks[0]).toMatchObject({ at: 9000, seq: 9, prevReadAt: 1000, prevReadSeq: 1 });
  });

  it('success clears the chain and the next failure rolls to it', async () => {
    const outcomes = [false, true, false];
    const rollbacks: PendingReadMark[] = [];
    const batch = createPendingReadBatch({
      send: async () => {
        if (!outcomes.shift()) throw new Error('offline');
      },
      onRollback: mark => { rollbacks.push(mark); },
    });
    batch.queue({ roomId: 'room', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
    batch.flush();
    await tick();
    batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 5000, prevReadSeq: 5 });
    batch.flush();
    await tick();
    batch.queue({ roomId: 'room', at: 12000, seq: 12, prevReadAt: 9000, prevReadSeq: 9 });
    batch.flush();
    await tick();
    expect(rollbacks.map(mark => [mark.at, mark.prevReadAt])).toEqual([
      [5000, 1000],
      [12000, 9000],
    ]);
  });

  it('a newer success covers an older late failure', async () => {
    const sends: ReturnType<typeof deferred<void>>[] = [];
    const rollbacks: PendingReadMark[] = [];
    const batch = createPendingReadBatch({
      send: () => {
        const next = deferred<void>();
        sends.push(next);
        return next.promise;
      },
      onRollback: mark => { rollbacks.push(mark); },
    });
    batch.queue({ roomId: 'room', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
    batch.flush();
    batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 5000, prevReadSeq: 5 });
    batch.flush();
    sends[1]!.resolve(undefined);
    await tick();
    sends[0]!.reject(new Error('offline'));
    await tick();
    expect(rollbacks).toHaveLength(0);
  });
});

describe('round 20 finding 6 photo size and shown uri cache', () => {
  beforeEach(() => { clearPhotoBubbleCache(); });
  afterEach(() => { clearPhotoBubbleCache(); });

  it('identity bridges local and server message for size and uri', () => {
    const local = { id: 'local-client1', userId: 'user1', clientMessageId: 'client1' };
    const server = { id: 'server9', userId: 'user1', clientMessageId: 'client1' };
    expect(photoBubbleIdentity(local)).toBe('user1|client1');
    expect(photoBubbleIdentity(server)).toBe('user1|client1');
    expect(photoBubbleIdentity({ id: 'server9', userId: 'user1' })).toBe('user1|server9');
    rememberPhotoBubbleSize('room', photoBubbleIdentity(local), 1920, 1200);
    rememberPhotoBubbleUri('room', photoBubbleIdentity(local), 'file:///local.jpg');
    // The remounted server bubble paints the real shape and the
    // local image at once, no square jump and no spinner.
    expect(cachedPhotoBubbleSize('room', photoBubbleIdentity(server)))
      .toEqual({ width: 1920, height: 1200 });
    expect(cachedPhotoBubbleUri('room', photoBubbleIdentity(server)))
      .toBe('file:///local.jpg');
    // Replacement thumbnail swaps the shown uri once ready.
    rememberPhotoBubbleUri('room', 'user1|client1', 'file:///thumb.jpg');
    expect(cachedPhotoBubbleUri('room', 'user1|client1')).toBe('file:///thumb.jpg');
    // Another room or message never shares an entry.
    expect(cachedPhotoBubbleSize('other', 'user1|client1')).toBeNull();
    expect(cachedPhotoBubbleUri('room', 'user1|client2')).toBeNull();
  });

  it('invalid sizes and huge data uris are never retained', () => {
    rememberPhotoBubbleSize('room', 'a', 0, 100);
    rememberPhotoBubbleSize('room', 'a', undefined, 100);
    expect(cachedPhotoBubbleSize('room', 'a')).toBeNull();
    rememberPhotoBubbleUri('room', 'a', `data:image/jpeg;base64,${'x'.repeat(1_600_000)}`);
    expect(cachedPhotoBubbleUri('room', 'a')).toBeNull();
    rememberPhotoBubbleUri('room', 'a', 'file:///photo.jpg');
    clearPhotoBubbleCache();
    expect(cachedPhotoBubbleUri('room', 'a')).toBeNull();
  });

  it('bubble and album keep the local uri until the thumb is ready', () => {
    for (const [from, to] of [
      ['function ImageBubble', 'function AlbumTile'],
      ['function AlbumTile', 'function AlbumBubble'],
    ] as const) {
      const slice = screen.slice(screen.indexOf(from), screen.indexOf(to));
      expect(slice).toContain('photoBubbleIdentity(message)');
      expect(slice).toContain('initialPhotoBubbleUri(roomId, message, identity');
      expect(slice).toContain('const kept = cachedPhotoBubbleUri(roomId, identity);');
      expect(slice).toContain('rememberPhotoBubbleUri(roomId, identity, value);');
      expect(slice).not.toContain('setUri(null)');
      expect(slice).toContain('failed && !uri');
    }
    const image = screen.slice(
      screen.indexOf('function ImageBubble'),
      screen.indexOf('function AlbumTile'),
    );
    expect(image).toContain('size: peekPhotoBubbleSize(roomId, identity)');
    expect(image).toContain('rememberPhotoBubbleSize(roomId, identity, width, height);');
    expect(image).toContain(
      'chatImageBubbleSize(message.width ?? probedSize?.width, message.height ?? probedSize?.height)',
    );
    expect(screen).toContain('clearPhotoBubbleCache();');
  });
});
