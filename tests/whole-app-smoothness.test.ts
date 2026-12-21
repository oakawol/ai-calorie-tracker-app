import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyRoomReceipts } from '../shared/roomChatLogic';
import { base64ToBytes, bytesToBase64 } from '../shared/coachVoice';

const read = (path: string) => readFileSync(path, 'utf8');

describe('whole app smoothness guards', () => {
  it('keeps chat typing and recording work inside small components', () => {
    const roomChat = read('client/screens/RoomChatScreen.tsx');
    expect(roomChat).toContain('function RoomComposer');
    expect(roomChat).toContain('const draftRef = useRef');
    expect(roomChat).toContain('function RecordingComposer');
    expect(roomChat).toContain('sampleRoomRecording(');
    expect(roomChat).toContain('setInterval(tick, ROOM_RECORDING_INTERVAL_MS)');
    expect(roomChat).not.toContain('useAudioRecorderState(recorder');
    expect(roomChat).toContain('reportUploadProgress');
    expect(roomChat).toContain('RichMessageText');
    expect(roomChat).toContain('React.memo(function RichMessageText');
  });

  it('keeps unchanged receipt arrays and message objects identical', () => {
    const messages = [
      { userId: 'me', createdAt: 100, delivered: true, read: true },
      { userId: 'friend', createdAt: 110, delivered: true, read: true },
    ];
    const next = applyRoomReceipts(messages, [
      { userId: 'me', deliveredAt: 200, readAt: 200 },
      { userId: 'friend', deliveredAt: 200, readAt: 200 },
    ]);
    expect(next).toBe(messages);
    expect(next[0]).toBe(messages[0]);
    expect(next[1]).toBe(messages[1]);
  });

  it('virtualizes long coach history and the app icon picker', () => {
    const coach = read('client/screens/AiChatScreen.tsx');
    const icons = read('client/AppIconPicker.tsx');
    expect(coach).toContain('data={signedIn ? displayedMessageItems : []}');
    expect(coach).toContain("initialNumToRender={Platform.OS === 'android' ? 6 : 12}");
    expect(coach).toContain("maxToRenderPerBatch={Platform.OS === 'android' ? 4 : 8}");
    expect(coach).toContain("windowSize={Platform.OS === 'android' ? 3 : 5}");
    expect(coach).toContain("updateCellsBatchingPeriod={Platform.OS === 'android' ? 32 : 16}");
    // Android clipping broke list rendering, so clipping stays off.
    expect(coach).toContain('removeClippedSubviews={false}');
    expect(coach).not.toContain("removeClippedSubviews={Platform.OS === 'android'}");
    expect(icons).toContain('<FlatList');
    expect(icons).toContain('initialNumToRender={8}');
  });

  it('coalesces room cache writes and batches notification receipts', () => {
    const roomCache = read('src/lib/roomCache.ts');
    const bridge = read('client/ChatNotificationBridge.tsx');
    expect(roomCache).toContain('800');
    expect(roomCache).toContain('pendingRoomsSave');
    expect(bridge).toContain('queueRoomDelivered(event.roomId, event.message.createdAt, event.message.seq)');
    expect(bridge).not.toContain('markRoomDelivered(event.roomId');
  });

  it('keeps voice audio conversion exact for large chunks', () => {
    const bytes = new Uint8Array(40000);
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = index % 251;
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });

  it('respects reduced motion for the companion sprite', () => {
    const avatar = read('client/PixelAvatar.tsx');
    expect(avatar).toContain('useReducedMotion');
    expect(avatar).toContain('animated && breathing && !reducedMotion');
  });
});
