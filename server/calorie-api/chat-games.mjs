// Server authoritative chat games. The phone only sends an action and
// the version it saw. Every rule, random value and score lives here so
// a modified client cannot fake a move, a winner or a secret value.
import crypto from 'node:crypto';

export const CHAT_GAME_TYPES = ['tic-tac-toe', 'connect-four', 'rock-paper-scissors', 'dice', 'number-guess', 'memory-match'];
export const CHAT_GAME_LABELS = {
  'tic-tac-toe': 'Tic Tac Toe',
  'connect-four': 'Connect Four',
  'rock-paper-scissors': 'Rock Paper Scissors',
  dice: 'Dice',
  'number-guess': 'Number Guess',
  'memory-match': 'Memory Match',
};
export const CHAT_GAME_INVITE_MS = 24 * 60 * 60 * 1000;

export class ChatGameError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const fail = (message, status) => { throw new ChatGameError(message, status); };
const randInt = (min, max) => crypto.randomInt(min, max + 1);
// Crafted moves must carry exact types. Number() coercion turned
// a string, boolean, null or one element array into a board
// position, so a modified client could move with values the
// real client never sends and the version check accepted a
// string version too.
const strictInt = value => (
  typeof value === 'number' && Number.isInteger(value) ? value : null
);
const MEMORY_FACES = ['🍎', '🍌', '🍇', '🍓', '🥭', '🍍'];

function shuffled(values) {
  const next = [...values];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = randInt(0, i);
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

function freshBoard(gameType, starter) {
  switch (gameType) {
    case 'tic-tac-toe':
      return { cells: Array(9).fill(null), turn: starter, winLine: null };
    case 'connect-four':
      return { cells: Array(42).fill(null), turn: starter, winLine: null, lastColumn: null };
    case 'rock-paper-scissors':
      return { choices: { host: null, guest: null }, lastReveal: null, turn: null };
    case 'dice':
      return { rolls: { host: null, guest: null }, lastRolls: null, turn: null };
    case 'number-guess':
      return { target: randInt(1, 100), guesses: [], turn: starter };
    case 'memory-match':
      return {
        deck: shuffled([...MEMORY_FACES, ...MEMORY_FACES]),
        matched: Array(12).fill(false),
        flipped: [],
        pairs: { host: 0, guest: 0 },
        turn: starter,
      };
    default:
      return fail('That game is not available.');
  }
}

export function createChatGame({ gameType, hostId, hostName, at }) {
  if (!CHAT_GAME_TYPES.includes(gameType)) fail('That game is not available.');
  return {
    gameType,
    status: 'invited',
    version: 1,
    round: 1,
    hostId,
    hostName: String(hostName || 'Friend').slice(0, 60),
    guestId: null,
    guestName: null,
    declinedBy: [],
    score: { host: 0, guest: 0, draws: 0 },
    winner: null,
    starter: 'host',
    rematchRequestedBy: null,
    createdAt: at,
    expiresAt: at + CHAT_GAME_INVITE_MS,
    updatedAt: at,
    board: freshBoard(gameType, 'host'),
  };
}

const sideOf = (game, userId) => (userId === game.hostId ? 'host' : userId === game.guestId ? 'guest' : null);
const otherSide = side => (side === 'host' ? 'guest' : 'host');

function finishRound(game, winner) {
  game.status = 'finished';
  game.winner = winner;
  if (winner === 'draw') game.score.draws += 1;
  else if (winner) game.score[winner] += 1;
  game.rematchRequestedBy = null;
}

function requireActive(game, userId) {
  if (game.status !== 'active') fail('This game is not active.', 409);
  const side = sideOf(game, userId);
  if (!side) fail('Only the two players can move in this game.', 403);
  return side;
}

function requireTurn(game, side) {
  if (game.board.turn !== side) fail('It is not your turn yet.', 409);
}

const TTT_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

function moveTicTacToe(game, side, action) {
  requireTurn(game, side);
  const cell = strictInt(action.cell);
  if (cell === null || cell < 0 || cell > 8) fail('Choose a square on the board.');
  if (game.board.cells[cell]) fail('That square is already taken.', 409);
  game.board.cells[cell] = side;
  const line = TTT_LINES.find(([a, b, c]) => game.board.cells[a] === side && game.board.cells[b] === side && game.board.cells[c] === side);
  if (line) { game.board.winLine = line; game.board.turn = null; finishRound(game, side); return; }
  if (game.board.cells.every(Boolean)) { game.board.turn = null; finishRound(game, 'draw'); return; }
  game.board.turn = otherSide(side);
}

function connectFourLine(cells, row, col, side) {
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const line = [[row, col]];
    for (const sign of [1, -1]) {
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

function moveConnectFour(game, side, action) {
  requireTurn(game, side);
  const column = strictInt(action.column);
  if (column === null || column < 0 || column > 6) fail('Choose a column on the board.');
  let row = -1;
  for (let r = 5; r >= 0; r -= 1) {
    if (!game.board.cells[r * 7 + column]) { row = r; break; }
  }
  if (row < 0) fail('That column is full.', 409);
  game.board.cells[row * 7 + column] = side;
  game.board.lastColumn = column;
  const line = connectFourLine(game.board.cells, row, column, side);
  if (line) { game.board.winLine = line; game.board.turn = null; finishRound(game, side); return; }
  if (game.board.cells.every(Boolean)) { game.board.turn = null; finishRound(game, 'draw'); return; }
  game.board.turn = otherSide(side);
}

// A plain object lookup answers truthy for inherited names
// like __proto__, constructor and toString, so a crafted choice
// with one of those names was locked in as a real move. A Map
// only answers for the three choices that exist.
const RPS_BEATS = new Map([
  ['rock', 'scissors'],
  ['paper', 'rock'],
  ['scissors', 'paper'],
]);

function moveRockPaperScissors(game, side, action) {
  const choice = typeof action.choice === 'string' ? action.choice : '';
  if (!RPS_BEATS.has(choice)) fail('Choose rock, paper or scissors.');
  if (game.board.choices[side]) fail('Your choice is already locked in.', 409);
  game.board.choices[side] = choice;
  const { host, guest } = game.board.choices;
  if (!host || !guest) return;
  game.board.lastReveal = { host, guest };
  game.board.choices = { host: null, guest: null };
  if (host === guest) return;
  finishRound(game, RPS_BEATS.get(host) === guest ? 'host' : 'guest');
}

function moveDice(game, side) {
  if (game.board.rolls[side] !== null) fail('You already rolled. Wait for the other player.', 409);
  game.board.rolls[side] = randInt(1, 6);
  const { host, guest } = game.board.rolls;
  if (host === null || guest === null) return;
  game.board.lastRolls = { host, guest };
  game.board.rolls = { host: null, guest: null };
  if (host === guest) return;
  finishRound(game, host > guest ? 'host' : 'guest');
}

function moveNumberGuess(game, side, action) {
  requireTurn(game, side);
  const value = strictInt(action.value);
  if (value === null || value < 1 || value > 100) fail('Guess a whole number from 1 to 100.');
  if (game.board.guesses.some(guess => guess.value === value)) fail('That number was already guessed.', 409);
  const hint = value === game.board.target ? 'correct' : value < game.board.target ? 'higher' : 'lower';
  game.board.guesses.push({ side, value, hint });
  if (hint === 'correct') { game.board.turn = null; finishRound(game, side); return; }
  game.board.turn = otherSide(side);
}

function moveMemoryMatch(game, side, action) {
  requireTurn(game, side);
  const card = strictInt(action.card);
  if (card === null || card < 0 || card > 11) fail('Choose a card on the board.');
  const board = game.board;
  // A missed pair stays face up so both players can see it. The next
  // player first flip turns that pair back down, then reveals a card.
  if (board.flipped.length === 2) board.flipped = [];
  if (board.matched[card]) fail('That pair is already matched.', 409);
  if (board.flipped.includes(card)) fail('That card is already face up.', 409);
  board.flipped.push(card);
  if (board.flipped.length < 2) return;
  const [first, second] = board.flipped;
  if (board.deck[first] === board.deck[second]) {
    board.matched[first] = true;
    board.matched[second] = true;
    board.pairs[side] += 1;
    board.flipped = [];
    if (board.matched.every(Boolean)) {
      board.turn = null;
      finishRound(game, board.pairs.host === board.pairs.guest ? 'draw' : board.pairs.host > board.pairs.guest ? 'host' : 'guest');
    }
    return;
  }
  board.turn = otherSide(side);
}

const MOVES = new Map([
  ['tic-tac-toe', moveTicTacToe],
  ['connect-four', moveConnectFour],
  ['rock-paper-scissors', moveRockPaperScissors],
  ['dice', moveDice],
  ['number-guess', moveNumberGuess],
  ['memory-match', moveMemoryMatch],
]);

// Applies one action to a stored game and returns the next state.
// memberIds is the current room roster, used so one group decline does
// not cancel an invite that other members can still accept.
export function applyChatGameAction(stored, { userId, userName, action, at, memberIds = [] }) {
  if (!stored || !CHAT_GAME_TYPES.includes(stored.gameType)) fail('This game could not be read.', 409);
  const game = structuredClone(stored);
  const type = typeof action?.type === 'string' ? action.type : '';
  if (strictInt(action?.expectedVersion) !== game.version) {
    fail('The game just updated. Look at the board and try again.', 409);
  }
  if (game.status === 'invited' && at > game.expiresAt && type !== 'cancel') {
    game.status = 'expired';
    game.version += 1;
    game.updatedAt = at;
    const error = new ChatGameError('This game invite has expired.', 409);
    error.game = game;
    throw error;
  }
  switch (type) {
    case 'accept': {
      if (game.status !== 'invited') fail('This invite is no longer open.', 409);
      if (userId === game.hostId) fail('You sent this invite. Another player must accept it.', 403);
      if (game.declinedBy.includes(userId)) fail('You declined this invite.', 409);
      game.guestId = userId;
      game.guestName = String(userName || 'Friend').slice(0, 60);
      game.status = 'active';
      break;
    }
    case 'decline': {
      if (game.status !== 'invited') fail('This invite is no longer open.', 409);
      if (userId === game.hostId) fail('Cancel your own invite instead.', 403);
      if (!game.declinedBy.includes(userId)) game.declinedBy.push(userId);
      const others = memberIds.filter(id => id !== game.hostId);
      if (!others.length || others.every(id => game.declinedBy.includes(id))) game.status = 'declined';
      break;
    }
    case 'cancel': {
      if (userId !== game.hostId) fail('Only the player who sent the invite can cancel it.', 403);
      if (game.status !== 'invited') fail('This invite is no longer open.', 409);
      game.status = 'declined';
      game.cancelled = true;
      break;
    }
    case 'move': {
      const side = requireActive(game, userId);
      MOVES.get(game.gameType)(game, side, action);
      break;
    }
    case 'leave': {
      const side = requireActive(game, userId);
      game.status = 'abandoned';
      game.winner = null;
      game.board.turn = null;
      game.leftBy = side;
      break;
    }
    case 'rematch': {
      if (game.status !== 'finished') fail('Finish this round before a rematch.', 409);
      const side = sideOf(game, userId);
      if (!side) fail('Only the two players can start a rematch.', 403);
      // The opponent may have left the room after the round
      // finished. A rematch request then waited forever on a
      // person who can never accept it.
      const opponentId = side === 'host' ? game.guestId : game.hostId;
      if (memberIds.length && opponentId && !memberIds.includes(opponentId)) {
        fail('The other player left this room. Start a fresh invite instead.', 409);
      }
      delete game.leftBy;
      if (!game.rematchRequestedBy) {
        game.rematchRequestedBy = side;
        break;
      }
      if (game.rematchRequestedBy === side) fail('Waiting for the other player to accept the rematch.', 409);
      game.round += 1;
      game.starter = otherSide(game.starter);
      game.status = 'active';
      game.winner = null;
      game.rematchRequestedBy = null;
      game.board = freshBoard(game.gameType, game.starter);
      break;
    }
    default:
      fail('That game action is not valid.');
  }
  game.version += 1;
  game.updatedAt = at;
  return game;
}

export function abandonChatGameForUser(stored, userId, at, memberIds = []) {
  if (!stored || !CHAT_GAME_TYPES.includes(stored.gameType) || !userId) return null;
  const game = structuredClone(stored);
  const side = sideOf(game, userId);
  let changed = false;
  if (game.status === 'invited') {
    if (userId === game.hostId) {
      game.status = 'declined';
      game.cancelled = true;
      changed = true;
    } else if (!game.declinedBy.includes(userId)) {
      game.declinedBy.push(userId);
      const others = memberIds.filter(id => id && id !== game.hostId && id !== userId);
      if (!others.length || others.every(id => game.declinedBy.includes(id))) game.status = 'declined';
      changed = true;
    }
  } else if (game.status === 'active' && side) {
    game.status = 'abandoned';
    game.winner = null;
    game.rematchRequestedBy = null;
    game.leftBy = side;
    if (game.board) game.board.turn = null;
    changed = true;
  } else if (game.status === 'finished' && side) {
    // The result stands, but who left is recorded and any
    // pending rematch request clears, so the remaining player
    // is not left waiting on someone outside the room.
    if (game.rematchRequestedBy || game.leftBy !== side) changed = true;
    game.rematchRequestedBy = null;
    game.leftBy = side;
  }
  if (!changed) return null;
  game.version += 1;
  game.updatedAt = at;
  return game;
}

// What one viewer may see. Secrets never leave the server: the number
// target stays hidden until the round ends, rock paper scissors shows
// only that a choice is locked plus your own choice, and face down
// memory cards carry no face value at all.
export function publicChatGame(stored, viewerId, at = Date.now()) {
  if (!stored || !CHAT_GAME_TYPES.includes(stored.gameType)) return null;
  const game = structuredClone(stored);
  if (game.status === 'invited' && at > game.expiresAt) game.status = 'expired';
  const board = game.board || {};
  if (game.gameType === 'number-guess' && game.status !== 'finished') delete board.target;
  if (game.gameType === 'rock-paper-scissors' && board.choices) {
    const mine = sideOf(game, viewerId);
    board.chosen = { host: Boolean(board.choices.host), guest: Boolean(board.choices.guest) };
    board.myChoice = mine ? board.choices[mine] : null;
    delete board.choices;
  }
  if (game.gameType === 'dice' && board.rolls) {
    board.rolled = { host: board.rolls.host !== null, guest: board.rolls.guest !== null };
    delete board.rolls;
  }
  if (game.gameType === 'memory-match' && Array.isArray(board.deck)) {
    board.deck = board.deck.map((face, index) => (board.matched?.[index] || board.flipped?.includes(index) ? face : null));
  }
  return game;
}

export function chatGameText(game) {
  const label = Object.hasOwn(CHAT_GAME_LABELS, game.gameType) ? CHAT_GAME_LABELS[game.gameType] : 'Game';
  if (game.status === 'invited') return `🎮 ${label} invite`;
  if (game.status === 'active') return `🎮 ${label} in play`;
  if (game.status === 'finished') {
    if (game.winner === 'draw') return `🎮 ${label} ended in a draw`;
    const name = game.winner === 'host' ? game.hostName : game.guestName;
    return `🎮 ${label} won by ${name || 'a player'}`;
  }
  if (game.status === 'declined') return `🎮 ${label} invite declined`;
  if (game.status === 'expired') return `🎮 ${label} invite expired`;
  return `🎮 ${label} ended`;
}

// Who should get a push for this change, and what it says. Invite push
// rides the normal new message push, so it is not repeated here.
export function chatGameNotice(before, after, actorId) {
  const label = Object.hasOwn(CHAT_GAME_LABELS, after.gameType) ? CHAT_GAME_LABELS[after.gameType] : 'Game';
  const opponentId = actorId === after.hostId ? after.guestId : after.hostId;
  if (before.status === 'invited' && after.status === 'active') {
    return { userIds: [after.hostId], text: `${after.guestName} accepted your ${label} invite` };
  }
  if (after.status === 'finished' && before.status !== 'finished') {
    const text = after.winner === 'draw'
      ? `${label} ended in a draw`
      : `${after.winner === 'host' ? after.hostName : after.guestName} won ${label}`;
    return { userIds: [after.hostId, after.guestId].filter(id => id && id !== actorId), text };
  }
  if (after.status === 'abandoned') {
    return { userIds: [opponentId].filter(Boolean), text: `${label} was left unfinished` };
  }
  if (after.status === 'finished' && after.rematchRequestedBy && !before.rematchRequestedBy) {
    return { userIds: [opponentId].filter(Boolean), text: `Rematch requested in ${label}` };
  }
  if (before.status === 'finished' && after.status === 'active') {
    return { userIds: [opponentId].filter(Boolean), text: `${label} rematch started` };
  }
  if (after.status === 'active' && after.board?.turn) {
    const turnId = after.board.turn === 'host' ? after.hostId : after.guestId;
    if (turnId && turnId !== actorId) return { userIds: [turnId], text: `Your turn in ${label}` };
  }
  if (after.status === 'active' && ['rock-paper-scissors', 'dice'].includes(after.gameType)) {
    return { userIds: [opponentId].filter(Boolean), text: `Your move in ${label}` };
  }
  return null;
}

export function reopenChatGameForNewMember(stored, newUserId, memberIds = [], at = Date.now()) {
  if (!stored || !CHAT_GAME_TYPES.includes(stored.gameType) || !newUserId) return null;
  if (stored.status !== 'declined' || stored.cancelled) return null;
  if (at > stored.expiresAt) return null;
  if (newUserId === stored.hostId || (stored.declinedBy || []).includes(newUserId)) return null;
  if (!memberIds.includes(stored.hostId) || !memberIds.includes(newUserId)) return null;
  const game = structuredClone(stored);
  game.status = 'invited';
  game.version += 1;
  game.updatedAt = at;
  return game;
}
