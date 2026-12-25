import { readFileSync } from 'node:fs';
import { transpileModule, ScriptTarget } from 'typescript';
import { describe, expect, it, vi } from 'vitest';

const source = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
// Exercise the screen's actual callback bodies with mocked React/native
// boundaries; no device nor real media access is necessary.
function callback(name: string, next: string, env: Record<string, unknown>): () => void {
  const start = source.indexOf(`  const ${name} =`);
  const end = source.indexOf(`  const ${next} =`, start);
  const code = transpileModule(source.slice(start, end), { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(env), `${code}; return ${name};`)(...Object.values(env));
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
const message = { id: 'photo-a', originalBytes: 100, bytes: 80, deleted: false, queued: false };
const fullImage = { message };
function fixture() {
  return {
    activeRoom: { id: 'room-a' }, fullImage, fullImageRef: { current: fullImage },
    activeRoomRef: { current: 'room-a' }, screenFocusedRef: { current: true }, fullImageRequestRef: { current: 1 },
    fullImageSaveMessageRef: { current: null }, fullImageSaveState: 'idle',
    fullImageReply: 'hello', fullImageReplySending: false, fullImageReplyRef: { current: 'hello' }, fullImageReplyRevisionRef: { current: 0 },
    fullImageReplySendRef: { current: null }, renderedFullImageRequest: 1, composerRoomCurrent: () => true,
    captureAccount: () => ({ owner: 'a' }), isCapturedAccountCurrent: () => true,
    latestLiveMessage: vi.fn(() => message), handleDeletedMessage: vi.fn(),
    hapticStrongSelection: vi.fn(), setFullImageControls: vi.fn(),
    setFullImageSaveState: vi.fn(), setFullImageSaveError: vi.fn(), setFullImageSaveProgress: vi.fn(),
    showToast: vi.fn(), setFullImageReplySending: vi.fn(), setFullImageReplySent: vi.fn(), setFullImageReply: vi.fn(),
    runChatToggleCommand: async () => false, newClientMessageId: () => 'client-id', setError: vi.fn(),
  };
}
describe('fullscreen viewer asynchronous ownership', () => {
  it('a save finishing in another room never tombstones the live original', async () => {
    const env = fixture();
    const save = deferred<string>();
    const run = callback('saveFullImage', 'navigateFullImageRef', { ...env, saveRoomPhotoWithProgress: () => save.promise });
    run();
    env.activeRoomRef.current = 'room-b';
    env.fullImageRequestRef.current += 1;
    env.latestLiveMessage.mockReturnValue(null as never);
    save.resolve('saved');
    await save.promise; await Promise.resolve();
    expect(env.handleDeletedMessage).not.toHaveBeenCalled();
    expect(env.setFullImageSaveState).toHaveBeenCalledTimes(1);
    expect(env.setFullImageSaveState).toHaveBeenCalledWith('saving');
  });
  it('same photo decoder retry preserves pending save identity, duplicate taps do not start another', async () => {
    const env = fixture();
    const save = deferred<string>();
    let guard = () => false;
    const saveRoomPhotoWithProgress = vi.fn((_room: string, _message: unknown, _progress: unknown, current: () => boolean) => {
      guard = current;
      return save.promise;
    });
    const run = callback('saveFullImage', 'navigateFullImageRef', { ...env, saveRoomPhotoWithProgress });
    run(); run();
    expect(saveRoomPhotoWithProgress).toHaveBeenCalledTimes(1);
    env.fullImageRequestRef.current += 1;
    expect(guard()).toBe(true);
    save.resolve('permission');
    await save.promise; await Promise.resolve();
    expect(env.setFullImageSaveState).toHaveBeenLastCalledWith('permission');
  });
  it('blurred viewer cancels external side effect but releases same-photo local saving state', async () => {
    const env = fixture();
    const save = deferred<string>();
    let guard = () => false;
    const run = callback('saveFullImage', 'navigateFullImageRef', { ...env, saveRoomPhotoWithProgress: (_r: string, _m: unknown, _p: unknown, current: () => boolean) => { guard = current; return save.promise; } });
    run(); env.screenFocusedRef.current = false;
    expect(guard()).toBe(false);
    save.resolve('cancelled');
    await save.promise; await Promise.resolve();
    expect(env.setFullImageSaveState).toHaveBeenLastCalledWith('idle');
    expect(env.showToast).not.toHaveBeenCalled();
  });
  it('failed enqueue retains the reply and never confirms sent', async () => {
    const env = fixture();
    const run = callback('sendFullImageReply', 'saveFullImage', { ...env, enqueueMessage: async () => false });
    run();
    await vi.waitFor(() => expect(env.setError).toHaveBeenCalledWith('Reply could not be queued. Please try again.'));
    expect(env.setFullImageReply).not.toHaveBeenCalled();
    expect(env.setFullImageReplySent).not.toHaveBeenCalledWith(true);
  });
  it('late successful reply cannot clear the next photo draft', async () => {
    const env = fixture();
    const queue = deferred<boolean>();
    const enqueueMessage=vi.fn(()=>queue.promise);
    const run = callback('sendFullImageReply', 'saveFullImage', { ...env, enqueueMessage });
    run();
    await vi.waitFor(()=>expect(enqueueMessage).toHaveBeenCalledTimes(1));
    env.fullImageRequestRef.current += 1;
    queue.resolve(true);
    await queue.promise; await Promise.resolve();
    expect(env.setFullImageReply).not.toHaveBeenCalled();
    expect(env.setFullImageReplySent).not.toHaveBeenCalledWith(true);
  });
});
