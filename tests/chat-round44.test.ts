import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chatToggleBlockedByQueue, chatToggleCommand } from '../shared/chatCommands';
import { memberDisplayName } from '../shared/chatProfile';
import {
  foldMentionText,
  mentionSuggestionName,
  mentionSuggestionNameIsUnique,
  uniqueMentionNames,
} from '../shared/roomChatLogic';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

const hoisted = vi.hoisted(() => {
  const storage = {
    map: new Map<string, string>(),
    getItem: vi.fn(async (key: string) => storage.map.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { storage.map.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { storage.map.delete(key); }),
    multiRemove: vi.fn(async (keys: string[]) => { keys.forEach(key => storage.map.delete(key)); }),
  };
  return { storage };
});

vi.mock('@react-native-async-storage/async-storage', () => ({ default: hoisted.storage }));

beforeEach(() => {
  vi.resetModules();
  hoisted.storage.map.clear();
  vi.clearAllMocks();
});

describe('round44 full image reply command', () => {
  it('runs the toggle first and clears the reply with no enqueue', () => {
    const reply = screen.slice(
      screen.indexOf('const sendFullImageReply'),
      screen.indexOf('const saveFullImage'),
    );
    const toggleAt = reply.indexOf('await runChatToggleCommand(roomId, text, captured)');
    const enqueueAt = reply.indexOf('await enqueueMessage({');
    expect(toggleAt).toBeGreaterThanOrEqual(0);
    expect(toggleAt).toBeLessThan(enqueueAt);
    const toggleBranch = reply.slice(toggleAt, enqueueAt);
    expect(toggleBranch).toContain("clearSubmittedDraft(false);");
    expect(reply).toContain("fullImageReplyRevisionRef.current === revision");
    expect(toggleBranch).toContain('return;');
    expect(reply).not.toContain('closeFullImage');
    expect(reply).not.toContain('setFullImage(null)');
  });
});

describe('round44 toggle waits for a copying album', () => {
  it('exports pending reservation room ids until release', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    const album = queue.reserveQueueOrder('room1');
    const other = queue.reserveQueueOrder('room2');
    expect(queue.pendingQueueOrderReservationRoomIds()).toEqual(['room1', 'room2']);
    const secret = chatToggleCommand('/secret')!;
    expect(chatToggleBlockedByQueue(secret, false, queue.pendingQueueOrderReservationRoomIds(), 'room1')).toBe(true);
    expect(chatToggleBlockedByQueue(secret, false, queue.pendingQueueOrderReservationRoomIds(), 'room3')).toBe(false);
    expect(chatToggleBlockedByQueue(secret, true, queue.pendingQueueOrderReservationRoomIds(), 'room1')).toBe(false);
    album.release();
    expect(queue.pendingQueueOrderReservationRoomIds()).toEqual(['room2']);
    expect(chatToggleBlockedByQueue(secret, false, queue.pendingQueueOrderReservationRoomIds(), 'room1')).toBe(false);
    other.release();
    expect(queue.pendingQueueOrderReservationRoomIds()).toEqual([]);
  });

  it('feeds reservations into the queued room guard', () => {
    const runner = screen.slice(
      screen.indexOf('const runChatToggleCommand'),
      screen.indexOf('const sendText'),
    );
    expect(runner).toContain('...pendingQueueOrderReservationRoomIds(),');
    expect(runner.indexOf('pendingQueueOrderReservationRoomIds()'))
      .toBeLessThan(runner.indexOf('chatToggleBlockedByQueue(command, previous, queuedRoomIds, roomId)'));
  });
});

describe('round44 mention suggestions compute unique names once', () => {
  const members = [
    { userId: 'a', displayName: 'Aviral', nickname: 'Sam' },
    { userId: 'b', displayName: 'Sam' },
    { userId: 'c', displayName: 'Jo', nickname: 'Bhai' },
    { userId: 'd', displayName: 'Jo' },
    { userId: 'e', displayName: 'Everyone' },
    { userId: 'f', displayName: 'Straße', nickname: 'Dost' },
  ];

  it('keeps the same suggestion name with the passed set', () => {
    const folded = new Set(uniqueMentionNames(members).map(name => foldMentionText(name)));
    for (const member of members) {
      expect(mentionSuggestionName(members, member, folded), member.userId)
        .toBe(mentionSuggestionName(members, member));
    }
    expect(mentionSuggestionName(members, members[0]!, folded)).toBe('Aviral');
    expect(mentionSuggestionName(members, members[1]!, folded)).toBeNull();
    expect(mentionSuggestionName(members, members[2]!, folded)).toBe('Bhai');
    expect(mentionSuggestionName(members, members[5]!, folded)).toBe('Dost');
    expect(mentionSuggestionNameIsUnique(members, 'STRASSE', folded)).toBe(true);
    expect(mentionSuggestionNameIsUnique(members, 'Sam', folded)).toBe(false);
    expect(mentionSuggestionNameIsUnique(members, 'Everyone', folded)).toBe(false);
  });

  it('passes one folded set into every member scan', () => {
    expect(screen.match(/uniqueMentionNames\(activeRoom\.members\)/g)).toHaveLength(1);
    expect(screen).toContain('new Set(memberNames.map(name => foldMentionText(name)))');
    const suggestions = screen.slice(
      screen.indexOf('const mentionSuggestions'),
      screen.indexOf('const openFullImageRef'),
    );
    expect(suggestions).toContain('mentionSuggestionName(activeRoom.members, member, foldedUniqueMentionNames)');
    expect(suggestions).not.toContain('uniqueMentionNames(');
    expect(suggestions).toContain('[activeRoom, foldedUniqueMentionNames, me, mentionQuery]');
  });
});

describe('round44 game card roster name signature', () => {
  it('changes for a shared nickname outside the unique names', () => {
    const before = [
      { userId: 'a', displayName: 'Aviral', nickname: 'Sam' },
      { userId: 'b', displayName: 'Rohit', nickname: 'Sam' },
    ];
    const after = [
      { userId: 'a', displayName: 'Aviral', nickname: 'SAM' },
      { userId: 'b', displayName: 'Rohit', nickname: 'Sam' },
    ];
    const signature = (members: typeof before) => JSON.stringify(
      members.map(member => [member.userId, memberDisplayName(member)]),
    );
    expect(uniqueMentionNames(after)).toEqual(uniqueMentionNames(before));
    expect(signature(after)).not.toBe(signature(before));
  });

  it('scopes the signature to game rows only', () => {
    expect(screen).toContain('const gameRosterNameKey = useMemo(');
    expect(screen).toContain('JSON.stringify((activeRoom?.members ?? []).map(member => [member.userId, memberDisplayName(member)]))');
    expect(screen).toContain('prev.gameNamesKey === next.gameNamesKey');
    expect(screen).toContain("gameNamesKey={(item.kind === 'message' || item.kind === 'album') && item.message.kind === 'game' ? gameRosterNameKey : ''}");
    const contextLine = screen.split('\n').find(line => line.includes('const chatRowContextKey')) ?? '';
    expect(contextLine).not.toContain('gameRosterNameKey');
  });
});
