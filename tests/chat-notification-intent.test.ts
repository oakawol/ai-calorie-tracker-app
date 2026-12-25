import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { parseChatDeepLink } from '../shared/chatDeepLink';

const screen = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
const effect = screen.slice(
  screen.indexOf('  useEffect(() => {\n    let cancelled = false;'),
  screen.indexOf('  // Reconcile native badge writes'),
);
const source = ts.transpileModule(effect, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const oldRoom = '00000000-0000-0000-0000-000000000001';
const newRoom = '00000000-0000-0000-0000-000000000002';
const link = (roomId: string) => `oakawol://chat?roomId=${roomId}`;

function mount() {
  let resolveInitial!: (url: string | null) => void;
  let resolveTapRegistration!: (remove: () => void) => void;
  let emitLink!: (event: { url: string }) => void;
  let emitTap!: (url: string, roomId?: string) => void;
  let cleanup!: () => void;
  const initialUrl = new Promise<string | null>(resolve => { resolveInitial = resolve; });
  const tapRegistration = new Promise<() => void>(resolve => { resolveTapRegistration = resolve; });
  const remove = vi.fn();
  const removeTap = vi.fn();
  const navigate = vi.fn();
  const setPendingChatRoom = vi.fn();
  const run = new Function('useEffect', 'ownerRef', 'readyRef', 'setPendingChatRoom', 'addNotificationTapListener', 'router', 'parseChatDeepLink', 'Linking', source);
  run(
    (fn: () => () => void) => { cleanup = fn(); },
    { current: 'owner' }, { current: true }, setPendingChatRoom,
    (fn: typeof emitTap) => { emitTap = fn; return tapRegistration; },
    { navigate }, parseChatDeepLink,
    {
      getInitialURL: () => initialUrl,
      addEventListener: (_type: string, fn: typeof emitLink) => { emitLink = fn; return { remove }; },
    },
  );
  const settle = async () => { await Promise.resolve(); await Promise.resolve(); };
  return { resolveInitial, resolveTapRegistration, emitLink, emitTap, cleanup, remove, removeTap, navigate, setPendingChatRoom, settle };
}

describe('chat navigation intent ordering', () => {
  it('ignores delayed startup URL after a newer valid live link', async () => {
    const m = mount();
    m.emitLink({ url: link(newRoom) });
    m.resolveInitial(link(oldRoom));
    await m.settle();
    expect(m.setPendingChatRoom.mock.calls).toEqual([[newRoom, 'owner']]);
    expect(m.navigate.mock.calls).toEqual([['/chat']]);
  });

  it('preserves a newer notification tap over an older startup URL', async () => {
    const m = mount();
    m.emitTap('/chat', newRoom);
    m.resolveInitial(link(oldRoom));
    await m.settle();
    expect(m.setPendingChatRoom.mock.calls).toEqual([[newRoom, 'owner']]);
    expect(m.navigate.mock.calls).toEqual([['/chat']]);
  });

  it('secret root link clears pending room instead of reopening an old chat', async () => {
    const m = mount();
    m.emitLink({ url: 'oakawol://' });
    m.resolveInitial(link(oldRoom));
    await m.settle();
    expect(m.setPendingChatRoom.mock.calls).toEqual([[null]]);
    expect(m.navigate.mock.calls).toEqual([['/']]);
  });

  it('still handles a genuine startup URL if no valid live intent superseded it', async () => {
    const m = mount();
    m.emitLink({ url: 'https://example.test/' });
    m.resolveInitial(link(oldRoom));
    await m.settle();
    expect(m.setPendingChatRoom.mock.calls).toEqual([[oldRoom, 'owner']]);
    expect(m.navigate.mock.calls).toEqual([['/chat']]);
  });

  it('ignores stale initial and notification callbacks after cleanup and removes late subscription', async () => {
    const m = mount();
    m.cleanup();
    m.emitTap('/chat', newRoom);
    m.emitLink({ url: link(newRoom) });
    m.resolveInitial(link(oldRoom));
    m.resolveTapRegistration(m.removeTap);
    await m.settle();
    expect(m.setPendingChatRoom).not.toHaveBeenCalled();
    expect(m.navigate).not.toHaveBeenCalled();
    expect(m.remove).toHaveBeenCalledOnce();
    expect(m.removeTap).toHaveBeenCalledOnce();
  });

  it('accepts live navigation after a completed initial link', async () => {
    const m = mount();
    m.resolveInitial(link(oldRoom));
    await m.settle();
    m.emitLink({ url: link(newRoom) });
    expect(m.setPendingChatRoom.mock.calls).toEqual([[oldRoom, 'owner'], [newRoom, 'owner']]);
    expect(m.navigate.mock.calls).toEqual([['/chat'], ['/chat']]);
  });
});
