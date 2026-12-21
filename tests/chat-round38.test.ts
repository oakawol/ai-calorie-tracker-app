import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { firstChatLinkUrl } from '../shared/linkPreview';
import {
  mentionedNames,
  mentionQueryForDraft,
  parseRichTextSegments,
  replaceMentionQuery,
} from '../shared/roomChatLogic';
import { parseSaavnSongId } from '../shared/roomMusic';
import {
  notificationTapRoomId,
  notificationTapUrl,
  SECRET_NOTIFICATION_TEXT,
  secretNotificationData,
} from '../shared/secretChat';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
const notifications = readFileSync('src/services/chatNotifications.ts', 'utf8');

describe('round 38 dead link rich text eligibility', () => {
  it('a dead link stays plain and scanning continues', () => {
    expect(parseRichTextSegments(
      'dead https://. hi @Aviral see https://example.com/b',
      ['Aviral'],
    )).toEqual([
      { text: 'dead https://. hi ' },
      { text: '@Aviral', mention: true },
      { text: ' see ' },
      { text: 'https://example.com/b', url: 'https://example.com/b' },
    ]);
  });

  it('ineligible links never open and a later eligible link wins', () => {
    for (const dead of [
      'https://127.0.0.1/admin',
      'http://localhost/admin',
      'https://user:pass@example.com/a',
      'https://example.com:8443/a',
      'https://100.64.0.1/a',
      'https://[::ffff:7f00:1]/a',
      'https://192.168.1.1/a',
    ]) {
      const segments = parseRichTextSegments(`${dead} then https://example.org/b`, ['Aviral']);
      expect(segments.filter(segment => segment.url)).toEqual([
        { text: 'https://example.org/b', url: 'https://example.org/b' },
      ]);
      expect(segments[0]?.text).toContain(dead);
      expect(firstChatLinkUrl(`${dead} then https://example.org/b`))
        .toBe('https://example.org/b');
    }
  });

  it('a mention inside an ineligible link path stays plain', () => {
    const text = 'see https://127.0.0.1/@Aviral and @Aviral';
    expect(mentionedNames(text, ['Aviral'])).toEqual(['aviral']);
    expect(parseRichTextSegments(text, ['Aviral'])
      .filter(segment => segment.mention)).toHaveLength(1);
  });

  it('public lookalike hosts still link', () => {
    for (const url of ['https://fda.gov/news', 'https://10.example.com/x']) {
      expect(parseRichTextSegments(`see ${url}`, [])).toContainEqual({ text: url, url });
    }
  });
});

describe('round 38 mention suggestions after emoji and closing bracket', () => {
  it('emoji and closing brackets open suggestions like the highlight boundary', () => {
    for (const draft of ['🔥@av', ')@av', ']@av', '}@av', '(@av', 'hi/@av', 'hi @av']) {
      expect(mentionQueryForDraft(draft)).toBe('av');
    }
    expect(replaceMentionQuery('🔥@av', 'Aviral')).toBe('🔥@Aviral ');
    expect(replaceMentionQuery(')@av', 'Aviral')).toBe(')@Aviral ');
    expect(parseRichTextSegments('🔥@Aviral', ['Aviral']))
      .toContainEqual({ text: '@Aviral', mention: true });
    expect(parseRichTextSegments(')@Aviral', ['Aviral']))
      .toContainEqual({ text: '@Aviral', mention: true });
  });

  it('emails and link paths open no suggestions', () => {
    for (const draft of [
      'a@av',
      'mail a@b.com',
      'hi .@av',
      'see https://example.com/@av',
      'see www.example.com/@av',
      'see example.com/@av',
    ]) {
      expect(mentionQueryForDraft(draft)).toBeNull();
      expect(replaceMentionQuery(draft, 'Aviral')).toBe(draft);
    }
  });
});

describe('round 38 music pasted share text', () => {
  it('the first real JioSaavn link in share text wins', () => {
    expect(parseSaavnSongId(
      'Listen to Kesariya by Arijit Singh on JioSaavn https://www.jiosaavn.com/song/kesariya/5WXAlhc2?utm_source=share',
    )).toBe('5WXAlhc2');
    expect(parseSaavnSongId(
      'Check this song (https://www.jiosaavn.com/song/kesariya/5WXAlhc2).',
    )).toBe('5WXAlhc2');
    expect(parseSaavnSongId('Check www.jiosaavn.com/song/kesariya/5WXAlhc2 now'))
      .toBe('5WXAlhc2');
    expect(parseSaavnSongId(
      'https://www.jiosaavn.com/song/first/AbCd1234 https://www.jiosaavn.com/song/second/5WXAlhc2',
    )).toBe('AbCd1234');
  });

  it('lookalike hosts in share text never match', () => {
    expect(parseSaavnSongId(
      'Listen https://eviljiosaavn.com/song/x/AbCd1234 now',
    )).toBeNull();
    expect(parseSaavnSongId(
      'Listen https://fake-saavn.com/song/x/AbCd1234 now',
    )).toBeNull();
    expect(parseSaavnSongId(
      'https://eviljiosaavn.com/song/x/AbCd1234 https://www.jiosaavn.com/song/kesariya/5WXAlhc2',
    )).toBe('5WXAlhc2');
  });
});

describe('round 38 game move local banner fallback', () => {
  it('secret copy stays exact and taps Home only', () => {
    expect(SECRET_NOTIFICATION_TEXT).toBe('Check your steps.');
    expect(secretNotificationData()).toEqual({ url: '/', type: 'secret_steps', secret: true });
    expect(notificationTapUrl(secretNotificationData())).toBe('/');
    expect(notificationTapRoomId({ ...secretNotificationData(), roomId: 'secret-room' }))
      .toBeUndefined();
  });

  it('the bridge banners only the targeted game notice with room gates', () => {
    expect(bridge).toContain('event.gameNotice && !event.message.deleted');
    expect(bridge).toContain('notifyGameMove(');
    expect(bridge).toContain('{ muted: room.muted, secret: room.secret }');
  });

  it('the banner keeps muted secret open room and push gates with a stable id', () => {
    const game = notifications.slice(
      notifications.indexOf('export async function notifyGameMove'),
      notifications.indexOf('const STEP_COPY'),
    );
    expect(game).toContain('if (options?.muted || localBannerSuppressedByPush()) return;');
    expect(game).toContain('activeRoomId === roomId || isNtfyCompanionConnected()');
    expect(game).toContain('const seenKey = `${messageId}:${version}`;');
    expect(game).toContain('`oakawol-game-${messageId}-${version}`');
    expect(game).toContain('`oakawol-steps-${sha256(seenKey).slice(0, 24)}`');
    expect(game).toContain('title: secret ? SECRET_NOTIFICATION_TEXT');
    expect(game).toContain('body: secret ? SECRET_NOTIFICATION_TEXT');
    expect(game).toContain('secretNotificationData()');
    expect(game).toContain("channelId: secret ? 'oakawol-steps' : 'oakawol-chat'");
  });
});

describe('round 38 manual retry one album only', () => {
  it('only the named album parks clear', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    const entries = [
      { clientId: 'r38-a1', albumId: 'r38-album-one' },
      { clientId: 'r38-a2', albumId: 'r38-album-one' },
      { clientId: 'r38-b1', albumId: 'r38-album-two' },
      { clientId: 'r38-c1', albumId: undefined },
    ];
    for (const entry of entries) {
      queue.recordQueueEntryFailure(entry.clientId, 3, Date.now() + 60000);
    }
    expect(queue.clearQueueEntryRetriesForAlbum(entries, 'r38-album-one'))
      .toEqual(['r38-a1', 'r38-a2']);
    expect(queue.queueEntryRetry('r38-a1')).toBeNull();
    expect(queue.queueEntryRetry('r38-a2')).toBeNull();
    expect(queue.queueEntryRetry('r38-b1')?.failures).toBe(3);
    expect(queue.queueEntryRetry('r38-c1')?.failures).toBe(3);
  });

  it('the retry tap clears only its album failed state', () => {
    const flush = screen.slice(
      screen.indexOf('const flushQueue = useCallback'),
      screen.indexOf('const enqueueMessage = useCallback'),
    );
    expect(flush).toContain('clearQueueEntryRetriesForAlbum(queueRef.current, albumId)');
    expect(flush).toContain('next.delete(albumId);');
    expect(flush).not.toContain('clearAllQueueEntryRetries()');
    expect(flush).not.toContain('setUploadFailedAlbumIds(new Set())');
    expect(screen).toContain('void flushQueue(albumUpload.albumId)');
    expect(screen).not.toContain('flushQueue(true)');
  });
});

describe('round 38 typing lane removal while finger down', () => {
  it('removal waits for drag end and compensation still runs after', () => {
    const lane = screen.slice(
      screen.indexOf('function ChatPresenceLane'),
      screen.indexOf('function durationLabel'),
    );
    expect(lane).toContain('holdRemoval?: boolean;');
    expect(lane.indexOf('if (holdRemoval) return;'))
      .toBeLessThan(lane.indexOf('const timer = setTimeout'));
    expect(lane).toContain('}, [active, holdRemoval]);');
    expect(lane.indexOf('onRemovingRef.current?.(laneHeightRef.current);'))
      .toBeLessThan(lane.indexOf('setShown(false);'));
    expect(screen).toContain('holdRemoval={chatScrolling}');
    expect(screen).toContain('if (chatDraggingRef.current) return;');
    expect(screen).toContain('typingLaneRemovalCompensationPx(laneHeight, distanceBefore)');
  });
});
