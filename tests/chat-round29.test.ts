import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  createPendingChatRoomStore,
  PENDING_CHAT_ROOM_TTL_MS,
} from '../shared/pendingChatRoom';
import { shouldApplyMusicSync } from '../shared/roomMusic';
import * as queue from '../src/lib/roomOfflineQueue';

const hoisted = vi.hoisted(() => {
  const storage = {
    map: new Map<string, string>(),
    getItem: vi.fn(async (key: string) => storage.map.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { storage.map.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { storage.map.delete(key); }),
  };
  return { storage };
});

vi.mock('@react-native-async-storage/async-storage', () => ({ default: hoisted.storage }));

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const videoQueue = readFileSync('src/lib/videoUploadQueue.ts', 'utf8');
const offlineQueue = readFileSync('src/lib/roomOfflineQueue.ts', 'utf8');
const notifications = readFileSync('src/services/chatNotifications.ts', 'utf8');
const musicParty = readFileSync('client/RoomMusicParty.tsx', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
const messageSwipe = readFileSync('client/MessageSwipe.tsx', 'utf8');

describe('round 29 finding 1 pending same room after expiry', () => {
  it('expired same room tap refreshes expiry and notifies', () => {
    const store = createPendingChatRoomStore();
    const seen: (string | null)[] = [];
    store.subscribe(pending => seen.push(pending?.roomId ?? null));
    store.set('room1', 'account1', 1000);
    const expiredAt = 1000 + PENDING_CHAT_ROOM_TTL_MS + 1;
    // No peek in between: the stale entry is still sitting there
    // when the fresh tap for the same room arrives.
    store.set('room1', 'account1', expiredAt);
    expect(seen).toEqual(['room1', 'room1']);
    expect(store.peek(expiredAt)).toEqual({
      roomId: 'room1', setAt: expiredAt, accountId: 'account1',
    });
    expect(store.peek(expiredAt + PENDING_CHAT_ROOM_TTL_MS)).not.toBeNull();
  });

  it('live same room repeat refreshes expiry and notifies again', () => {
    const store = createPendingChatRoomStore();
    const seen: (string | null)[] = [];
    store.subscribe(pending => seen.push(pending?.roomId ?? null));
    store.set('room1', null, 1000);
    store.set('room1', 'account1', 2000);
    store.set('room1', 'account1', 3000);
    expect(seen).toEqual(['room1', 'room1', 'room1']);
    expect(store.peek(3000)?.setAt).toBe(3000);
  });
});

describe('round 29 finding 2 chat request timeouts', () => {
  it('video session api deadline holds through the body read', () => {
    expect(videoQueue).toContain('export const VIDEO_API_TIMEOUT_MS = 30000;');
    expect(videoQueue).toContain('export const VIDEO_COMPLETE_TIMEOUT_MS = 20 * 60 * 1000;');
    const api = videoQueue.slice(
      videoQueue.indexOf('async function api('),
      videoQueue.indexOf('async function createSession'),
    );
    expect(api).toContain('signal: controller.signal');
    expect(api.indexOf('await response.json()')).toBeLessThan(api.indexOf('clearTimeout(timer)'));
    expect(api).toContain('if (controller.signal.aborted)');
    expect(videoQueue).toContain('}, VIDEO_COMPLETE_TIMEOUT_MS);');
  });

  it('push register, ntfy and push test share the deadline helper', () => {
    expect(notifications).toContain('export const PUSH_REQUEST_TIMEOUT_MS = 15000;');
    expect(notifications).toContain('export const PUSH_TEST_TIMEOUT_MS = 30000;');
    // The only raw fetch left is inside the deadline helper.
    expect(notifications.match(/await fetch\(/g)).toHaveLength(1);
    const helper = notifications.slice(
      notifications.indexOf('async function notificationApiFetch'),
      notifications.indexOf('const activeRoomListeners'),
    );
    expect(helper).toContain('signal: controller.signal');
    expect(helper.indexOf('await response.json()')).toBeLessThan(helper.indexOf('clearTimeout(timer)'));
    expect(notifications).toContain('notificationApiFetch(`${CALORIE_API_URL}/rooms/push-token`');
    expect(notifications).toContain('notificationApiFetch(`${CALORIE_API_URL}/rooms/ntfy/status`');
    expect(notifications).toContain('notificationApiFetch(`${CALORIE_API_URL}${path}`');
    expect(notifications).toContain('}, PUSH_TEST_TIMEOUT_MS).catch(() => null);');
  });

  it('link preview and wallpaper bytes use timed fetches', () => {
    const preview = roomChat.slice(
      roomChat.indexOf('export function roomLinkPreviewImageUri'),
      roomChat.indexOf('export async function pasteClipboardText'),
    );
    expect(preview).toContain('await fetchBytesWithTimeout(');
    expect(preview).toContain('15000,');
    expect(preview).not.toContain('await fetch(');
    const photo = roomChat.slice(
      roomChat.indexOf('async function roomPhotoBytes'),
      roomChat.indexOf('async function roomPhotoDataUri'),
    );
    expect(photo).toContain('await fetchBytesWithTimeout(');
    expect(photo).toContain('30000,');
    expect(photo).not.toContain('await fetch(');
    expect(roomChat).toContain('roomPhotoDataUri(`/rooms/${roomId}/wallpaper/media`');
  });

  it('video url and storage status deadlines cover the body', () => {
    const source = roomChat.slice(
      roomChat.indexOf('async function fetchRoomVideoSource'),
      roomChat.indexOf('export async function roomVideoBytes'),
    );
    expect(source.indexOf('await response.json()')).toBeLessThan(source.indexOf('clearTimeout(timer)'));
    expect(source).toContain('if (controller.signal.aborted) return fallback;');
    const status = roomChat.slice(
      roomChat.indexOf('export async function videoStorageStatus'),
      roomChat.indexOf('export async function roomImageDataUri'),
    );
    expect(status).toContain('signal: controller.signal');
    expect(status.indexOf('await response.json()')).toBeLessThan(status.indexOf('clearTimeout(timer)'));
  });
});

describe('round 29 finding 3 typing recording delivered held', () => {
  it('all three sends wait during the token check', () => {
    expect(roomChat).toContain('if (presenceHeld) { heldTypingSends.set(roomId, typing); return; }');
    expect(roomChat).toContain('if (presenceHeld) { heldRecordingSends.set(roomId, recording); return; }');
    expect(roomChat).toContain('heldDeliveredSends.set(roomId, mergeDeliveredMark(heldDeliveredSends.get(roomId), value, seq));');
    const queueDelivered = roomChat.slice(
      roomChat.indexOf('export function queueRoomDelivered'),
      roomChat.indexOf('export async function syncRoomDeliveryReceipts'),
    );
    expect(queueDelivered).toContain('if (presenceHeld) {');
    expect(queueDelivered).toContain('heldDeliveredSends.set(id, mergeDeliveredMark(heldDeliveredSends.get(id), mark.at, mark.seq));');
    expect(roomChat).toContain('if (presenceHeld || !ready || !socket || socket.readyState !== WebSocket.OPEN) return;');
  });

  it('held sends replay only when the token is unchanged and drop on restart', () => {
    const hold = roomChat.slice(
      roomChat.indexOf('function holdForTokenCheck'),
      roomChat.indexOf('async function connectSharedSocket'),
    );
    expect(hold).toContain('if (!changed) {');
    expect(hold.indexOf('if (!changed) {')).toBeLessThan(hold.indexOf("type: 'typing'"));
    expect(hold).toContain("socket.send(JSON.stringify({ type: 'typing', roomId, typing }))");
    expect(hold).toContain("socket.send(JSON.stringify({ type: 'recording', roomId, recording }))");
    expect(hold).toContain('queueRoomDelivered(roomId, mark.at, mark.seq);');
    const stop = roomChat.slice(
      roomChat.indexOf('function stopSharedSocket'),
      roomChat.indexOf('function restartSharedSocket'),
    );
    expect(stop).toContain('heldTypingSends.clear();');
    expect(stop).toContain('heldRecordingSends.clear();');
    expect(stop).toContain('heldDeliveredSends.clear();');
  });
});

describe('round 29 finding 4 cancel video during complete', () => {
  it('cancel stamps the tombstone before any await', () => {
    const cancel = videoQueue.slice(videoQueue.indexOf('export async function cancelVideoUpload'));
    expect(cancel.indexOf('cancelledVideoClientIds.add(record.clientMessageId);'))
      .toBeLessThan(cancel.indexOf('await currentRecord'));
  });

  it('finish guard unsends a landed cancelled message', () => {
    const finish = videoQueue.slice(
      videoQueue.indexOf('async function finishRecord'),
      videoQueue.indexOf('async function completeOnServer'),
    );
    expect(finish).toContain('cancelledVideoClientIds.has(record.clientMessageId)');
    expect(finish).toContain('await unsendLandedVideo(saved, messageId)) await removeCancelledRecord(saved);');
    expect(finish).toContain('return false;');
    const unsend = videoQueue.slice(
      videoQueue.indexOf('async function unsendLandedVideo'),
      videoQueue.indexOf('async function finishRecord'),
    );
    expect(unsend.indexOf('await recordPendingMessageUnsends'))
      .toBeLessThan(unsend.indexOf("method: 'DELETE'"));
    expect(unsend).toContain('await clearPendingMessageUnsends(record.accountId, [item]);');
  });

  it('complete and create already complete respect the cancel', () => {
    const complete = videoQueue.slice(
      videoQueue.indexOf('async function completeOnServer'),
      videoQueue.indexOf('function scheduleRetry'),
    );
    expect(complete).toContain('if (!await finishRecord(record, message?.id)) throw new Error(\'cancelled\');');
    // Failed complete with received parts must not resurrect either.
    expect(complete.indexOf('cancelledVideoClientIds.has(record.clientMessageId)'))
      .toBeLessThan(complete.indexOf('const receivedParts'));
    const create = videoQueue.slice(
      videoQueue.indexOf('async function createSession'),
      videoQueue.indexOf('async function deleteUploadSession'),
    );
    expect(create).toContain('if (!await finishRecord(record, message?.id)) throw new Error(\'cancelled\');');
    expect(create).toContain("throw new Error('already_complete');");
  });
});

describe('round 29 finding 5 queue caps preserve', () => {
  it('offline queue keeps the newest entries past the old cap', () => {
    const entries = Array.from({ length: 650 }, (_, index) => ({
      clientId: `c${index}`,
      roomId: 'room1',
      kind: 'text' as const,
      text: `m${index}`,
      createdAt: 1000 + index,
      attempts: 0,
    }));
    const merged = queue.mergeQueuedSnapshots([], entries);
    expect(merged).toHaveLength(650);
    expect(merged[0]?.clientId).toBe('c0');
    expect(merged[649]?.clientId).toBe('c649');
    expect(offlineQueue).not.toContain('.slice(0, 500)');
  });

  it('pending unsends keep the oldest past the old cap', async () => {
    const owner = 'round29-owner';
    const items = Array.from({ length: 250 }, (_, index) => ({
      roomId: 'room1', messageId: `m${index}`,
    }));
    await queue.recordPendingMessageUnsends(owner, items);
    const loaded = await queue.loadPendingMessageUnsends(owner);
    expect(loaded).toHaveLength(250);
    expect(loaded[0]?.messageId).toBe('m0');
    expect(loaded[249]?.messageId).toBe('m249');
    expect(offlineQueue).not.toContain('slice(-200)');
  });

  it('video records keep the oldest past the old cap', () => {
    expect(videoQueue).not.toContain('records.slice(-20)');
    expect(videoQueue).toContain('JSON.stringify(records)');
  });
});

describe('round 29 finding 6 music pause force', () => {
  it('pause bypasses the sync throttle', () => {
    expect(shouldApplyMusicSync(1000, 1100, false)).toBe(false);
    expect(shouldApplyMusicSync(1000, 1100, true)).toBe(true);
    expect(musicParty).toContain(
      "shouldApplyMusicSync(lastSyncRef.current, now, songChanged || action.kind === 'pause')",
    );
  });
});

describe('round 29 finding 7 local banner recheck and seen', () => {
  it('chat banner rechecks the active room and claims seen before schedule', () => {
    const notify = notifications.slice(
      notifications.indexOf('export async function notifyChatMessage'),
      notifications.indexOf('export async function notifyMusicInvite'),
    );
    const permissionAt = notify.indexOf('await permissionGranted(module, false)');
    const recheckAt = notify.indexOf('if (activeRoomId === message.roomId || localBannerSuppressedByPush()');
    const claimAt = notify.indexOf('claimSeenBanner(seenChatBanners, bannerKey, 500)');
    const scheduleAt = notify.indexOf('await module.scheduleNotificationAsync');
    expect(permissionAt).toBeGreaterThan(-1);
    expect(permissionAt).toBeLessThan(recheckAt);
    expect(recheckAt).toBeLessThan(claimAt);
    expect(claimAt).toBeLessThan(scheduleAt);
    expect(notify).toContain('identifier: secret');
    expect(notify).toContain('`oakawol-steps-${sha256(bannerKey).slice(0, 24)}`');
    expect(notify).toContain('`oakawol-chat-${bannerKey}`');
    expect(notify).not.toContain('Date.now()');
  });

  it('music banner rechecks, claims before schedule and secret id is stable', () => {
    const notify = notifications.slice(
      notifications.indexOf('export async function notifyMusicInvite'),
      notifications.indexOf('const STEP_COPY'),
    );
    const permissionAt = notify.indexOf('await permissionGranted(module, false)');
    const recheckAt = notify.indexOf('if (activeRoomId === roomId || localBannerSuppressedByPush()');
    const claimAt = notify.indexOf('claimSeenBanner(seenMusicInvites, invite.id, 200)');
    const scheduleAt = notify.indexOf('await module.scheduleNotificationAsync');
    expect(permissionAt).toBeLessThan(recheckAt);
    expect(recheckAt).toBeLessThan(claimAt);
    expect(claimAt).toBeLessThan(scheduleAt);
    expect(notify).toContain('`oakawol-steps-${sha256(invite.id).slice(0, 24)}`');
    expect(notify).not.toContain('oakawol-steps-${Date.now()}');
    expect(notify).not.toContain('seenMusicInvites.add(invite.id);');
  });
});

describe('round 29 finding 8 presence explicit foreground only', () => {
  it('unknown presence never counts as foreground or background', () => {
    expect(server).toContain('socket.oakawolPresenceState?.foreground === true');
    expect(server).not.toContain('oakawolPresenceState?.foreground !== false');
    expect(server).toContain(
      '[...sockets].every(socket => socket.oakawolPresenceState?.foreground === false)',
    );
    expect(server).toContain('if (hasExplicitForeground(user.id)) touchLastSeen(user.id);');
    expect(server).toContain("if (socket.oakawolPresenceState?.foreground === true\n          && lastActivityAt - lastSeenWrittenAt >= 20000)");
  });

  it('auth and background reconnect stamp no last seen', () => {
    const auth = server.slice(
      server.indexOf('roomSockets.get(user.id).add(socket);'),
      server.indexOf("wsSend(socket, { type: 'ready', userId: user.id });"),
    );
    expect(auth).not.toContain('touchLastSeen');
    expect(server).toContain('wasForeground === true ? now() : socket.oakawolBackgroundSince || null');
    expect(server).toContain('else if (wasForeground === true && isExplicitlyBackground(user.id))');
  });
});

describe('round 29 unchanged swipe directions and secret chat', () => {
  it('finger right is reply and finger left is reactions, both platforms', () => {
    expect(messageSwipe).toContain('if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();');
    expect(messageSwipe).toContain('else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();');
  });

  it('secret banner payload and command intercept stay exact', () => {
    expect(screen).toContain('const secretCommand = editing ? null : secretChatCommand(draftRef.current);');
    const notify = notifications.slice(
      notifications.indexOf('export async function notifyChatMessage'),
      notifications.indexOf('export async function notifyMusicInvite'),
    );
    expect(notify).toContain('title: secret ? SECRET_NOTIFICATION_TEXT');
    expect(notify).toContain('body: secret ? SECRET_NOTIFICATION_TEXT');
    expect(notify).toContain('? secretNotificationData()');
    expect(notify).toContain("categoryIdentifier: secret ? 'oakawol-health' : 'oakawol-chat'");
  });
});
