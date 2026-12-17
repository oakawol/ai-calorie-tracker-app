import assert from 'node:assert/strict';
import test from 'node:test';
import { applyChatGameAction, chatGameNotice, createChatGame, publicChatGame } from './chat-games.mjs';

const HOST = 'host-user';
const GUEST = 'guest-user';
const THIRD = 'third-user';
let clock = 1_700_000_000_000;

function start(gameType) {
  clock += 1000;
  let game = createChatGame({ gameType, hostId: HOST, hostName: 'Host', at: clock });
  game = applyChatGameAction(game, {
    userId: GUEST, userName: 'Guest', at: clock + 1, memberIds: [HOST, GUEST],
    action: { type: 'accept', expectedVersion: game.version },
  });
  return game;
}

function act(game, userId, action) {
  clock += 1000;
  return applyChatGameAction(game, {
    userId, userName: userId === HOST ? 'Host' : 'Guest', at: clock,
    memberIds: [HOST, GUEST, THIRD],
    action: { ...action, expectedVersion: game.version },
  });
}

test('invite accept decline expiry and group decline rules', () => {
  const invite = createChatGame({ gameType: 'dice', hostId: HOST, hostName: 'Host', at: clock });
  assert.throws(() => act(invite, HOST, { type: 'accept' }), /Another player/);
  const declined = act(invite, GUEST, { type: 'decline' });
  assert.equal(declined.status, 'invited');
  const allDeclined = act(declined, THIRD, { type: 'decline' });
  assert.equal(allDeclined.status, 'declined');
  assert.throws(
    () => applyChatGameAction(invite, {
      userId: GUEST, userName: 'Guest', at: invite.expiresAt + 1, memberIds: [HOST, GUEST],
      action: { type: 'accept', expectedVersion: invite.version },
    }),
    error => error.message.includes('expired') && error.game.status === 'expired',
  );
});

test('stale version and spectator moves are rejected', () => {
  const game = start('tic-tac-toe');
  assert.throws(
    () => applyChatGameAction(game, {
      userId: HOST, userName: 'Host', at: clock, memberIds: [HOST, GUEST],
      action: { type: 'move', cell: 0, expectedVersion: game.version - 1 },
    }),
    /just updated/,
  );
  assert.throws(() => act(game, THIRD, { type: 'move', cell: 0 }), /Only the two players/);
  assert.throws(() => act(game, GUEST, { type: 'move', cell: 0 }), /not your turn/);
});

test('tic tac toe win line score and rematch keeps score', () => {
  let game = start('tic-tac-toe');
  game = act(game, HOST, { type: 'move', cell: 0 });
  game = act(game, GUEST, { type: 'move', cell: 3 });
  game = act(game, HOST, { type: 'move', cell: 1 });
  game = act(game, GUEST, { type: 'move', cell: 4 });
  game = act(game, HOST, { type: 'move', cell: 2 });
  assert.equal(game.status, 'finished');
  assert.equal(game.winner, 'host');
  assert.deepEqual(game.board.winLine, [0, 1, 2]);
  assert.equal(game.score.host, 1);
  game = act(game, GUEST, { type: 'rematch' });
  assert.equal(game.status, 'finished');
  assert.equal(game.rematchRequestedBy, 'guest');
  game = act(game, HOST, { type: 'rematch' });
  assert.equal(game.status, 'active');
  assert.equal(game.round, 2);
  assert.equal(game.score.host, 1);
  assert.equal(game.board.turn, 'guest');
  assert.deepEqual(game.board.cells, Array(9).fill(null));
});

test('connect four drops discs and finds a vertical win', () => {
  let game = start('connect-four');
  for (const [user, column] of [[HOST, 0], [GUEST, 1], [HOST, 0], [GUEST, 1], [HOST, 0], [GUEST, 1], [HOST, 0]]) {
    game = act(game, user, { type: 'move', column });
  }
  assert.equal(game.status, 'finished');
  assert.equal(game.winner, 'host');
  assert.equal(game.board.winLine.length, 4);
});

test('rock paper scissors keeps choices secret until reveal', () => {
  let game = start('rock-paper-scissors');
  game = act(game, HOST, { type: 'move', choice: 'rock' });
  const guestView = publicChatGame(game, GUEST);
  assert.equal(guestView.board.chosen.host, true);
  assert.equal(guestView.board.myChoice, null);
  assert.equal('choices' in guestView.board, false);
  assert.equal(publicChatGame(game, HOST).board.myChoice, 'rock');
  game = act(game, GUEST, { type: 'move', choice: 'scissors' });
  assert.equal(game.status, 'finished');
  assert.equal(game.winner, 'host');
  assert.deepEqual(game.board.lastReveal, { host: 'rock', guest: 'scissors' });
});

test('dice rolls are server values and only reveal together', () => {
  let game = start('dice');
  game = act(game, HOST, { type: 'move' });
  const view = publicChatGame(game, GUEST);
  assert.equal(view.board.rolled.host, true);
  assert.equal('rolls' in view.board, false);
  assert.throws(() => act(game, HOST, { type: 'move' }), /already rolled/);
  for (let i = 0; i < 40 && game.status === 'active'; i += 1) {
    if (!game.board.rolls.host) game = act(game, HOST, { type: 'move' });
    if (game.status === 'active' && !game.board.rolls.guest) game = act(game, GUEST, { type: 'move' });
  }
  assert.equal(game.status, 'finished');
  assert.ok(game.board.lastRolls.host >= 1 && game.board.lastRolls.host <= 6);
});

test('number guess hides target and gives higher lower hints', () => {
  let game = start('number-guess');
  const target = game.board.target;
  assert.equal('target' in publicChatGame(game, HOST).board, false);
  const wrong = target === 50 ? 51 : 50;
  game = act(game, HOST, { type: 'move', value: wrong });
  assert.equal(game.board.guesses[0].hint, wrong < target ? 'higher' : 'lower');
  assert.equal(game.board.turn, 'guest');
  game = act(game, GUEST, { type: 'move', value: target });
  assert.equal(game.status, 'finished');
  assert.equal(game.winner, 'guest');
  assert.equal(publicChatGame(game, HOST).board.target, target);
});

test('memory match hides faces and matched pairs keep the turn', () => {
  let game = start('memory-match');
  const view = publicChatGame(game, HOST);
  assert.deepEqual(view.board.deck, Array(12).fill(null));
  const first = 0;
  const mate = game.board.deck.findIndex((face, index) => index > 0 && face === game.board.deck[first]);
  game = act(game, HOST, { type: 'move', card: first });
  assert.equal(publicChatGame(game, GUEST).board.deck[first], game.board.deck[first]);
  game = act(game, HOST, { type: 'move', card: mate });
  assert.equal(game.board.pairs.host, 1);
  assert.equal(game.board.turn, 'host');
  assert.equal(game.board.matched[first], true);
});

test('leave ends without a fake winner and notices target the opponent', () => {
  let game = start('tic-tac-toe');
  const before = game;
  game = act(game, HOST, { type: 'move', cell: 4 });
  assert.deepEqual(chatGameNotice(before, game, HOST).userIds, [GUEST]);
  const left = act(game, GUEST, { type: 'leave' });
  assert.equal(left.status, 'abandoned');
  assert.equal(left.winner, null);
  assert.deepEqual(left.score, { host: 0, guest: 0, draws: 0 });
});
