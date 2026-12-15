import { describe, expect, it } from 'vitest';
import {
  extractFirstUrl, formatFileSize, isAllowedRoomDocument, isHdRoomImage,
  applyRoomReceipts, mentionedNames, mergeRoomMessageReceiptState, normalizeWaveform, parseQueuedRoomEntries, parseRichTextSegments, roomTickState,
} from '../shared/roomChatLogic';

describe('room chat whatsapp parity logic', () => {
  it('maps tick states from queued to delivered to read', () => {
    expect(roomTickState({ queued: true, delivered: true, read: true })).toBe('queued');
    expect(roomTickState({ delivered: false, read: false })).toBe('sent');
    expect(roomTickState({ delivered: true, read: false })).toBe('delivered');
    expect(roomTickState({ delivered: true, read: true })).toBe('read');
  });

  it('keeps offline and server accepted messages single until every recipient device receives them', () => {
    const messages = [
      { userId: 'me', createdAt: 100, queued: true, delivered: true, read: true },
      { userId: 'me', createdAt: 100, delivered: false, read: false },
    ];
    const oneReceived = applyRoomReceipts(messages, [
      { userId: 'me', deliveredAt: 100, readAt: 100 },
      { userId: 'friend', deliveredAt: 0, readAt: 0 },
      { userId: 'other', deliveredAt: 100, readAt: 0 },
    ]);
    expect(oneReceived.map(message => roomTickState(message))).toEqual(['queued', 'sent']);
    const allReceived = applyRoomReceipts(messages, [
      { userId: 'me', deliveredAt: 100, readAt: 100 },
      { userId: 'friend', deliveredAt: 100, readAt: 0 },
      { userId: 'other', deliveredAt: 100, readAt: 0 },
    ]);
    expect(allReceived.map(message => roomTickState(message))).toEqual(['queued', 'delivered']);
    const allRead = applyRoomReceipts(messages, [
      { userId: 'me', deliveredAt: 100, readAt: 100 },
      { userId: 'friend', deliveredAt: 100, readAt: 100 },
      { userId: 'other', deliveredAt: 100, readAt: 100 },
    ]);
    expect(allRead.map(message => roomTickState(message))).toEqual(['queued', 'read']);
  });

  it('never lets a stale send response erase delivered or read ticks', () => {
    const delivered = { id: 'm1', queued: false, delivered: true, read: false };
    const stale = { id: 'm1', queued: false, delivered: false, read: false };
    expect(roomTickState(mergeRoomMessageReceiptState(delivered, stale))).toBe('delivered');
    const read = { id: 'm1', queued: false, delivered: true, read: true };
    expect(roomTickState(mergeRoomMessageReceiptState(read, stale))).toBe('read');
    const withLateJoiner = applyRoomReceipts(
      [{ userId: 'me', createdAt: 100, delivered: true, read: false }],
      [
        { userId: 'me', deliveredAt: 100, readAt: 100, joinedAt: 1 },
        { userId: 'friend', deliveredAt: 100, readAt: 0, joinedAt: 1 },
        { userId: 'late', deliveredAt: 0, readAt: 0, joinedAt: 200 },
      ],
    );
    expect(roomTickState(withLateJoiner[0]!)).toBe('delivered');
  });

  it('marks original and large images as HD only', () => {
    expect(isHdRoomImage({ original: true, width: 800, height: 600 })).toBe(true);
    expect(isHdRoomImage({ width: 2400, height: 1600, bytes: 900000 })).toBe(true);
    expect(isHdRoomImage({ width: 900, height: 700, bytes: 300000 })).toBe(false);
  });

  it('highlights mentions with spaces and links together', () => {
    const segments = parseRichTextSegments('Hi @Gym Dost dekho https://example.com/a.', ['Gym Dost', 'Aviral']);
    expect(segments.some(segment => segment.mention && segment.text === '@Gym Dost')).toBe(true);
    expect(segments.some(segment => segment.url === 'https://example.com/a')).toBe(true);
    expect(mentionedNames('@everyone aur @Aviral', ['Aviral'])).toEqual(['everyone', 'aviral']);
    expect(extractFirstUrl('koi link nahi')).toBeNull();
  });

  it('normalizes waveform samples into fixed bars', () => {
    const bars = normalizeWaveform([0.1, 0.9, 0.2, 0.5], 8);
    expect(bars).toHaveLength(8);
    expect(Math.max(...bars)).toBeGreaterThan(0.8);
    expect(normalizeWaveform([], 4)).toEqual([0.18, 0.18, 0.18, 0.18]);
  });

  it('allows safe documents within limit and blocks risky files', () => {
    expect(isAllowedRoomDocument('diet plan.pdf', 1024)).toBe(true);
    expect(isAllowedRoomDocument('notes.docx', 25 * 1024 * 1024)).toBe(true);
    expect(isAllowedRoomDocument('big.pdf', 25 * 1024 * 1024 + 1)).toBe(false);
    expect(isAllowedRoomDocument('run.exe', 1024)).toBe(false);
    expect(isAllowedRoomDocument('page.html', 1024)).toBe(false);
    expect(formatFileSize(1536)).toBe('2 KB');
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2.0 MB');
  });

  it('parses persisted offline queue and drops bad or duplicate rows', () => {
    const raw = JSON.stringify([
      { clientId: 'a', roomId: 'r1', kind: 'text', text: 'hello', createdAt: 2, attempts: 1 },
      { clientId: 'a', roomId: 'r1', kind: 'text', text: 'dup', createdAt: 3 },
      { clientId: 'b', roomId: 'r1', kind: 'voice', text: '', fileUri: 'file:///v.m4a', createdAt: 1 },
      { nope: true },
    ]);
    const entries = parseQueuedRoomEntries(raw);
    expect(entries.map(entry => entry.clientId)).toEqual(['b', 'a']);
    expect(parseQueuedRoomEntries('not json')).toEqual([]);
  });
});
