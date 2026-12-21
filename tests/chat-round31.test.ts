import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { firstChatLinkUrl, trimChatLinkTail } from '../shared/linkPreview';
import {
  extractFirstUrl, mentionedNames, parseRichTextSegments, trimChatUrlTail,
} from '../shared/roomChatLogic';
import { typingLabel } from '../shared/typingPresence';
import { voiceRecordingLabel } from '../shared/voiceRecordingPresence';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomMusic = readFileSync('server/calorie-api/room-music.mjs', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
const notifications = readFileSync('src/services/chatNotifications.ts', 'utf8');
const messageSwipe = readFileSync('client/MessageSwipe.tsx', 'utf8');

describe('round 31 finding 1 music late ended paused idle no op', () => {
  it('ended only advances while playing and manual next stays separate', () => {
    const control = roomMusic.slice(
      roomMusic.indexOf("if (type === 'next' || type === 'ended')"),
      roomMusic.indexOf("if (type === 'stop')"),
    );
    expect(control).toContain("type === 'ended' && (action?.queueId !== current.currentQueueId");
    expect(control).toContain("|| current.status !== 'playing')");
    expect(control).toContain('return { state: current, changed: false };');
    // Manual next is not blocked by the ended guard.
    expect(control).not.toContain("type === 'next' &&");
    // A no op control must not claim host on the server either.
    expect(server).toContain(
      "if (!state.hostUserId && type !== 'duration' && result.changed) result.state.hostUserId = user.id;",
    );
  });
});

describe('round 31 finding 2 draft delete and reply guards on send', () => {
  const send = screen.slice(
    screen.indexOf('const sendText = () => act(async () => {'),
    screen.indexOf('const startChatGame'),
  );

  it('saved draft is deleted only when it still holds the sent value', () => {
    const guarded = 'if (draftsByRoomRef.current.get(sentRoomId) === sentDraft) draftsByRoomRef.current.delete(sentRoomId);';
    // Secret, silent, and the shared edit and normal send tail.
    expect(send.split(guarded)).toHaveLength(4);
    expect(send.match(/draftsByRoomRef\.current\.delete\(sentRoomId\)/g)).toHaveLength(3);
    expect(send).toContain(
      'if (activeRoomRef.current === sentRoomId && draftRef.current === sentDraft) setDraft(\'\');',
    );
  });

  it('reply clear is guarded on secret silent and normal send', () => {
    const guardedReply = 'setReplyTo(current => current?.id === sentReplyToId ? null : current);';
    // Secret start and end, silent start and end, normal send.
    expect(send.split(guardedReply)).toHaveLength(6);
    expect(send).not.toContain('setReplyTo(null)');
  });

  it('secret and silent commands stay exact and edit is not a command', () => {
    expect(send).toContain('const secretCommand = editing ? null : secretChatCommand(draftRef.current);');
    expect(send).toContain('const silentCommand = editing ? null : silentChatCommand(draftRef.current);');
    expect(send).toContain('if (sentEditingId) {');
    expect(send).not.toContain('Platform.OS');
  });
});

describe('round 31 finding 3 balanced bracket link trimmer', () => {
  const cases: Array<[string, string]> = [
    ['(https://en.wikipedia.org/wiki/Indore_(city)).', 'https://en.wikipedia.org/wiki/Indore_(city)'],
    ['https://example.com/a_(b)', 'https://example.com/a_(b)'],
    ['(https://example.com/a).', 'https://example.com/a'],
    ['https://example.com/a).', 'https://example.com/a'],
    ['[https://example.com/a[1]]', 'https://example.com/a[1]'],
    ['https://example.com/a[1].', 'https://example.com/a[1]'],
    ['{https://example.com/a}', 'https://example.com/a'],
    ['https://example.com/a{x}', 'https://example.com/a{x}'],
    ['https://example.com/a,', 'https://example.com/a'],
    ['https://example.com/a...', 'https://example.com/a'],
  ];

  it('client extract and library trimmer agree on every case', () => {
    for (const [input, expected] of cases) {
      expect(extractFirstUrl(`dekho ${input} end`)).toBe(expected);
      const raw = input.match(/https?:\/\/[^\s<>"']+/i)![0];
      expect(trimChatUrlTail(raw)).toBe(expected);
      expect(trimChatLinkTail(raw)).toBe(expected);
    }
    expect(firstChatLinkUrl('dekho (https://en.wikipedia.org/wiki/Indore_(city)). end'))
      .toBe('https://en.wikipedia.org/wiki/Indore_(city)');
    expect(firstChatLinkUrl('dekho (https://example.com/a). end')).toBe('https://example.com/a');
  });

  it('rich text link segment keeps the balanced bracket and the tail text', () => {
    const text = '(see https://example.com/a_(b)). end';
    const segments = parseRichTextSegments(text, ['Aviral']);
    expect(segments.map(segment => segment.text).join('')).toBe(text);
    expect(segments.find(segment => segment.url)?.url).toBe('https://example.com/a_(b)');
  });
});

describe('round 31 finding 4 email mention client parity', () => {
  it('an email address or glued word never highlights a mention', () => {
    expect(mentionedNames('mail dost@Aviral.com and x@everyone', ['Aviral'])).toEqual([]);
    expect(mentionedNames('a.@Aviral _@Aviral 9@Aviral', ['Aviral'])).toEqual([]);
    const segments = parseRichTextSegments('mail dost@Aviral.com hi', ['Aviral']);
    expect(segments.some(segment => segment.mention)).toBe(false);
    expect(segments.map(segment => segment.text).join('')).toBe('mail dost@Aviral.com hi');
  });

  it('a real mention still highlights exactly as before', () => {
    expect(mentionedNames('hi @Aviral and (@everyone)', ['Aviral'])).toEqual(['aviral', 'everyone']);
    expect(mentionedNames('@Aviral hi', ['Aviral'])).toEqual(['aviral']);
  });
});

describe('round 31 finding 5 typing and recording count by user id', () => {
  const typer = (userId: string, displayName: string) => ({ userId, displayName, expiresAt: 9999 });

  it('two members with the same name are two typers', () => {
    expect(typingLabel([typer('u1', 'Sam'), typer('u2', 'Sam')])).toBe('Sam and Sam typing…');
    expect(typingLabel([typer('u1', 'Sam'), typer('u2', 'Sam'), typer('u3', 'Dost')]))
      .toBe('Sam, Sam and 1 other typing…');
    expect(typingLabel([typer('u1', 'Sam'), typer('u1', 'Sam')])).toBe('Sam typing…');
  });

  it('two members with the same name are two recorders', () => {
    expect(voiceRecordingLabel([typer('u1', 'Sam'), typer('u2', 'Sam')]))
      .toBe('Sam and Sam recording audio…');
    expect(voiceRecordingLabel([typer('u1', 'Sam'), typer('u2', 'Sam'), typer('u3', 'Dost')]))
      .toBe('Sam, Sam and 1 other recording audio…');
    expect(voiceRecordingLabel([typer('u1', 'Sam'), typer('u1', 'Sam')]))
      .toBe('Sam recording audio…');
  });
});

describe('round 31 unchanged swipe directions and secret chat', () => {
  it('finger right is reply and finger left is reactions, both platforms', () => {
    expect(messageSwipe).toContain('if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();');
    expect(messageSwipe).toContain('else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();');
  });

  it('secret banner payload stays exact', () => {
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
