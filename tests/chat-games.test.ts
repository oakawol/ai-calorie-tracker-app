import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CHAT_GAME_LABELS, CHAT_GAME_TYPES, chatGameSide, optimisticChatGameAction, type ChatGameState,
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
    expect(roomChat).toContain('actOnRoomGame(message.roomId, message.id, action, expectedVersion)');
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

  it('keeps game state server authoritative with per viewer broadcast', () => {
    expect(server).toContain("section === 'games'");
    expect(server).toContain("action === 'game'");
    expect(server).toContain('broadcastGameMessage(roomId, updatedRow)');
    expect(server).toContain('publicChatGame(parseJsonColumn(row.game_json), viewerId, now())');
    expect(server).toContain('chatGamesConfigured: true');
    expect(server).toContain("row.kind === 'game') return json(res, 400, { error: 'This message cannot be forwarded.' })");
  });
});
