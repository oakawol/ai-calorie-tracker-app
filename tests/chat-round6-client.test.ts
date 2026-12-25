import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const videoQueue = readFileSync('src/lib/videoUploadQueue.ts', 'utf8');
const notifications = readFileSync('src/services/chatNotifications.ts', 'utf8');

describe('account switch generation guard', () => {
  it('bumps generation during render and captures it for async work', () => {
    expect(screen).toContain('accountGenerationRef.current += 1;');
    expect(screen).toContain('const captureAccount = useCallback');
    expect(screen).toContain('const isCapturedAccountCurrent = useCallback');
    expect(screen).toContain('if (options?.captured && !isCapturedAccountCurrent(options.captured)) return;');
  });

  it('clears room UI state in a layout effect on switch', () => {
    expect(screen).toContain('useLayoutEffect(() => {');
    expect(screen).toContain('openRoomTokenRef.current += 1;');
    expect(screen).toContain('refreshRoomsSeqRef.current += 1;');
    expect(screen).toContain('setMusic(null);');
    expect(screen).toContain('musicRef.current = null;');
    expect(screen).toContain('setReplyTo(null);');
    expect(screen).toContain('setShowCamera(false);');
    expect(screen).toContain('cameraContextRef.current = null;');
    expect(screen).toContain('setTypersByRoom({});');
    expect(screen).toContain('void clearRoomDownloadsForAccount(previous);');
  });

  it('open room and refresh and socket completions check the capture', () => {
    expect(screen).toContain('if (openRoomTokenRef.current !== token || !isCapturedAccountCurrent(captured)) return;');
    expect(screen).toContain('if (seq !== refreshRoomsSeqRef.current || !isCapturedAccountCurrent(captured) || (stillCurrent && !stillCurrent())) return null;');
    expect(screen).toContain('}, [signedIn, accountId]));');
    expect(bridge).toContain('if (ownerRef.current !== capturedOwner) return;');
  });

  it('held socket events replay only when the token is unchanged', () => {
    expect(roomChat).toContain('let heldSocketEvents: RoomSocketEvent[] = [];');
    expect(roomChat).toContain('held.forEach(event => emitRoomSocketEvent(event));');
    expect(roomChat).toContain('holdForTokenCheck();');
  });
});

describe('video retry account and permanent errors', () => {
  it('retries only while the record account is current', () => {
    expect(videoQueue).toContain('function isCurrentAccount(accountId: string): boolean {');
    expect(videoQueue).toContain('if (!isCurrentAccount(record.accountId)) return;');
    expect(videoQueue).toContain('if (!isCurrentAccount(accountId)) return;');
    expect(videoQueue).toContain("throw new Error('account_changed');");
  });

  it('permanent errors stop with a failed state and no timer', () => {
    expect(videoQueue).toContain('export { isPermanentVideoUploadStatus }');
    expect(videoQueue).toContain('permanentFailure: permanent || undefined,');
    expect(videoQueue).toContain('if (isPermanentVideoUploadFailure(record)) continue;');
    expect(videoQueue).toContain('if (isPermanentVideoUploadFailure(record)) return;');
    expect(screen).toContain("'Video upload stopped'");
  });

  it('one foreground upload runs per video', () => {
    expect(videoQueue).toContain('const activeUploads = new Map<string, Promise<void>>();');
    expect(videoQueue).toContain('const existing = activeUploads.get(record.clientMessageId);');
    expect(videoQueue).toContain('if (existing) return existing;');
    expect(videoQueue).not.toContain('boundTasks');
  });
});

describe('camera and game capture', () => {
  it('camera completion uses captured account room and reply', () => {
    expect(screen).toContain('cameraContextRef.current = context;');
    expect(screen).toContain('roomId: context.roomId, kind: \'text\'');
    expect(screen).toContain('replyTo: context.replyToId');
    expect(screen).toContain('accountId: context.accountId,');
    expect(screen).toContain('onText={sendCameraText}');
  });

  it('game completion checks captured account and room', () => {
    expect(screen).toContain('const message = await createRoomGame(roomId, gameType, newClientMessageId());');
    expect(screen).toContain('if (!isCapturedAccountCurrent(captured)) return;');
    expect(screen).toContain('const updated = await actOnRoomGame(roomId, message.id, action, expectedVersion);');
    expect(screen).toContain('if (!isCapturedAccountCurrent(captured) || activeRoomRef.current !== roomId) return;');
  });
});

describe('deleted media and downloads cleanup', () => {
  it('deleted media closes viewer and player and clears targets', () => {
    expect(screen).toContain('const handleDeletedMessage = useCallback');
    expect(screen).toContain('if (fullVideoRef.current?.message.id === messageId) setFullVideo(null);');
    expect(screen).toContain('handleDeletedMessage(event.roomId, event.message.id, event.message);');
    expect(screen).toContain('handleDeletedMessage(event.roomId, event.messageId, identity);');
  });

  it('save share and reply check the latest message', () => {
    expect(screen).toContain('const latestLiveMessage = useCallback');
    // A profile-library photo may be older than the loaded chat
    // page. The viewer resolver still checks the authoritative loaded
    // message and deletion fence, without treating missing history
    // as proof of deletion.
    const resolver = screen.slice(screen.indexOf('const resolveViewerMessage ='), screen.indexOf('const liveOpeningToken'));
    expect(resolver).toContain('input.roomId !== roomId || input.deleted || searchDeletedIds(roomId)?.has(input.id)');
    expect(resolver).toContain('const latest = messagesRef.current.find(item => item.id === input.id);');
    expect(resolver).toContain('if (latest) return !latest.deleted && latest.roomId === roomId ? latest : null;');
    expect(screen).toContain('const message = resolveViewerMessage(fullImage.message);');
    expect(screen).toContain('&& !!resolveViewerMessage(fullImage.message);');
    expect(screen).toContain('&& !!resolveViewerMessage(message);');
    expect(screen).toContain('if (!currentViewer()) return;');
    expect(screen).not.toContain('if (!latestLiveMessage(messageId)) { handleDeletedMessage(roomId, messageId, fullImage.message); return; }');
    expect(screen).toContain('isLiveMessage={isLiveMessage}');
  });

  it('downloads are account and room scoped with cleanup helpers', () => {
    expect(roomChat).toContain('export async function removeRoomDownloadsForMessage(');
    expect(roomChat).toContain('export async function removeRoomDownloadsForRoom(');
    expect(roomChat).toContain('export async function clearRoomDownloadsForAccount(');
    expect(roomChat).toContain('chatMediaCacheAccountFolder(accountId || \'guest\')');
    expect(roomChat).toContain('chatMediaCacheRoomFolder(roomId)');
    expect(screen).toContain('void removeRoomDownloadsForRoom(roomId, captured.accountId);');
    expect(bridge).toContain('void clearRoomDownloadsForAccount(previous);');
  });
});

describe('presence and music polling load', () => {
  it('presence has no timer and sends on real changes only', () => {
    expect(bridge).not.toContain('setInterval(sendPresenceState');
    expect(bridge).not.toContain('presenceTimer');
    expect(bridge).toContain('const unsubscribeRoom = subscribeActiveChatRoom(() => sendPresenceState());');
    expect(notifications).toContain('export function subscribeActiveChatRoom');
    expect(roomChat).toContain('lastSentPresence?.socket === socket');
  });

  it('music polls only when playing or paused or expanded', () => {
    expect(screen).toContain("if (!musicExpanded && musicStatus !== 'playing' && musicStatus !== 'paused') return undefined;");
    expect(screen).toContain('musicExpandFetchRef.current !== expandKey');
    expect(screen).toContain('const timer = setInterval(refreshMusic, 25000);');
  });
});
