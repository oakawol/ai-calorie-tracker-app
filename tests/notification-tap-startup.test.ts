import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { isSecretNotificationData, notificationTapRoomId, notificationTapUrl } from '../shared/secretChat';

const service = readFileSync('src/services/chatNotifications.ts', 'utf8');
const start = service.indexOf('const consumedStartupNotificationResponses =');
const code = ts.transpileModule(
  service.slice(start).replace('export async function addNotificationTapListener', 'async function addNotificationTapListener')
    + '\nreturn addNotificationTapListener;',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
).outputText;
const oldRoom = '00000000-0000-0000-0000-000000000001';
const newRoom = '00000000-0000-0000-0000-000000000002';
const response = (id: string, roomId: string) => ({ notification: { request: { identifier: id, content: { data: { url: '/chat', roomId } } } } });
const secret = (id: string) => ({ notification: { request: { identifier: id, content: { data: { url: '/chat', roomId: oldRoom, secret: 'true' } } } } });
const settle = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };

function fixture() {
  let resolveInitial!: (value: unknown) => void;
  let rejectInitial!: (error: Error) => void;
  const initial = new Promise((resolve, reject) => { resolveInitial = resolve; rejectInitial = reject; });
  let listener: ((value: unknown) => void) | null = null;
  const remove = vi.fn(() => { listener = null; });
  const native = {
    getLastNotificationResponseAsync: vi.fn(() => initial),
    addNotificationResponseReceivedListener: vi.fn((cb: (value: unknown) => void) => {
      listener = cb;
      return { remove };
    }),
  };
  const tap = vi.fn(), clearPending = vi.fn();
  const add = new Function('Platform', 'notifications', 'isSecretNotificationData', 'notificationTapRoomId', 'notificationTapUrl', 'setPendingChatRoom', code)(
    { OS: 'android' }, async () => native, isSecretNotificationData, notificationTapRoomId, notificationTapUrl, clearPending,
  ) as (callback: typeof tap, opts?: { isCurrent?: () => boolean; shouldReplayInitial?: () => boolean }) => Promise<() => void>;
  return { add, tap, clearPending, native, remove, resolveInitial, rejectInitial, emit: (v: unknown) => listener?.(v) };
}

describe('notification startup replay ordering', () => {
  it('subscribes immediately and lets the newer live tap win over a pending initial response', async () => {
    const f = fixture();
    const cleanup = await f.add(f.tap);
    expect(f.native.addNotificationResponseReceivedListener).toHaveBeenCalledOnce();
    expect(f.native.addNotificationResponseReceivedListener.mock.invocationCallOrder[0])
      .toBeLessThan(f.native.getLastNotificationResponseAsync.mock.invocationCallOrder[0]!);
    f.emit(response('new', newRoom));
    f.resolveInitial(response('old', oldRoom));
    await settle();
    expect(f.tap.mock.calls).toEqual([['/chat', newRoom]]);
    cleanup();
  });

  it('replays a genuine initial response once and dedupes later identical live delivery', async () => {
    const f = fixture();
    const cleanup = await f.add(f.tap);
    f.resolveInitial(response('initial', oldRoom));
    await settle();
    f.emit(response('initial', oldRoom));
    expect(f.tap.mock.calls).toEqual([['/chat', oldRoom]]);
    f.emit(response('new', newRoom));
    expect(f.tap.mock.calls).toEqual([['/chat', oldRoom], ['/chat', newRoom]]);
    cleanup();
  });

  it('dedupes an initial response that matches a live tap delivered while it was pending', async () => {
    const f = fixture();
    const cleanup = await f.add(f.tap);
    const live = response('same', newRoom);
    f.emit(live);
    f.resolveInitial(live);
    await settle();
    expect(f.tap).toHaveBeenCalledOnce();
    expect(f.tap).toHaveBeenCalledWith('/chat', newRoom);
    cleanup();
  });

  it('returns cleanup without waiting for native lookup and ignores a late secret replay', async () => {
    const f = fixture();
    const cleanup = await f.add(f.tap);
    cleanup();
    cleanup();
    f.resolveInitial(secret('old-secret'));
    await settle();
    expect(f.remove).toHaveBeenCalledOnce();
    expect(f.tap).not.toHaveBeenCalled();
    expect(f.clearPending).not.toHaveBeenCalled();
  });

  it('honors a newer caller navigation intent and an obsolete listener lifecycle', async () => {
    const f = fixture();
    let current = true, replay = true;
    const cleanup = await f.add(f.tap, { isCurrent: () => current, shouldReplayInitial: () => replay });
    replay = false;
    f.resolveInitial(secret('stale-secret'));
    await settle();
    expect(f.clearPending).not.toHaveBeenCalled();
    expect(f.tap).not.toHaveBeenCalled();
    current = false;
    f.emit(secret('late-secret'));
    expect(f.clearPending).not.toHaveBeenCalled();
    expect(f.tap).not.toHaveBeenCalled();
    cleanup();
  });

  it('continues listening when native initial lookup rejects and keeps normal secret tap behavior', async () => {
    const f = fixture();
    const cleanup = await f.add(f.tap);
    f.rejectInitial(new Error('native store unavailable'));
    await settle();
    f.emit(secret('secret'));
    f.emit(secret('secret'));
    expect(f.clearPending).toHaveBeenCalledExactlyOnceWith(null);
    expect(f.tap.mock.calls).toEqual([['/']]);
    cleanup();
  });

  it('does not replay the same native last response on a new subscription, but allows a real new live tap', async () => {
    const f = fixture();
    const cleanup = await f.add(f.tap);
    f.resolveInitial(response('initial-remount', oldRoom)); await settle();
    cleanup();
    const cleanup2 = await f.add(f.tap); await settle();
    expect(f.tap.mock.calls).toEqual([['/chat', oldRoom]]);
    f.emit(response('initial-remount', oldRoom)); // a real second tap
    expect(f.tap.mock.calls).toEqual([['/chat', oldRoom], ['/chat', oldRoom]]);
    cleanup2();
  });
  it('a superseded initial response stays ignored on remount', async () => {
    const f = fixture();
    const cleanup = await f.add(f.tap);
    f.emit(response('live-remount', newRoom));
    f.resolveInitial(response('older-remount', oldRoom)); await settle();
    cleanup();
    const cleanup2 = await f.add(f.tap); await settle();
    expect(f.tap.mock.calls).toEqual([['/chat', newRoom]]);
    cleanup2();
  });

  it('does not subscribe after caller becomes obsolete before the native module loads', async () => {
    const f = fixture();
    const cleanup = await f.add(f.tap, { isCurrent: () => false });
    expect(f.native.addNotificationResponseReceivedListener).not.toHaveBeenCalled();
    expect(f.native.getLastNotificationResponseAsync).not.toHaveBeenCalled();
    cleanup();
  });
});
