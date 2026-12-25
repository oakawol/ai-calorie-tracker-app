import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { firstChatLinkUrl, loadingChatLinkPreview } from '../shared/linkPreview';
import { mergeMissingMessages } from '../shared/roomCacheLogic';
import { replaceMentionQuery } from '../shared/roomChatLogic';
import { parseSaavnSongId } from '../shared/roomMusic';
import {
  hiddenSecretRevealTapState,
  initialSecretRevealTapState,
  nextSecretRevealTap,
  notificationTapRoomId,
  notificationTapUrl,
  SECRET_NOTIFICATION_TEXT,
  SECRET_REVEAL_GRACE_MS,
  secretNotificationData,
} from '../shared/secretChat';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const party = readFileSync('client/RoomMusicParty.tsx', 'utf8');
const roomChatLib = readFileSync('src/lib/roomChat.ts', 'utf8');

describe('round 37 secret picker background guard recheck', () => {
  it('secret exact rule stays: steps text, Home tap, 3 taps, further keep, 10 minute grace, close hides', () => {
    expect(SECRET_NOTIFICATION_TEXT).toBe('Check your steps.');
    expect(secretNotificationData()).toEqual({ url: '/', type: 'secret_steps', secret: true });
    expect(notificationTapUrl(secretNotificationData())).toBe('/');
    expect(notificationTapRoomId({ ...secretNotificationData(), roomId: 'secret-room' }))
      .toBeUndefined();
    let state = initialSecretRevealTapState();
    state = nextSecretRevealTap(state, 1000);
    state = nextSecretRevealTap(state, 1200);
    expect(state.revealed).toBe(false);
    state = nextSecretRevealTap(state, 1400);
    expect(state.revealed).toBe(true);
    // Further taps keep it showing, never toggle it off.
    state = nextSecretRevealTap(state, 1600);
    state = nextSecretRevealTap(state, 9000);
    expect(state.revealed).toBe(true);
    expect(SECRET_REVEAL_GRACE_MS).toBe(10 * 60 * 1000);
    expect(hiddenSecretRevealTapState().revealed).toBe(false);
    expect(screen).toContain("if (state === 'background' && !isSystemPickerActive()) hideSecretReveal();");
  });

  it('every system picker rechecks the secret guard on return', () => {
    expect(screen).toContain('const secretPickerStillOpen = useCallback((roomId: string, wasSecret: boolean)');
    expect(screen).toContain('activeRoomRef.current === roomId && secretActiveRoomRef.current');
    // Gallery, album draft, add more, document and wallpaper
    // pickers all recheck before sending or applying. Legacy icon picker removed.
    expect(screen.match(/secretPickerStillOpen\(/g)?.length).toBeGreaterThanOrEqual(6);
    expect(screen.match(/const wasSecret = activeRoom\.secret === true;/g)?.length).toBe(2);
    expect(screen).toContain('wasSecret: activeRoom.secret === true, key: roomWallpaperKey');
    expect(screen).toContain('secretPickerStillOpen(session.roomId, session.wasSecret)');
    expect(screen).toContain('if (!wallpaperSessionCurrent(session)) return;');
    expect(screen).not.toContain('const pickRoomIconPhoto');
    expect(screen).toContain('secretPickerStillOpen(albumDraft.roomId, draftRoomSecret)');
    // The recheck sits before the album draft can reopen.
    const gallery = screen.slice(
      screen.indexOf('const sendGalleryMedia'),
      screen.indexOf('const addMoreAlbumPhotos'),
    );
    expect(gallery.indexOf('secretPickerStillOpen(roomId, wasSecret)'))
      .toBeLessThan(gallery.indexOf('setAlbumDraft({'));
  });
});

describe('round 37 headless queue file leak sweep', () => {
  it('every terminal headless path sweeps entry and deferred files', () => {
    const flush = roomChatLib.slice(roomChatLib.indexOf('function removeHeadlessQueueFiles'));
    expect(flush).toContain('void removeQueuedFile(entry.fileUri);');
    expect(flush).toContain('void removeQueuedFile(entry.lensOverlayUri);');
    expect(flush).toContain('takeDeferredQueueFileCleanup(entry.clientId)');
    // Pre send cancelled, cancelled in flight failed, poison
    // dropped, cancelled landed and done; additionally sweep
    // pre-send cancellation and three account deletion exits.
    expect(flush.match(/removeHeadlessQueueFiles\(entry\);/g)?.length).toBe(9);
    for (const kind of ["'cancelled'", "'dropped'", "'done'"]) {
      const removal = flush.indexOf(`removeRoomQueueEntries(ownerId, [entry.clientId], ${kind})`);
      expect(removal).toBeGreaterThanOrEqual(0);
      expect(flush.indexOf('removeHeadlessQueueFiles(entry);', removal))
        .toBeGreaterThan(removal);
    }
  });
});

describe('round 37 game card per message busy', () => {
  it('one busy game never greys or blocks another game card', () => {
    expect(screen).toContain('const [gameBusyIds, setGameBusyIds] = useState<ReadonlySet<string>>(new Set());');
    expect(screen).toContain('busy={gameBusyIds.has(message.id)}');
    expect(screen).not.toContain('busy={gameBusyIds.has(message.id) || busy}');
    expect(screen).toContain('gameBusyIds.has(item.message.id)');
    expect(screen).not.toContain('gameBusyId !== null');
    expect(screen).not.toContain('if (!message.game || gameBusyId');
    expect(screen).toContain('if (!message.game || message.deleted || gameInFlightRef.current.has(message.id)) return;');
    // Settling one game clears only its own busy mark.
    expect(screen).toContain('next.delete(message.id);');
  });
});

describe('round 37 load older around reaction preview snapshot', () => {
  type Row = {
    id: string; roomId: string; userId: string; createdAt: number; seq: number;
    kind: string; text: string; deleted?: boolean;
    reactions?: { emoji: string; userId: string }[];
    linkPreview?: { status: string; url: string; host: string; title?: string };
  };
  const base: Row = {
    id: 'm1', roomId: 'r1', userId: 'u1', createdAt: 1000, seq: 1,
    kind: 'text', text: 'https://example.com/a',
  };

  it('a reaction or preview landing mid fetch survives the stale page', () => {
    const atFetchStart = [{ ...base, reactions: [], linkPreview: undefined }];
    const current = [{
      ...base,
      reactions: [{ emoji: '🔥', userId: 'u2' }],
      linkPreview: { status: 'ready', url: 'https://example.com/a', host: 'example.com', title: 'A' },
    }];
    const stalePage = [
      { ...base, reactions: [], linkPreview: undefined },
      { ...base, id: 'm0', createdAt: 500, seq: 0, text: 'older' },
    ];
    const merged = mergeMissingMessages(current, stalePage, atFetchStart);
    expect(merged.map(message => message.id)).toEqual(['m0', 'm1']);
    expect(merged[1]).toBe(current[0]);
    expect(merged[1]?.reactions).toHaveLength(1);
    expect(merged[1]?.linkPreview?.title).toBe('A');
  });

  it('unchanged rows still take the fresher fetched copy, hidden rows stay gone', () => {
    const atFetchStart = [{ ...base }, { ...base, id: 'm2', createdAt: 2000, seq: 2 }];
    const current = [atFetchStart[0]!];
    const page = [
      { ...base, deleted: true, text: '' },
      { ...base, id: 'm2', createdAt: 2000, seq: 2 },
    ];
    const merged = mergeMissingMessages(current, page, atFetchStart);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.deleted).toBe(true);
  });

  it('load older and every around fetch capture the snapshot first', () => {
    expect(screen.match(/const atFetchStart = messagesRef\.current;/g)?.length).toBeGreaterThanOrEqual(4);
    expect(screen).toContain('mergeMissingMessages(current, incoming, atFetchStart)');
    expect(screen.match(/applyAroundMessages\(roomId, result, atFetchStart\)/g)?.length).toBe(3);
  });
});

describe('round 37 mention dollar name', () => {
  it('dollar patterns in a name land literally in the draft', () => {
    expect(replaceMentionQuery('hi @A$', 'A$&B')).toBe('hi @A$&B ');
    expect(replaceMentionQuery('hi @$$', '$$Boss')).toBe('hi @$$Boss ');
    expect(replaceMentionQuery("hi @A$'", "A$'B")).toBe("hi @A$'B ");
    expect(replaceMentionQuery('hi @A$1', 'A$1B')).toBe('hi @A$1B ');
    expect(replaceMentionQuery('hi @Mary-', 'Mary-Jane')).toBe('hi @Mary-Jane ');
  });
});

describe('round 37 client private IP mapped CGNAT', () => {
  it('CGNAT and IPv4 mapped hosts earn no preview card', () => {
    for (const url of [
      'https://100.64.0.1/a',
      'https://100.127.255.254/a',
      'https://[::ffff:100.64.0.1]/a',
      'https://[::ffff:6440:1]/a',
      'https://[::ffff:127.0.0.1]/a',
      'https://[::ffff:8.8.8.8]/a',
    ]) {
      expect(firstChatLinkUrl(`see ${url}`)).toBeNull();
      expect(loadingChatLinkPreview(`see ${url}`)).toBeUndefined();
    }
  });

  it('public neighbours and lookalike names still preview', () => {
    expect(firstChatLinkUrl('see https://100.63.0.1/a')).toBe('https://100.63.0.1/a');
    expect(firstChatLinkUrl('see https://100.128.0.1/a')).toBe('https://100.128.0.1/a');
    expect(firstChatLinkUrl('see https://100.example.com/a')).toBe('https://100.example.com/a');
    // An ineligible first link does not block a public second one.
    expect(firstChatLinkUrl('https://100.64.0.1/a then https://example.com/b'))
      .toBe('https://example.com/b');
  });
});

describe('round 37 music uppercase saavn paste', () => {
  it('a shouting pasted link parses and takes the add path', () => {
    expect(parseSaavnSongId('HTTPS://WWW.JIOSAAVN.COM/song/kesariya/5WXAlhc2'))
      .toBe('5WXAlhc2');
    expect(parseSaavnSongId('WWW.SAAVN.COM/song/track/AbCdEf12')).toBe('AbCdEf12');
    expect(party).toContain("q.toLowerCase().includes('saavn.com')");
    expect(party).not.toContain("q.includes('saavn.com')");
  });
});
