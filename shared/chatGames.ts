export type ChatGameType =
  | 'tic-tac-toe'
  | 'connect-four'
  | 'rock-paper-scissors'
  | 'dice'
  | 'number-guess'
  | 'memory-match';

export type ChatGameSide = 'host' | 'guest';
export type ChatGameStatus = 'invited' | 'active' | 'finished' | 'declined' | 'expired' | 'abandoned';

export interface ChatGameBoard {
  cells?: Array<ChatGameSide | null>;
  winLine?: number[] | null;
  lastColumn?: number | null;
  turn?: ChatGameSide | null;
  chosen?: { host: boolean; guest: boolean };
  myChoice?: 'rock' | 'paper' | 'scissors' | null;
  lastReveal?: { host: string; guest: string } | null;
  rolled?: { host: boolean; guest: boolean };
  lastRolls?: { host: number; guest: number } | null;
  target?: number;
  guesses?: Array<{ side: ChatGameSide; value: number; hint: 'higher' | 'lower' | 'correct' }>;
  deck?: Array<string | null>;
  matched?: boolean[];
  flipped?: number[];
  pairs?: { host: number; guest: number };
}

export interface ChatGameState {
  gameType: ChatGameType;
  status: ChatGameStatus;
  version: number;
  round: number;
  hostId: string;
  hostName: string;
  guestId: string | null;
  guestName: string | null;
  declinedBy: string[];
  score: { host: number; guest: number; draws: number };
  winner: ChatGameSide | 'draw' | null;
  starter: ChatGameSide;
  rematchRequestedBy: ChatGameSide | null;
  leftBy?: ChatGameSide;
  createdAt: number;
  expiresAt: number;
  updatedAt: number;
  board: ChatGameBoard;
}

export type ChatGameAction =
  | { type: 'accept' | 'decline' | 'cancel' | 'leave' | 'rematch' }
  | { type: 'move'; cell?: number; column?: number; card?: number; value?: number; choice?: 'rock' | 'paper' | 'scissors' };

export const CHAT_GAME_LABELS: Record<ChatGameType, string> = {
  'tic-tac-toe': 'Tic Tac Toe',
  'connect-four': 'Connect Four',
  'rock-paper-scissors': 'Rock Paper Scissors',
  dice: 'Dice',
  'number-guess': 'Number Guess',
  'memory-match': 'Memory Match',
};

export const CHAT_GAME_HINTS: Record<ChatGameType, string> = {
  'tic-tac-toe': 'Three in a line wins',
  'connect-four': 'Drop discs. Four in a line wins',
  'rock-paper-scissors': 'Secret choice. Reveal together',
  dice: 'Both roll. Higher number wins',
  'number-guess': 'Guess the number from 1 to 100',
  'memory-match': 'Flip two cards. Match the pairs',
};

export const CHAT_GAME_TYPES: ChatGameType[] = [
  'tic-tac-toe',
  'connect-four',
  'rock-paper-scissors',
  'dice',
  'number-guess',
  'memory-match',
];

export function chatGameSide(game: ChatGameState, userId: string): ChatGameSide | null {
  if (userId === game.hostId) return 'host';
  if (userId === game.guestId) return 'guest';
  return null;
}

// A cached or socket-delayed invite can outlive its expiry on the phone.
// The server still decides, but the card must not offer Accept for an
// invite whose deadline has already passed locally.
export function isChatGameInviteExpired(game: ChatGameState, now: number): boolean {
  return game.status === 'invited' && game.expiresAt > 0 && now > game.expiresAt;
}

// A game HTTP answer or error snapshot may only replace the card
// when it is at least as new as the state already on screen. A
// socket update that landed while the request was in flight can
// carry a higher version, and the stale HTTP copy must not
// overwrite it.
export function shouldApplyGameHttpUpdate(
  currentVersion: number | null | undefined,
  incomingVersion: number | null | undefined,
): boolean {
  if (typeof incomingVersion !== 'number') return false;
  if (typeof currentVersion !== 'number') return true;
  return incomingVersion >= currentVersion;
}

// An optimistic rollback may only restore the pre move game while
// the card still shows that exact optimistic object. If a socket
// update replaced it during the request, rolling back would erase
// the newer server state.
export function shouldRollbackGameAction<T>(
  currentGame: T | null | undefined,
  optimisticGame: T | null | undefined,
): boolean {
  return !!optimisticGame && currentGame === optimisticGame;
}

const TTT_LINES: ReadonlyArray<readonly [number, number, number]> = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

function connectFourWinLine(cells: Array<ChatGameSide | null>, row: number, col: number, side: ChatGameSide): number[] | null {
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]] as const) {
    const line: Array<[number, number]> = [[row, col]];
    for (const sign of [1, -1] as const) {
      let r = row + dr * sign;
      let c = col + dc * sign;
      while (r >= 0 && r < 6 && c >= 0 && c < 7 && cells[r * 7 + c] === side) {
        line.push([r, c]);
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (line.length >= 4) return line.slice(0, 4).map(([r, c]) => r * 7 + c);
  }
  return null;
}

export function optimisticChatGameAction(
  game: ChatGameState,
  userId: string,
  action: ChatGameAction,
): ChatGameState | null {
  if (game.status !== 'active' || action.type !== 'move') return null;
  const side = chatGameSide(game, userId);
  if (!side || game.board.turn !== side) return null;
  const other: ChatGameSide = side === 'host' ? 'guest' : 'host';

  if (game.gameType === 'tic-tac-toe') {
    const cell = action.cell;
    const cells = game.board.cells;
    if (typeof cell !== 'number' || !Number.isInteger(cell) || cell < 0 || cell > 8 || !cells || cells.length !== 9 || cells[cell]) {
      return null;
    }
    const nextCells = [...cells];
    nextCells[cell] = side;
    const winLine = TTT_LINES.find(([a, b, c]) => nextCells[a] === side && nextCells[b] === side && nextCells[c] === side);
    if (winLine) {
      return {
        ...game,
        status: 'finished',
        winner: side,
        score: { ...game.score, [side]: game.score[side] + 1 },
        board: { ...game.board, cells: nextCells, winLine: [...winLine], turn: null },
      };
    }
    if (nextCells.every(Boolean)) {
      return {
        ...game,
        status: 'finished',
        winner: 'draw',
        score: { ...game.score, draws: game.score.draws + 1 },
        board: { ...game.board, cells: nextCells, winLine: null, turn: null },
      };
    }
    return {
      ...game,
      board: { ...game.board, cells: nextCells, turn: other },
    };
  }

  if (game.gameType === 'connect-four') {
    const column = action.column;
    const cells = game.board.cells;
    if (typeof column !== 'number' || !Number.isInteger(column) || column < 0 || column > 6 || !cells || cells.length !== 42) {
      return null;
    }
    let row = -1;
    for (let r = 5; r >= 0; r -= 1) {
      if (!cells[r * 7 + column]) { row = r; break; }
    }
    if (row < 0) return null;
    const nextCells = [...cells];
    nextCells[row * 7 + column] = side;
    const winLine = connectFourWinLine(nextCells, row, column, side);
    if (winLine) {
      return {
        ...game,
        status: 'finished',
        winner: side,
        score: { ...game.score, [side]: game.score[side] + 1 },
        board: { ...game.board, cells: nextCells, winLine, lastColumn: column, turn: null },
      };
    }
    if (nextCells.every(Boolean)) {
      return {
        ...game,
        status: 'finished',
        winner: 'draw',
        score: { ...game.score, draws: game.score.draws + 1 },
        board: { ...game.board, cells: nextCells, winLine: null, lastColumn: column, turn: null },
      };
    }
    return {
      ...game,
      board: { ...game.board, cells: nextCells, lastColumn: column, turn: other },
    };
  }

  return null;
}
