import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chatToggleCommand } from '../shared/chatCommands';
import { selectChatMediaCacheWindow } from '../shared/chatMediaCacheLogic';
import {
  mentionQueryForDraft,
  mentionedNames,
  parseRichTextSegments,
  shouldFollowAppendedMessage,
  shouldSnapChatToEndOnLayoutChange,
} from '../shared/roomChatLogic';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('round42 toggle command captions', () => {
  it('classifies only exact secret and silent commands', () => {
    expect(chatToggleCommand('/secret')).toEqual({ kind: 'secret', value: true });
    expect(chatToggleCommand('  /UNSECRET ')).toEqual({ kind: 'secret', value: false });
    expect(chatToggleCommand('/silent on')).toEqual({ kind: 'silent', value: true });
    expect(chatToggleCommand('/silent off')).toEqual({ kind: 'silent', value: false });
    expect(chatToggleCommand('/unsilent')).toEqual({ kind: 'silent', value: false });
    expect(chatToggleCommand('/secret please')).toBeNull();
    expect(chatToggleCommand('hello /silent')).toBeNull();
    expect(chatToggleCommand('')).toBeNull();
  });

  it('runs commands from every caption path and camera text', () => {
    const gallery = screen.slice(
      screen.indexOf('const sendGalleryMedia'),
      screen.indexOf('const addMoreAlbumPhotos'),
    );
    const album = screen.slice(
      screen.indexOf('const sendAlbumDraft'),
      screen.indexOf('const removeQueuedEntryFiles'),
    );
    const documentSend = screen.slice(
      screen.indexOf('const sendDocument'),
      screen.indexOf('const wallpaperSessionCurrent'),
    );
    const camera = screen.slice(
      screen.indexOf('const sendCameraText'),
      screen.indexOf('const copyInviteCode'),
    );
    // One mixed pick runs the command once and the caption
    // rides on the first photo or video only.
    expect(gallery.match(/runChatToggleCommand\(roomId, caption, captured\)/g)).toHaveLength(1);
    expect(gallery).toContain('caption: first ? mediaCaption :');
    expect(gallery).toContain('text: first ? mediaCaption :');
    expect(album).toContain('runChatToggleCommand(roomId, mediaCaption, captured)');
    expect(album).toContain('text: index === 0 ? mediaCaption :');
    expect(documentSend).toContain('runChatToggleCommand(roomId, caption, captured)');
    expect(documentSend).toContain('caption: mediaCaption');
    expect(documentSend).toContain('text: mediaCaption');
    expect(camera).toContain('runChatToggleCommand(context.roomId, text, context)');
    expect(camera.match(/runChatToggleCommand\(context\.roomId, result\.caption, context\)/g)).toHaveLength(2);
    expect(camera).toContain('text: mediaCaption');
    expect(camera).toContain('caption: mediaCaption');
    expect(screen).not.toContain('text: result.caption');
    expect(screen).not.toContain('caption: result.caption');
  });
});

describe('round42 follow and snap while dragging', () => {
  const other = { id: 'a', userId: 'other' };
  const next = { id: 'b', userId: 'other' };
  const own = { id: 'c', userId: 'me' };

  it('follows only truly at the end and never while dragging', () => {
    expect(shouldFollowAppendedMessage([other], [other, next], 'me', true)).toBe(true);
    expect(shouldFollowAppendedMessage([other], [other, next], 'me', false)).toBe(false);
    expect(shouldFollowAppendedMessage([other], [other, next], 'me', true, true)).toBe(false);
    expect(shouldFollowAppendedMessage([other], [other, own], 'me', false)).toBe(true);
    expect(shouldFollowAppendedMessage([other], [other, own], 'me', false, true)).toBe(false);
  });

  it('snaps only truly at the end and never while dragging', () => {
    expect(shouldSnapChatToEndOnLayoutChange({
      atBottom: true, distanceBefore: 0, distanceAfter: 80,
    })).toBe(true);
    expect(shouldSnapChatToEndOnLayoutChange({
      atBottom: true, distanceBefore: 40, distanceAfter: 120,
    })).toBe(false);
    expect(shouldSnapChatToEndOnLayoutChange({
      atBottom: true, distanceBefore: 0, distanceAfter: 80, dragging: true,
    })).toBe(false);
  });

  it('wires dragging and truly end state into every follow scroll', () => {
    expect(screen).toContain('trulyAtEndRef.current || composerFollowRoomRef.current === activeRoomId, chatDraggingRef.current');
    expect(screen).toContain('dragging: chatDraggingRef.current');
    expect(screen).toContain('if (!ownLast && !trulyAtEndRef.current && composerFollowRoomRef.current !== activeRoomId) return;');
    expect(screen).toContain(') < CHAT_TRULY_AT_END_DISTANCE_PX;');
    expect(screen).toContain('atBottom: trulyAtEndRef.current && !chatDraggingRef.current');
  });
});

describe('round42 bare domain mentions', () => {
  it('skips member and everyone mentions inside bare domain links', () => {
    const names = ['Aviral', 'Sam'];
    for (const text of [
      'see example.com/@Aviral',
      'see www.example.com/@everyone',
      'see sub.example.co.in/path/@Sam?next=@everyone',
      'see example.com:8080/@Aviral',
      'see example.com?next=@everyone',
      'see example.com#@Aviral',
      '(example.com/@Aviral)',
      'see 203.0.113.9/@everyone',
    ]) {
      expect(mentionedNames(text, names), text).toEqual([]);
      expect(parseRichTextSegments(text, names).some(segment => segment.mention), text).toBe(false);
      expect(parseRichTextSegments(text, names).some(segment => segment.url), text).toBe(false);
    }
  });

  it('still mentions people outside the bare domain link', () => {
    expect(mentionedNames('example.com/@Sam hi @Aviral', ['Aviral', 'Sam'])).toEqual(['aviral']);
    expect(mentionedNames('example.com/path hi @everyone', ['Aviral'])).toEqual(['everyone']);
    expect(mentionedNames('mail dost@example.com @everyone', ['Aviral'])).toEqual(['everyone']);
    expect(mentionedNames('hi @Aviral', ['Aviral'])).toEqual(['aviral']);
  });

  it('keeps mention suggestions quiet inside bare domain links', () => {
    expect(mentionQueryForDraft('see example.com/@Av')).toBeNull();
    expect(mentionQueryForDraft('see example.com:8080/@Av')).toBeNull();
    expect(mentionQueryForDraft('see example.com?next=@Av')).toBeNull();
    expect(mentionQueryForDraft('see example.com hi @Av')).toBe('av');
  });
});

describe('round42 media cache sequence ties', () => {
  it('keeps the newest sequence when created times tie', () => {
    const messages = Array.from({ length: 12 }, (_, index) => ({
      id: `photo-${index + 1}`,
      kind: 'image',
      createdAt: 1000,
      seq: index + 1,
    }));
    expect(selectChatMediaCacheWindow(messages).map(message => message.id)).toEqual([
      'photo-12', 'photo-11', 'photo-10', 'photo-9', 'photo-8',
      'photo-7', 'photo-6', 'photo-5', 'photo-4', 'photo-3',
    ]);
  });

  it('uses sequence order for videos and the merged window', () => {
    const messages = [
      { id: 'video-old', kind: 'video', createdAt: 2000, seq: 4 },
      { id: 'photo-new', kind: 'image', createdAt: 1000, seq: 9 },
      { id: 'video-new', kind: 'video', createdAt: 1000, seq: 8 },
    ];
    expect(selectChatMediaCacheWindow(messages, 1).map(message => message.id)).toEqual([
      'photo-new', 'video-new',
    ]);
  });
});
