import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CHAT_GAME_LABELS, CHAT_GAME_TYPES, chatGameSide, isChatGameInviteExpired, optimisticChatGameAction, type ChatGameState,
} from '../shared/chatGames';

const card = readFileSync('client/ChatGameCard.tsx', 'utf8');
const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');

describe('chat games', () => {
  it('offers exactly the six approved games', () => {
    expect(CHAT_GAME_TYPES).toEqual([
      'tic-tac-toe', 'connect-four', 'rock-paper-scissors', 'dice', 'number-guess', 'memory-match',
    ]);
    expect(Object.values(CHAT_GAME_LABELS)).toEqual([
      'Tic Tac Toe', 'Connect Four', 'Rock Paper Scissors', 'Dice', 'Number Guess', 'Memory Match',
    ]);
  });

  it('resolves player sides and spectators', () => {
    const game = { hostId: 'a', guestId: 'b' } as ChatGameState;
    expect(chatGameSide(game, 'a')).toBe('host');
    expect(chatGameSide(game, 'b')).toBe('guest');
    expect(chatGameSide(game, 'c')).toBeNull();
  });

  it('renders invite accept decline boards score and rematch in chat', () => {
    for (const text of ['Accept', 'Decline', 'Cancel invite', 'Rematch', 'Accept rematch', 'Leave game', 'You are watching this game']) {
      expect(card).toContain(text);
    }
    for (const text of ['Square', 'Drop in column', 'Choose in secret', 'Roll dice', 'Your number guess', 'Face down card']) {
      expect(card).toContain(text);
    }
    expect(roomChat).toContain('<ChatGameCard');
    expect(roomChat).toContain('actOnRoomGame(roomId, message.id, action, expectedVersion)');
    expect(roomChat).toContain('optimisticChatGameAction(message.game, me, action)');
  });

  it('applies optimistic tic-tac-toe and connect-four moves locally', () => {
    const base: ChatGameState = {
      gameType: 'tic-tac-toe',
      status: 'active',
      version: 2,
      round: 1,
      hostId: 'a',
      hostName: 'Host',
      guestId: 'b',
      guestName: 'Guest',
      declinedBy: [],
      score: { host: 0, guest: 0, draws: 0 },
      winner: null,
      starter: 'host',
      rematchRequestedBy: null,
      createdAt: 1,
      expiresAt: 2,
      updatedAt: 1,
      board: { cells: Array(9).fill(null), turn: 'host', winLine: null },
    };

    const next = optimisticChatGameAction(base, 'a', { type: 'move', cell: 4 });
    expect(next?.board.cells?.[4]).toBe('host');
    expect(next?.board.turn).toBe('guest');
    expect(optimisticChatGameAction(base, 'b', { type: 'move', cell: 4 })).toBeNull();

    const winningBoard: ChatGameState = {
      ...base,
      board: { cells: ['host', 'host', null, 'guest', 'guest', null, null, null, null], turn: 'host', winLine: null },
    };
    const won = optimisticChatGameAction(winningBoard, 'a', { type: 'move', cell: 2 });
    expect(won?.status).toBe('finished');
    expect(won?.winner).toBe('host');
    expect(won?.board.winLine).toEqual([0, 1, 2]);
    expect(won?.score.host).toBe(1);
  });

  it('optimistic moves reject occupied, spectator, finished and non-move actions', () => {
    const base: ChatGameState = {
      gameType: 'tic-tac-toe', status: 'active', version: 2, round: 1,
      hostId: 'a', hostName: 'Host', guestId: 'b', guestName: 'Guest',
      declinedBy: [], score: { host: 0, guest: 0, draws: 0 }, winner: null,
      starter: 'host', rematchRequestedBy: null, createdAt: 1, expiresAt: 2, updatedAt: 1,
      board: { cells: ['guest', null, null, null, null, null, null, null, null], turn: 'host', winLine: null },
    };
    expect(optimisticChatGameAction(base, 'a', { type: 'move', cell: 0 })).toBeNull();
    expect(optimisticChatGameAction(base, 'c', { type: 'move', cell: 1 })).toBeNull();
    expect(optimisticChatGameAction(base, 'a', { type: 'leave' })).toBeNull();
    expect(optimisticChatGameAction({ ...base, status: 'finished' }, 'a', { type: 'move', cell: 1 })).toBeNull();
    expect(optimisticChatGameAction(base, 'a', { type: 'move', cell: 1.5 })).toBeNull();
    // Draw: last empty cell fills the board with no line.
    const drawBoard: ChatGameState = {
      ...base,
      board: {
        cells: ['host', 'guest', 'host', 'host', 'guest', 'guest', 'guest', 'host', null],
        turn: 'host', winLine: null,
      },
    };
    const drawn = optimisticChatGameAction(drawBoard, 'a', { type: 'move', cell: 8 });
    expect(drawn?.status).toBe('finished');
    expect(drawn?.winner).toBe('draw');
    expect(drawn?.score.draws).toBe(1);
    expect(drawn?.board.turn).toBeNull();
  });

  it('optimistic connect-four drops to the lowest free row and detects wins', () => {
    const cells = Array(42).fill(null) as ('host' | 'guest' | null)[];
    cells[5 * 7 + 0] = 'host';
    cells[5 * 7 + 1] = 'host';
    cells[5 * 7 + 2] = 'host';
    cells[5 * 7 + 3] = 'guest';
    cells[4 * 7 + 3] = 'guest';
    const base: ChatGameState = {
      gameType: 'connect-four', status: 'active', version: 3, round: 1,
      hostId: 'a', hostName: 'Host', guestId: 'b', guestName: 'Guest',
      declinedBy: [], score: { host: 0, guest: 0, draws: 0 }, winner: null,
      starter: 'host', rematchRequestedBy: null, createdAt: 1, expiresAt: 2, updatedAt: 1,
      board: { cells, turn: 'guest', winLine: null, lastColumn: 2 },
    };
    const dropped = optimisticChatGameAction(base, 'b', { type: 'move', column: 3 });
    expect(dropped?.board.cells?.[3 * 7 + 3]).toBe('guest');
    expect(dropped?.board.turn).toBe('host');
    expect(dropped?.board.lastColumn).toBe(3);
    expect(optimisticChatGameAction(base, 'a', { type: 'move', column: 3 })).toBeNull();
    expect(optimisticChatGameAction(base, 'b', { type: 'move', column: 7 })).toBeNull();
    // Full column is rejected.
    const fullCells = [...cells];
    for (let row = 0; row < 6; row += 1) fullCells[row * 7 + 6] = row % 2 ? 'host' : 'guest';
    expect(optimisticChatGameAction(
      { ...base, board: { ...base.board, cells: fullCells } }, 'b', { type: 'move', column: 6 },
    )).toBeNull();
  });

  it('expired invites are not offered for accept on the card', () => {
    const invite = { status: 'invited', expiresAt: 1000 } as ChatGameState;
    expect(isChatGameInviteExpired(invite, 1000)).toBe(false);
    expect(isChatGameInviteExpired(invite, 1001)).toBe(true);
    expect(isChatGameInviteExpired({ ...invite, status: 'active' }, 2000)).toBe(false);
    expect(card).toContain('isChatGameInviteExpired(game, now)');
  });

  it('card locks duplicate actions and keeps secrets and missed pairs correct', () => {
    // Pending lock covers optimistic moves where parent busy stays false.
    expect(card).toContain('pendingRef');
    expect(card).toContain('effectiveBusy');
    // Dice tie values hide once either player rolls again.
    expect(card).toContain('!board.rolled?.host && !board.rolled?.guest');
    // A missed memory pair stays tappable for the next player.
    expect(card).toContain('(board.flipped?.length ?? 0) < 2');
    // Duplicate number guesses are blocked before sending, and the typed
    // guess survives a failed move (cleared on guesses.length change).
    expect(card).toContain('Already guessed');
    expect(card).toContain('[game.round, guessCount, me]');
    expect(card).not.toContain("if (game.gameType === 'number-guess' && action.type === 'move') setGuess('')");
  });

  it('keeps game state server authoritative with per viewer broadcast', () => {
    expect(server).toContain("section === 'games'");
    expect(server).toContain("action === 'game'");
    expect(server).toContain("broadcastGameMessage(roomId, updatedRow, 'message_update', null, localNotice)");
    expect(server).toContain('publicChatGame(parseJsonColumn(row.game_json), viewerId, now())');
    expect(server).toContain('chatGamesConfigured: true');
    expect(server).toContain("row.kind === 'game') return json(res, 400, { error: 'This message cannot be forwarded.' })");
  });
});
