import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractRoomLinks } from '../shared/chatProfile';
import { firstChatLinkUrl, trimChatLinkTail } from '../shared/linkPreview';
import {
  contiguousTailAfterGaps, updateHistoryGaps, type HistoryGap,
} from '../shared/roomCacheLogic';
import {
  extractFirstUrl, mentionNameMatchesQuery, mentionQueryForDraft,
  mentionedNames, parseRichTextSegments, replaceMentionQuery,
  trimChatUrlTail,
} from '../shared/roomChatLogic';
import {
  isMusicJoined, musicJoinedScopeFor, shouldClearMusicEndedSent,
} from '../shared/roomMusic';
import {
  SECRET_NOTIFICATION_TEXT, secretChatCommand,
} from '../shared/secretChat';
import { createTaskChain } from '../shared/taskChain';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const party = readFileSync('client/RoomMusicParty.tsx', 'utf8');
const notifications = readFileSync('src/services/chatNotifications.ts', 'utf8');
const deliveredTask = readFileSync('src/services/chatDeliveredTask.ts', 'utf8');

const msg = (id: string, seq: number) => ({
  id, roomId: 'r1', userId: 'u1', createdAt: seq, seq,
});
const msgs = (...seqs: number[]) => seqs.map(seq => msg(`m${seq}`, seq));

describe('round 32 finding 1 partial history gap split cache safe', () => {
  it('a partial fill moves the gap instead of clearing it', () => {
    const current = [...msgs(10, 11), ...msgs(90, 91)];
    const gaps: HistoryGap[] = [{
      afterId: 'm11', beforeId: 'm90',
      afterAt: 11, afterSeq: 11, beforeAt: 90, beforeSeq: 90,
    }];
    // Load older from the newer segment fills down to 70 only.
    const moved = updateHistoryGaps(gaps, current, msgs(70, 80, 89), {
      hasMoreBefore: true, hasMoreAfter: false, connectsAfterId: 'm90',
    });
    expect(moved).toEqual([expect.objectContaining({
      afterId: 'm11', beforeId: 'm70',
    })]);
    const splitList = [...msgs(10, 11, 70, 80, 89, 90, 91)];
    const tail = contiguousTailAfterGaps(splitList, moved);
    expect(tail.gapActive).toBe(true);
    expect(tail.messages.map(item => item.id))
      .toEqual(['m70', 'm80', 'm89', 'm90', 'm91']);
  });

  it('a disjoint page inside the gap splits it in two', () => {
    const current = [...msgs(10, 11), ...msgs(90, 91)];
    const gaps = updateHistoryGaps(
      [{ afterId: 'm11', beforeId: 'm90', afterAt: 11, afterSeq: 11, beforeAt: 90, beforeSeq: 90 }],
      current,
      msgs(50, 51),
      { hasMoreBefore: true, hasMoreAfter: true },
    );
    expect(gaps.map(gap => [gap.afterId, gap.beforeId])).toEqual([
      ['m11', 'm50'],
      ['m51', 'm90'],
    ]);
    const list = [...msgs(10, 11, 50, 51, 90, 91)];
    expect(contiguousTailAfterGaps(list, gaps).messages.map(item => item.id))
      .toEqual(['m90', 'm91']);
  });

  it('only an overlapping page proves the fill and clears the gap', () => {
    const current = [...msgs(10, 11), ...msgs(90, 91)];
    const gaps: HistoryGap[] = [{
      afterId: 'm11', beforeId: 'm90',
      afterAt: 11, afterSeq: 11, beforeAt: 90, beforeSeq: 90,
    }];
    expect(updateHistoryGaps(gaps, current, msgs(11, 50, 90), {
      hasMoreBefore: true, hasMoreAfter: true,
    })).toEqual([]);
    // Deleting a boundary row does not clear it either.
    const withoutBoundary = msgs(10, 50, 91);
    const tail = contiguousTailAfterGaps(withoutBoundary, gaps);
    expect(tail.gapActive).toBe(true);
    expect(tail.messages.map(item => item.id)).toEqual(['m91']);
  });

  it('a fresh page disjoint from the cache records the split', () => {
    const gaps = updateHistoryGaps([], msgs(10, 11), msgs(90, 91), {
      hasMoreBefore: true, hasMoreAfter: false,
    });
    expect(gaps).toEqual([expect.objectContaining({
      afterId: 'm11', beforeId: 'm90',
    })]);
    // Sequence neighbours are adjacent, not a gap.
    expect(updateHistoryGaps([], msgs(88, 89), msgs(90, 91), {
      hasMoreBefore: true, hasMoreAfter: false,
    })).toEqual([]);
    // Every merge path records gaps and the cache saves the tail.
    expect(screen).toContain('const openGaps = recordHistoryGaps(room.id, cachedMessages, result.messages, {');
    expect(screen).toContain('recordHistoryGaps(roomId, messagesRef.current, result.messages, {');
    expect(screen).toContain('connectsAfterId: first.id,');
    expect(screen).toContain('const tail = contiguousTailAfterGaps(merged.messages, openGaps);');
    expect(screen).not.toContain('if (!tail.gapActive && gaps.length) historyGapsRef.current = null;');
  });
});

describe('round 32 finding 2 push register logout serialize', () => {
  it('jobs land in call order and a failure never blocks the lane', async () => {
    const chain = createTaskChain();
    const order: string[] = [];
    const slow = chain.enqueue(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
      order.push('register');
    });
    const failed = chain.enqueue(async () => {
      order.push('failed');
      throw new Error('nope');
    });
    const logout = chain.enqueue(async () => { order.push('logout'); });
    await slow;
    await expect(failed).rejects.toThrow('nope');
    await logout;
    expect(order).toEqual(['register', 'failed', 'logout']);
  });

  it('register and unregister share one chain with call time capture', () => {
    expect(notifications).toContain('const pushRegistrationChain = createTaskChain();');
    expect(notifications).toContain('const job = pushRegistrationChain.enqueue(async () => {');
    expect(notifications).toContain('return pushRegistrationChain.enqueue(async () => {');
    // Logout captures its session before queueing, never the
    // next account session when the job finally runs.
    const unregister = notifications.slice(
      notifications.indexOf('export function unregisterChatNotifications'),
      notifications.indexOf('// Runs inside the 401 path'),
    );
    expect(unregister.indexOf('const sessionPromise = knownSession'))
      .toBeLessThan(unregister.indexOf('pushRegistrationChain.enqueue'));
    expect(unregister).toContain('await clearPendingDeliveredAcks(session);');
  });
});

describe('round 32 finding 3 music joined scope invite host session', () => {
  const scope = musicJoinedScopeFor({
    roomId: 'r1', hostUserId: 'host-a',
    invite: { id: 'invite-a', hostUserId: 'host-a' },
  });
  const joined = (patch: object = {}) => isMusicJoined({
    me: 'me', roomId: 'r1', hostUserId: 'host-a', inviteId: 'invite-a',
    inviteHostUserId: 'host-a', inviteAccepted: false,
    joinedScope: scope, ...patch,
  });

  it('the same session stays joined across songs', () => {
    expect(joined()).toBe(true);
    // Invite leaves the payload on the next song, same host.
    expect(joined({ inviteId: null, inviteHostUserId: null })).toBe(true);
    expect(joined({ inviteAccepted: true, joinedScope: null })).toBe(true);
    expect(joined({ hostUserId: 'me', joinedScope: null })).toBe(true);
  });

  it('a new host or invite session never auto plays', () => {
    expect(joined({
      hostUserId: 'host-b', inviteId: 'invite-b', inviteHostUserId: 'host-b',
    })).toBe(false);
    expect(joined({ hostUserId: 'host-b', inviteId: null, inviteHostUserId: null }))
      .toBe(false);
    expect(joined({ roomId: 'r2' })).toBe(false);
    // Room owner alone is not a join.
    expect(isMusicJoined({
      me: 'owner', roomId: 'r1', hostUserId: 'host-a', inviteId: null,
      inviteHostUserId: null, inviteAccepted: false, joinedScope: null,
    })).toBe(false);
  });

  it('party scopes every join and clears it when the session ends', () => {
    expect(party).toContain('setJoinedScope(musicJoinedScopeFor(updated))');
    expect(party).toContain('setJoinedScope(musicJoinedScopeFor(res.music))');
    expect(party).toContain('setJoinedScope(musicJoinedScopeFor(music))');
    expect(party).toContain("previous.status !== 'idle' && previous.currentQueueId");
    expect(party).not.toContain('joinedOpen');
  });
});

describe('round 32 finding 4 music endedSent clear resume', () => {
  it('pause stop seek back and resume clear, a sitting finish does not', () => {
    const base = {
      status: 'playing' as const, didJustFinish: false,
      playing: false, positionMs: 179000, durationMs: 180000,
    };
    expect(shouldClearMusicEndedSent({ ...base, status: 'paused' })).toBe(true);
    expect(shouldClearMusicEndedSent({ ...base, status: 'idle' })).toBe(true);
    expect(shouldClearMusicEndedSent({ ...base, playing: true })).toBe(true);
    expect(shouldClearMusicEndedSent({ ...base, positionMs: 60000 })).toBe(true);
    expect(shouldClearMusicEndedSent({ ...base, didJustFinish: true })).toBe(false);
    expect(shouldClearMusicEndedSent(base)).toBe(false);
    expect(party).toContain('shouldClearMusicEndedSent({');
    expect(party).toContain("endedSentRef.current = '';");
  });
});

describe('round 32 finding 5 delivered ack storage chain account scope', () => {
  it('storage is serialized, session scoped and legacy entries drop', () => {
    expect(deliveredTask).toContain("const PENDING_DELIVERED_KEY = '@oakawol/pending-delivered-acks/v2';");
    expect(deliveredTask).toContain('const deliveredStorageChain = createTaskChain();');
    expect(deliveredTask).toContain('const deliveredFlushChain = createTaskChain();');
    expect(deliveredTask).toContain('return sha256(session).slice(0, 32);');
    expect(deliveredTask).toContain('LEGACY_PENDING_DELIVERED_KEY');
    // No session, no queued ack for the next account to flush.
    expect(deliveredTask).toContain('if (!session) return false;');
    expect(deliveredTask).toContain('await queuePendingDelivered(ack.roomId, ack.createdAt, ack.seq, session);');
    // Flush only ever sends its own session entries.
    expect(deliveredTask).toContain('const mine = pending[scope] ?? {};');
    expect(deliveredTask).not.toContain("const PENDING_DELIVERED_KEY = '@oakawol/pending-delivered-acks/v1';");
  });
});

describe('round 32 finding 6 mention unicode index punctuation names', () => {
  it('folding length changes never shift the sliced name', () => {
    const segments = parseRichTextSegments('İyi @İrem ve @Aviral geldi', ['İrem', 'Aviral']);
    expect(segments.filter(segment => segment.mention).map(segment => segment.text))
      .toEqual(['@İrem', '@Aviral']);
    expect(segments.map(segment => segment.text).join(''))
      .toBe('İyi @İrem ve @Aviral geldi');
    expect(mentionedNames('@STRASSE und @Straße', ['Straße']))
      .toEqual(['strasse']);
  });

  it('punctuation names match whole and short names stay out of glued words', () => {
    const names = ['Mary', 'Mary-Jane', "O'Brien", 'Dr. Aviral', 'Aviral'];
    expect(mentionedNames('@Mary-Jane hi', names)).toEqual(['mary-jane']);
    expect(mentionedNames('@Mary-JaneX hi', names)).toEqual([]);
    expect(mentionedNames("@O'Brien hi", names)).toEqual(["o'brien"]);
    expect(mentionedNames('@Dr. Aviral hi', names)).toEqual(['dr. aviral']);
    expect(mentionedNames("@Aviral's phone", names)).toEqual(['aviral']);
    expect(mentionedNames('@Aviral-ji hi', names)).toEqual([]);
    expect(mentionedNames('mail dost@Mary-Jane.com', names)).toEqual([]);
  });

  it('Hindi marks and punctuation names type, match and replace whole', () => {
    expect(mentionQueryForDraft('hi @किर')).toBe('किर');
    expect(mentionQueryForDraft('hi @Mary-')).toBe('mary-');
    expect(mentionQueryForDraft('(@Dr. A')).toBe('dr. a');
    expect(mentionQueryForDraft("hi @O'")).toBe("o'");
    expect(mentionQueryForDraft('mail a@b.com')).toBeNull();
    expect(mentionNameMatchesQuery('Mary-Jane', 'mary-')).toBe(true);
    expect(mentionNameMatchesQuery('किरण', 'किर')).toBe(true);
    expect(replaceMentionQuery('hi @Mary-', 'Mary-Jane')).toBe('hi @Mary-Jane ');
    expect(replaceMentionQuery('hi @किर', 'किरण')).toBe('hi @किरण ');
    expect(screen).toContain('replaceMentionQuery(current, memberDisplayName(member))');
    expect(screen).toContain('mentionNameMatchesQuery(memberDisplayName(member), mentionQuery)');
  });
});

describe('round 32 finding 7 room links balanced trimmer', () => {
  const cases: [string, string][] = [
    ['https://en.wikipedia.org/wiki/Indore_(city)', 'https://en.wikipedia.org/wiki/Indore_(city)'],
    ['(https://en.wikipedia.org/wiki/Indore_(city)).', 'https://en.wikipedia.org/wiki/Indore_(city)'],
    ['[https://example.com/a[1]]', 'https://example.com/a[1]'],
    ['https://example.com/a{x}', 'https://example.com/a{x}'],
    ['**https://example.com/a**', 'https://example.com/a'],
    ['https://example.com/a।', 'https://example.com/a'],
    ['https://example.com/a…', 'https://example.com/a'],
    ['https://example.com/a(', 'https://example.com/a'],
    ['https://example.com/a)', 'https://example.com/a'],
  ];

  it('rich text, preview and room library agree on every case', () => {
    for (const [input, expected] of cases) {
      expect(extractFirstUrl(`dekho ${input} end`)).toBe(expected);
      const raw = input.match(/https?:\/\/[^\s<>"']+/i)![0];
      expect(trimChatUrlTail(raw)).toBe(expected);
      expect(trimChatLinkTail(raw)).toBe(expected);
      expect(extractRoomLinks(`dekho ${input} end`)).toEqual([expected]);
    }
    expect(firstChatLinkUrl('dekho (https://en.wikipedia.org/wiki/Indore_(city)). end'))
      .toBe('https://en.wikipedia.org/wiki/Indore_(city)');
    // The library dedupes after trimming, like the message link.
    expect(extractRoomLinks('(https://example.com/a). https://example.com/a'))
      .toEqual(['https://example.com/a']);
  });
});

describe('round 32 secret exact and Android ditto, no visual change', () => {
  it('secret commands and notification text stay exact', () => {
    expect(secretChatCommand('/secret')).toBe(true);
    expect(secretChatCommand('/unsecret')).toBe(false);
    expect(secretChatCommand('/secret please')).toBeNull();
    expect(SECRET_NOTIFICATION_TEXT).toBe('Check your steps.');
    expect(screen).toContain('const secretCommand = editing ? null : secretChatCommand(draftRef.current);');
  });

  it('the shared logic carries no platform branch', () => {
    for (const source of [party, notifications, deliveredTask]) {
      expect(source).not.toContain("Platform.OS === 'android' ? 'secret'");
    }
    // Joined scope, gap, mention and link rules live in shared
    // code, so Android and iOS run the exact same logic.
    expect(party).toContain("from '../shared/roomMusic'");
    expect(screen).toContain("from '../../shared/roomCacheLogic'");
    expect(screen).toContain("from '../../shared/roomChatLogic'");
  });
});
