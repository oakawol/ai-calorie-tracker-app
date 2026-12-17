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
