import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Text, TextInput, View } from 'react-native';
import Gamepad2 from 'lucide-react-native/icons/gamepad-2';
import RotateCcw from 'lucide-react-native/icons/rotate-ccw';
import Trophy from 'lucide-react-native/icons/trophy';
import { useAppTheme } from '../src/theme/ThemeContext';
import { FeedbackPressable } from './Motion';
import { hapticStrongSelection } from '../src/utils/haptics';
import {
  CHAT_GAME_LABELS, chatGameSide, isChatGameInviteExpired,
  type ChatGameAction, type ChatGameSide, type ChatGameState,
} from '../shared/chatGames';

const GAME_EMOJI: Record<ChatGameState['gameType'], string> = {
  'tic-tac-toe': '❌',
  'connect-four': '🔴',
  'rock-paper-scissors': '✊',
  dice: '🎲',
  'number-guess': '🔢',
  'memory-match': '🃏',
};
const HOST_COLOR = '#0068D9';
const GUEST_COLOR = '#8B5CF6';

function DiceFace({ value, color, size = 54 }: { value: number | null; color: string; size?: number }) {
  const pips: Record<number, number[]> = {
    1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
  };
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.24, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: 'rgba(15,15,25,0.14)', padding: size * 0.14, flexDirection: 'row', flexWrap: 'wrap' }}>
      {Array.from({ length: 9 }, (_, index) => (
        <View key={index} style={{ width: '33.33%', height: '33.33%', alignItems: 'center', justifyContent: 'center' }}>
          {!!value && pips[value]?.includes(index) && (
            <View style={{ width: size * 0.16, height: size * 0.16, borderRadius: size * 0.08, backgroundColor: color }} />
          )}
          {!value && index === 4 && <Text style={{ color: '#9CA3AF', fontWeight: '900', fontSize: size * 0.34 }}>?</Text>}
        </View>
      ))}
    </View>
  );
}

function ChatGameCard({ game, me, busy, onAction, onReopen, namesByUserId }: {
  game: ChatGameState;
  me: string;
  busy: boolean;
  onAction: (action: ChatGameAction) => void;
  onReopen?: () => void;
  namesByUserId?: Record<string, string>;
}) {
  const { colors, isDark: dark } = useAppTheme();
  const [guess, setGuess] = useState('');
  // A typed guess must not leak into the rematch round, another account,
  // or the next turn on the same card. Clearing on guesses.length (not on
  // tap) keeps the typed value if the move fails and must be retried.
  const guessCount = game.board.guesses?.length ?? 0;
  useEffect(() => { setGuess(''); }, [game.round, guessCount, me]);
  // Local pending lock covers the immediate tap before the parent busy
  // render. The parent owns the full HTTP lifetime even for optimistic
  // moves, so a newer socket version cannot unlock a second action early.
  // Local state clears on version change, busy completion, rollback or
  // the existing safety timeout; the parent lock is independent.
  const [pending, setPending] = useState(false);
  const pendingRef = useRef<{ version: number; game: ChatGameState; sawDifferent: boolean; sawBusy: boolean } | null>(null);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearPending = useCallback(() => {
    if (pendingTimerRef.current !== null) clearTimeout(pendingTimerRef.current);
    pendingTimerRef.current = null;
    pendingRef.current = null;
    setPending(false);
  }, []);
  useEffect(() => {
    clearPending();
    return () => {
      if (pendingTimerRef.current !== null) clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
      pendingRef.current = null;
    };
  }, [me, clearPending]);
  useEffect(() => {
    const sent = pendingRef.current;
    if (!sent) return;
    if (game.version !== sent.version) {
      clearPending();
      return;
    }
    if (game !== sent.game) sent.sawDifferent = true;
    else if (sent.sawDifferent) {
      clearPending();
      return;
    }
    if (busy) sent.sawBusy = true;
    else if (sent.sawBusy) clearPending();
  }, [busy, game, clearPending]);
  const effectiveBusy = busy || pending;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // Move/score versions don't change the invite deadline. Rewriting this
    // clock on every active move rendered the complete board a second time.
    if (game.status !== 'invited') return undefined;
    const current = Date.now();
    setNow(current);
    if (game.expiresAt <= 0 || game.expiresAt < current) return undefined;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(game.expiresAt - current + 50, 2147483647));
    return () => clearTimeout(timer);
  }, [game.expiresAt, game.status]);
  const status = isChatGameInviteExpired(game, now) ? 'expired' : game.status;
  const hostName = namesByUserId?.[game.hostId]?.trim() || game.hostName;
  const guestName = game.guestId ? namesByUserId?.[game.guestId]?.trim() || game.guestName : game.guestName;
  const side = chatGameSide(game, me);
  const opponentId = side === 'host' ? game.guestId : side === 'guest' ? game.hostId : null;
  const opponentSide: ChatGameSide | null = side === 'host' ? 'guest' : side === 'guest' ? 'host' : null;
  // A finished round whose opponent left the room cannot
  // rematch. The member names map is the current roster: an
  // opponent missing from it left, and rejoining restores the
  // button. Without a roster, the recorded leftBy decides.
  const opponentLeft = status === 'finished' && !!side && !!opponentId && (
    namesByUserId
      ? !namesByUserId[opponentId]
      : game.leftBy === opponentSide
  );
  const board = game.board;
  const label = CHAT_GAME_LABELS[game.gameType];
  const nameOf = (value: ChatGameSide | null | undefined) => (value === 'host' ? hostName || 'Player one' : value === 'guest' ? guestName || 'Player two' : 'Player');
  const myTurn = status === 'active' && !!side && board.turn === side;
  const glass = dark ? '#1C1C1E' : '#F2F2F7';
  const line = dark ? '#38383A' : '#D1D1D6';
  const hostText = dark ? '#64A9FF' : HOST_COLOR;
  const guestText = dark ? '#C4B5FD' : '#6741B5';
  const cellBg = Platform.OS === 'android' ? (dark ? '#1E1E24' : '#F2F2F4') : dark ? 'rgba(255,255,255,0.08)' : 'rgba(15,15,25,0.06)';

  const act = (action: ChatGameAction) => {
    if (effectiveBusy || pendingRef.current || !me) return;
    // Native timers can be delayed while the app is backgrounded.
    // Recheck the real deadline on tap before sending an expired invite action.
    const tapNow = Date.now();
    if (isChatGameInviteExpired(game, tapNow)) {
      setNow(tapNow);
      return;
    }
    void hapticStrongSelection();
    const sent = { version: game.version, game, sawDifferent: false, sawBusy: false };
    pendingRef.current = sent;
    // The timeout belongs to this exact tap, not a pending-state render.
    // A batched completion and new tap still gets a full timeout window.
    const timer = setTimeout(() => {
      if (pendingTimerRef.current === timer && pendingRef.current === sent) clearPending();
    }, 8000);
    pendingTimerRef.current = timer;
    setPending(true);
    onAction(action);
  };

  const statusText = (() => {
    if (status === 'invited') {
      if (side === 'host') return 'Waiting for a player to accept';
      if (game.declinedBy.includes(me)) return 'You declined this invite';
      return `${hostName} invited you to play`;
    }
    if (status === 'declined') return 'Invite declined';
    if (status === 'expired') return 'Invite expired';
    if (status === 'abandoned') return `${nameOf(game.leftBy)} left. No winner`;
    if (status === 'finished') {
      if (game.winner === 'draw') return 'Round drawn';
      return `${nameOf(game.winner)} won this round`;
    }
    if (game.gameType === 'rock-paper-scissors') {
      if (!side) return 'Both players choose in secret';
      if (board.myChoice) return 'Choice locked. Waiting for the reveal';
      return 'Choose in secret';
    }
    if (game.gameType === 'dice') {
      if (!side) return 'Both players roll';
      const rolled = side === 'host' ? board.rolled?.host : board.rolled?.guest;
      return rolled ? 'Rolled. Waiting for the other player' : 'Tap roll when ready';
    }
    if (!side) return `${nameOf(board.turn)} to move`;
    return myTurn ? 'Your turn' : `Waiting for ${nameOf(board.turn)}`;
  })();

  const button = (text: string, action: ChatGameAction, primary = false, disabled = false) => (
    <FeedbackPressable
      accessibilityRole="button"
      accessibilityLabel={text}
      disabled={effectiveBusy || disabled}
      onPress={() => act(action)}
      style={{
        flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 44,
        borderRadius: 999, paddingHorizontal: 10, paddingVertical: 8,
        backgroundColor: primary ? HOST_COLOR : cellBg,
        borderWidth: 1, borderColor: primary ? HOST_COLOR : line,
        opacity: effectiveBusy || disabled ? 0.45 : 1,
      }}
    >
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: primary ? '#FFFFFF' : colors.text, fontSize: 14, fontWeight: '700' }}>{text}</Text>
    </FeedbackPressable>
  );

  const renderBoard = () => {
    if (status === 'invited' || status === 'declined' || status === 'expired') {
      return (
        <View style={{ alignItems: 'center', paddingVertical: 2, gap: 4 }}>
          <Text style={{ fontSize: 27, lineHeight: 34 }}>{GAME_EMOJI[game.gameType]}</Text>
          <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18, textAlign: 'center' }}>
            {status === 'invited' ? 'The board opens here after accept' : 'Start a fresh invite from the plus menu'}
          </Text>
        </View>
      );
    }
    if (game.gameType === 'tic-tac-toe') {
      return (
        <View style={{ width: '100%', maxWidth: 208, alignSelf: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
          {(board.cells || []).map((cell, index) => {
            const won = board.winLine?.includes(index);
            return (
              <FeedbackPressable
                key={index}
                accessibilityRole="button"
                accessibilityLabel={`Square ${index + 1}${cell ? ` taken by ${nameOf(cell)}` : ''}`}
                disabled={effectiveBusy || !myTurn || !!cell}
                hitSlop={0}
                pressRetentionOffset={24}
                android_ripple={null}
                onPress={() => act({ type: 'move', cell: index })}
                style={{
                  flexBasis: '31%', flexGrow: 1, aspectRatio: 1, borderRadius: 10,
                  alignItems: 'center', justifyContent: 'center',
                  backgroundColor: won ? 'rgba(0,104,217,0.18)' : cellBg,
                  borderWidth: won ? 2 : 1, borderColor: won ? HOST_COLOR : line,
                }}
              >
                <Text style={{ fontSize: 28, lineHeight: 34, fontWeight: '900', color: cell === 'host' ? hostText : guestText }}>
                  {cell === 'host' ? '✕' : cell === 'guest' ? '○' : ''}
                </Text>
              </FeedbackPressable>
            );
          })}
        </View>
      );
    }
    if (game.gameType === 'connect-four') {
      return (
        <View style={{ gap: 4, padding: 7, borderRadius: 13, backgroundColor: dark ? 'rgba(37,99,235,0.22)' : 'rgba(37,99,235,0.14)', borderWidth: 1, borderColor: line }}>
          {Array.from({ length: 6 }, (_, row) => (
            <View key={row} style={{ flexDirection: 'row', gap: 5 }}>
              {Array.from({ length: 7 }, (_, column) => {
                const index = row * 7 + column;
                const cell = board.cells?.[index];
                const won = board.winLine?.includes(index);
                return (
                  <FeedbackPressable
                    key={column}
                    accessibilityRole="button"
                    accessibilityLabel={`Drop in column ${column + 1}`}
                    disabled={effectiveBusy || !myTurn || !!board.cells?.[column]}
                    hitSlop={0}
                    pressRetentionOffset={24}
                    android_ripple={null}
                    onPress={() => act({ type: 'move', column })}
                    style={{
                      flex: 1, aspectRatio: 1, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
                      backgroundColor: cell === 'host' ? HOST_COLOR : cell === 'guest' ? '#EAB308' : dark ? 'rgba(0,0,0,0.45)' : '#FFFFFF',
                      borderWidth: won ? 3 : 1, borderColor: won ? '#FFFFFF' : line,
                    }}
                  >
                    {!!cell && <View style={{ width: '46%', height: '46%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.28)' }} />}
                  </FeedbackPressable>
                );
              })}
            </View>
          ))}
        </View>
      );
    }
    if (game.gameType === 'rock-paper-scissors') {
      const reveal = board.lastReveal;
      const emojiOf = (value?: string | null) => (value === 'rock' ? '✊' : value === 'paper' ? '✋' : value === 'scissors' ? '✌️' : '❔');
      return (
        <View style={{ gap: 7 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' }}>
            {(['host', 'guest'] as const).map(value => (
              <View key={value} style={{ alignItems: 'center', gap: 5 }}>
                <View style={{ width: 54, height: 54, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: cellBg, borderWidth: 1, borderColor: line }}>
                  <Text style={{ fontSize: 30, lineHeight: 36 }}>
                    {status === 'finished' || reveal && !board.chosen?.host && !board.chosen?.guest
                      ? emojiOf(reveal?.[value])
                      : board.chosen?.[value] ? '🔒' : '❔'}
                  </Text>
                </View>
                <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: '800', maxWidth: 96 }}>{nameOf(value)}</Text>
              </View>
            ))}
          </View>
          {status === 'active' && !!side && !board.myChoice && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['rock', 'paper', 'scissors'] as const).map(choice => (
                <FeedbackPressable
                  key={choice}
                  accessibilityRole="button"
                  accessibilityLabel={choice}
                  hitSlop={0}
                  disabled={effectiveBusy}
                  onPress={() => act({ type: 'move', choice })}
                  style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 5, borderRadius: 12, backgroundColor: cellBg, borderWidth: 1, borderColor: line }}
                >
                  <Text style={{ fontSize: 24, lineHeight: 30 }}>{emojiOf(choice)}</Text>
                  <Text style={{ color: colors.text, fontSize: 12, fontWeight: '900', textTransform: 'capitalize' }}>{choice}</Text>
                </FeedbackPressable>
              ))}
            </View>
          )}
          {!!reveal && status === 'active' && (
            <Text style={{ color: colors.muted, fontSize: 12.5, textAlign: 'center' }}>Draw. Choose again</Text>
          )}
        </View>
      );
    }
    if (game.gameType === 'dice') {
      // lastRolls is the previous tie. Once either player rolls again it
      // must not look like the new secret roll.
      const rolls = status === 'finished' || (!board.rolled?.host && !board.rolled?.guest)
        ? board.lastRolls
        : null;
      const rolledMine = side ? (side === 'host' ? board.rolled?.host : board.rolled?.guest) : false;
      return (
        <View style={{ gap: 7 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' }}>
            {(['host', 'guest'] as const).map(value => (
              <View key={value} style={{ alignItems: 'center', gap: 6 }}>
                <DiceFace value={rolls?.[value] ?? null} color={value === 'host' ? HOST_COLOR : GUEST_COLOR} size={52} />
                <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: '800', maxWidth: 96 }}>
                  {nameOf(value)}{board.rolled?.[value] ? ' · rolled' : ''}
                </Text>
              </View>
            ))}
          </View>
          {!!rolls && status === 'active' && (
            <Text style={{ color: colors.muted, fontSize: 12.5, textAlign: 'center' }}>Tie. Roll again</Text>
          )}
          {status === 'active' && !!side && !rolledMine && (
            <View style={{ flexDirection: 'row' }}>{button('Roll dice', { type: 'move' }, true)}</View>
          )}
        </View>
      );
    }
    if (game.gameType === 'number-guess') {
      const guesses = board.guesses || [];
      const guessValue = Number(guess);
      const alreadyGuessed = !!guess && guesses.some(entry => entry.value === guessValue);
      const guessValid = !!guess && guessValue >= 1 && guessValue <= 100 && !alreadyGuessed;
      return (
        <View style={{ gap: 11 }}>
          <View style={{ alignItems: 'center', gap: 3 }}>
            <Text style={{ fontSize: 25, lineHeight: 32 }}>{status === 'finished' ? '🎯' : '🔢'}</Text>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '900' }}>
              {status === 'finished'
                ? (typeof board.target === 'number' ? `The number was ${board.target}` : 'Round over')
                : status === 'abandoned' ? 'This game ended early' : 'I picked a number from 1 to 100'}
            </Text>
            <Text style={{ color: colors.muted, fontSize: 12.5 }}>{guesses.length} guesses so far</Text>
          </View>
          {!!guesses.length && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
              {guesses.slice(-8).map((entry, index) => (
                <View key={`${entry.side}-${entry.value}-${guesses.length - Math.min(8, guesses.length) + index}`} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: cellBg, borderWidth: 1, borderColor: line }}>
                  <Text style={{ color: entry.side === 'host' ? hostText : guestText, fontSize: 12.5, fontWeight: '900' }}>
                    {entry.value} {entry.hint === 'correct' ? '🎯' : entry.hint === 'higher' ? '↑ higher' : '↓ lower'}
                  </Text>
                </View>
              ))}
            </View>
          )}
          {status === 'active' && myTurn && (
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'stretch' }}>
              <TextInput
                value={guess}
                onChangeText={value => setGuess(value.replace(/[^0-9]/g, '').slice(0, 3))}
                keyboardType="number-pad"
                placeholder="1 to 100"
                placeholderTextColor={colors.muted}
                accessibilityLabel="Your number guess"
                editable={!effectiveBusy}
                returnKeyType="done"
                onSubmitEditing={() => { if (guessValid) act({ type: 'move', value: guessValue }); }}
                style={{
                  flex: 1, minWidth: 0, minHeight: 44, borderRadius: 999, paddingHorizontal: 10,
                  color: colors.text, fontSize: 16, fontWeight: '800', textAlign: 'center',
                  backgroundColor: cellBg, borderWidth: 1, borderColor: line,
                }}
              />
              <View style={{ flex: 1, flexDirection: 'row' }}>
                {button(alreadyGuessed ? 'Already guessed' : 'Guess', { type: 'move', value: guessValue }, true, !guessValid)}
              </View>
            </View>
          )}
        </View>
      );
    }
    return (
      <View style={{ gap: 10 }}>
        <View style={{ width: '100%', maxWidth: 230, alignSelf: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
          {(board.deck || []).map((face, index) => {
            const matched = !!board.matched?.[index];
            const flipped = !!board.flipped?.includes(index);
            return (
              <FeedbackPressable
                key={index}
                accessibilityRole="button"
                accessibilityLabel={face ? `Card ${face}` : `Face down card ${index + 1}`}
                hitSlop={0}
                pressRetentionOffset={24}
                android_ripple={null}
                // A missed pair stays face up with flipped.length === 2 and
                // the turn already passed. The server turns it back down on
                // the next first flip, so those two cards must stay tappable.
                // Only a single face-up card (mid-turn) is locked.
                disabled={effectiveBusy || !myTurn || matched || (flipped && (board.flipped?.length ?? 0) < 2)}
                onPress={() => act({ type: 'move', card: index })}
                style={{
                  flexBasis: '22%', flexGrow: 1, aspectRatio: 0.9, borderRadius: 11,
                  alignItems: 'center', justifyContent: 'center',
                  backgroundColor: matched ? 'rgba(34,197,94,0.22)' : face ? cellBg : HOST_COLOR,
                  borderWidth: 1, borderColor: matched ? '#22C55E' : line,
                  opacity: matched ? 0.75 : 1,
                }}
              >
                <Text style={{ fontSize: face ? 25 : 19, lineHeight: 31 }}>{face || '✦'}</Text>
              </FeedbackPressable>
            );
          })}
        </View>
        <Text style={{ color: colors.muted, fontSize: 12.5, textAlign: 'center' }}>
          Pairs {hostName} {board.pairs?.host ?? 0} · {guestName || 'Player two'} {board.pairs?.guest ?? 0}
        </Text>
      </View>
    );
  };

  return (
    <View style={{
      width: 280, maxWidth: '100%', borderRadius: 18, overflow: 'hidden',
      backgroundColor: glass, borderWidth: 1, borderColor: line,
      shadowColor: '#000000', shadowOpacity: 0, shadowRadius: 0, shadowOffset: { width: 0, height: 8 }, elevation: 0,
    }}>
      <View style={{ padding: 10, gap: 7 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,104,217,0.12)', borderWidth: 1, borderColor: 'rgba(0,104,217,0.22)' }}>
            <Gamepad2 size={19} color={hostText} strokeWidth={2.2} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15, lineHeight: 19, fontWeight: '700' }}>{label}</Text>
            <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 16 }}>
              Round {game.round} · {statusText}
            </Text>
          </View>
          {status === 'finished' && game.winner && game.winner !== 'draw' && (
            <Trophy size={22} color="#EAB308" strokeWidth={2.2} />
          )}
        </View>

        {!!game.guestId && (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, backgroundColor: cellBg, borderWidth: 1, borderColor: line }}>
            <Text numberOfLines={1} style={{ flex: 1, color: hostText, fontSize: 12.5, fontWeight: '900' }}>{hostName}</Text>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '900', fontVariant: ['tabular-nums'] }}>
              {game.score.host} : {game.score.guest}
            </Text>
            <Text numberOfLines={1} style={{ flex: 1, textAlign: 'right', color: guestText, fontSize: 12.5, fontWeight: '900' }}>{nameOf('guest')}</Text>
          </View>
        )}

        {renderBoard()}

        {status === 'invited' && !!me && side !== 'host' && !game.declinedBy.includes(me) && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {button('Decline', { type: 'decline' })}
            {button('Accept', { type: 'accept' }, true)}
          </View>
        )}
        {(status === 'declined' || status === 'expired' || status === 'abandoned') && !!me && !!onReopen && (
          <View style={{ flexDirection: 'row' }}>
            <FeedbackPressable
              accessibilityRole="button"
              accessibilityLabel="Reopen game invite"
              disabled={effectiveBusy}
              onPress={() => {
                if (effectiveBusy) return;
                void hapticStrongSelection();
                // Reopen creates a fresh invite message. This
                // old card never changes version so a pending
                // lock here only greyed it until the safety
                // timeout. The parent guards repeat taps.
                onReopen();
              }}
              style={{
                flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 44,
                borderRadius: 999, paddingHorizontal: 10, paddingVertical: 8,
                backgroundColor: HOST_COLOR, borderWidth: 1, borderColor: HOST_COLOR,
                opacity: effectiveBusy ? 0.45 : 1,
              }}
            >
              <Text numberOfLines={1} style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '700' }}>Reopen invite</Text>
            </FeedbackPressable>
          </View>
        )}
        {status === 'invited' && side === 'host' && (
          <View style={{ flexDirection: 'row' }}>{button('Cancel invite', { type: 'cancel' })}</View>
        )}
        {status === 'finished' && !!side && opponentLeft && (
          <Text style={{ color: colors.muted, fontSize: 12, textAlign: 'center' }}>
            {nameOf(opponentSide)} left this room. Start a fresh invite to play again.
          </Text>
        )}
        {status === 'finished' && !!side && !opponentLeft && (
          <View style={{ flexDirection: 'row', gap: 9, alignItems: 'center' }}>
            <RotateCcw size={21} color={colors.muted} strokeWidth={2} />
            <View accessibilityElementsHidden importantForAccessibility="no" style={{ width: 1, height: 30, backgroundColor: line }} />
            {game.rematchRequestedBy === side
              ? button('Waiting for rematch', { type: 'rematch' }, false, true)
              : button(game.rematchRequestedBy ? 'Accept rematch' : 'Rematch', { type: 'rematch' }, true)}
          </View>
        )}
        {status === 'active' && !!side && (
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel="Leave game"
            disabled={effectiveBusy}
            onPress={() => act({ type: 'leave' })}
            style={{ alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 5, opacity: effectiveBusy ? 0.45 : 1 }}
          >
            <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '800' }}>Leave game</Text>
          </FeedbackPressable>
        )}
        {!side && status === 'active' && (
          <Text style={{ color: colors.muted, fontSize: 12, textAlign: 'center' }}>You are watching this game</Text>
        )}
      </View>
    </View>
  );
}

export default React.memo(ChatGameCard);
