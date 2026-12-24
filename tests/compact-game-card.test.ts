import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { transpileModule, ScriptTarget, JsxEmit } from 'typescript';
import { CHAT_GAME_LABELS, chatGameSide, isChatGameInviteExpired, type ChatGameState } from '../shared/chatGames';

type Node = { type: string; props: Record<string, any>; children: unknown[] };
const source = readFileSync('client/ChatGameCard.tsx', 'utf8');
const js = transpileModule(source.slice(source.indexOf('const GAME_EMOJI')).replace('export default function ChatGameCard', 'function ChatGameCard'), {
  compilerOptions: { jsx: JsxEmit.React, target: ScriptTarget.ES2022 },
}).outputText;
const React = { createElement: (type: string, props: Record<string, any> | null, ...children: unknown[]): Node => ({ type, props: props ?? {}, children }) };
const useState = (init: unknown) => [typeof init === 'function' ? (init as () => unknown)() : init, vi.fn()];
const useEffect = () => {};
const useRef = (current: unknown) => ({ current });
function fixture(dark: boolean, game: ChatGameState, me = 'a') {
  const onAction = vi.fn();
  const env = {
    React, useState, useEffect, useRef,
    View: 'View', Text: 'Text', TextInput: 'TextInput', Platform: { OS: 'ios' },
    FeedbackPressable: 'Button', RotateCcw: 'Rotate', Gamepad2: 'Gamepad', Trophy: 'Trophy',
    useAppTheme: () => ({ isDark: dark, colors: { text: dark ? '#FFFFFF' : '#000000', muted: dark ? '#B8B8B8' : '#555555' } }),
    hapticStrongSelection: vi.fn(), CHAT_GAME_LABELS, chatGameSide, isChatGameInviteExpired,
  };
  const card = new Function(...Object.keys(env), js + '\nreturn ChatGameCard;')(...Object.values(env));
  const tree: Node = card({ game, me, busy: false, onAction });
  const collect = (value: unknown): Node[] => {
    if (Array.isArray(value)) return value.flatMap(collect);
    if (!value || typeof value !== 'object' || !('children' in value)) return [];
    const node = value as Node;
    return [node, ...node.children.flatMap(collect)];
  };
  return { tree, nodes: collect(tree), onAction };
}
const base: ChatGameState = {
  gameType: 'tic-tac-toe', status: 'finished', version: 2, round: 1, hostId: 'a', hostName: 'Host',
  guestId: 'b', guestName: 'Guest', declinedBy: [], score: { host: 1, guest: 0, draws: 0 },
  winner: 'host', starter: 'host', rematchRequestedBy: 'guest', createdAt: 1, expiresAt: Date.now() + 5000,
  updatedAt: 1, board: { cells: ['host', 'host', 'host', 'guest', 'guest', null, null, null, null], turn: 'host', winLine: [0,1,2] },
};
describe('compact iMessage game card component', () => {
  for (const dark of [false, true]) {
    it('keeps the completed board and an accessible compact rematch in ' + (dark ? 'dark' : 'light') + ' mode', () => {
      const { tree, nodes, onAction } = fixture(dark, base);
      expect(tree.props.style).toMatchObject({ width: 280, maxWidth: '100%', backgroundColor: dark ? '#1C1C1E' : '#F2F2F7', elevation: 0 });
      expect(nodes.filter(n => n.props.accessibilityLabel?.startsWith('Square '))).toHaveLength(9);
      const rematch = nodes.find(n => n.props.accessibilityLabel === 'Accept rematch')!;
      expect(rematch.props.style).toMatchObject({ backgroundColor: '#0068D9', minHeight: 44 });
      rematch.props.onPress();
      rematch.props.onPress();
      expect(onAction).toHaveBeenCalledExactlyOnceWith({ type: 'rematch' });
    });
  }
  it('keeps all 42 connect-four positions visible and the move action', () => {
    const { nodes, onAction } = fixture(false, { ...base, gameType: 'connect-four', status: 'active', winner: null, board: { cells: Array(42).fill(null), turn: 'host' } });
    const squares = nodes.filter(n => n.props.accessibilityLabel?.startsWith('Drop in column '));
    expect(squares).toHaveLength(42);
    squares[3]!.props.onPress();
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ type: 'move', column: 3 });
  });
});
