import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSocialUnreadRevision, resetSocialUnread, setSecretUnreadCount, setSocialUnread, subscribeSocialUnread, subscribeSocialUnreadBadgeSnapshot } from '../shared/socialUnread';
import { createUnreadBadgeWriter } from '../shared/unreadBadgeWriter';
import { createActivationTracker } from '../shared/resumeWork';

const flush = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
afterEach(() => resetSocialUnread());

describe('native unread badge reconciliation', () => {
  it('retries a rejected equal-total write on the next accepted same total, without a hot timer or UI rerender', async () => {
    resetSocialUnread();
    const write = vi.fn().mockRejectedValueOnce(new Error('native temporary failure')).mockResolvedValue(true);
    const connection = createUnreadBadgeWriter(write).attach();
    const off = subscribeSocialUnreadBadgeSnapshot(connection.submit);
    const ui = vi.fn();
    const offUi = subscribeSocialUnread(ui);
    expect(write).not.toHaveBeenCalled();
    setSocialUnread(3, undefined, 2);
    await flush();
    expect(write).toHaveBeenCalledTimes(1);
    await flush();
    expect(write).toHaveBeenCalledTimes(1);
    setSocialUnread(3, undefined, 2);
    await flush();
    expect(write).toHaveBeenCalledTimes(2);
    expect(write.mock.calls.map(call => call[0])).toEqual([5, 5]);
    for (let i = 0; i < 10; i += 1) setSocialUnread(3, undefined, 2);
    await flush();
    expect(write).toHaveBeenCalledTimes(2);
    expect(ui.mock.calls.map(call => call[0])).toEqual([0, 5]);
    off(); offUi(); connection.dispose();
  });

  it('a false native result stays dirty and retries on a real foreground return only', async () => {
    resetSocialUnread();
    const write = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const connection = createUnreadBadgeWriter(write).attach();
    const off = subscribeSocialUnreadBadgeSnapshot(connection.submit);
    const activation = createActivationTracker('active');
    const onAppState = (state: string) => { if (activation.observe(state)) connection.retry(); };
    setSocialUnread(5);
    await flush();
    onAppState('active'); onAppState('background');
    await flush();
    expect(write).toHaveBeenCalledTimes(1);
    onAppState('active'); onAppState('active');
    await flush();
    expect(write).toHaveBeenCalledTimes(2);
    off(); connection.dispose();
  });

  it('serializes issued calls and coalesces a burst to the latest total', async () => {
    const requests: Array<{total: number; done: ReturnType<typeof deferred<boolean>>}> = [];
    let badge = 0;
    const writer = createUnreadBadgeWriter(async total => {
      const done = deferred<boolean>();
      requests.push({total, done});
      const ok = await done.promise;
      if (ok) badge = total;
      return ok;
    }).attach();
    writer.submit(7);
    for (let i = 0; i < 500; i += 1) writer.submit(i);
    writer.submit(2);
    expect(requests.map(request => request.total)).toEqual([7]);
    requests[0]!.done.resolve(true);
    await flush();
    expect(requests.map(request => request.total)).toEqual([7, 2]);
    requests[1]!.done.resolve(true);
    await flush();
    expect(badge).toBe(2);
    writer.dispose();
  });

  it('resets pending account snapshots without issuing unhydrated zero and rejects stale revisions', async () => {
    resetSocialUnread();
    const done = deferred<boolean>();
    const write = vi.fn().mockReturnValueOnce(done.promise).mockResolvedValue(true);
    const connection = createUnreadBadgeWriter(write).attach();
    const off = subscribeSocialUnreadBadgeSnapshot(connection.submit);
    setSocialUnread(8, undefined, 1);
    const oldRevision = getSocialUnreadRevision();
    setSocialUnread(6, undefined, 1);
    resetSocialUnread();
    setSecretUnreadCount(1); // not enough information for the OS badge
    expect(setSocialUnread(99, oldRevision)).toBe(false);
    done.resolve(true);
    await flush();
    expect(write.mock.calls.map(call => call[0])).toEqual([9]);
    connection.retry(); await flush();
    expect(write).toHaveBeenCalledTimes(1);
    setSocialUnread(0, undefined, 0);
    await flush();
    expect(write.mock.calls.map(call => call[0])).toEqual([9, 0]);
    off(); connection.dispose();
  });

  it('fences a superseded native module load and serializes across bridge remounts', async () => {
    const moduleLoad = deferred<void>();
    const transport = vi.fn().mockResolvedValue(true);
    const coordinator = createUnreadBadgeWriter(async (total, current) => {
      await moduleLoad.promise;
      if (!current()) return undefined;
      return transport(total);
    });
    const old = coordinator.attach();
    old.submit(9);
    old.dispose();
    const fresh = coordinator.attach();
    fresh.submit(2);
    old.submit(99); old.retry();
    moduleLoad.resolve();
    await flush();
    expect(transport.mock.calls).toEqual([[2]]);
    fresh.dispose();
  });

  it('a new bridge waits for an already issued native call from its old mount', async () => {
    const oldDone = deferred<boolean>();
    const newDone = deferred<boolean>();
    let badge = 0;
    const native = vi.fn(async (total: number) => {
      const success = await (total === 8 ? oldDone : newDone).promise;
      if (success) badge = total;
      return success;
    });
    const coordinator = createUnreadBadgeWriter(native);
    const old = coordinator.attach();
    old.submit(8); old.dispose();
    const fresh = coordinator.attach();
    fresh.submit(2);
    expect(native.mock.calls.map(call => call[0])).toEqual([8]);
    oldDone.resolve(true); await flush();
    expect(native.mock.calls.map(call => call[0])).toEqual([8, 2]);
    newDone.resolve(true); await flush();
    expect(badge).toBe(2);
    fresh.dispose();
  });

  it('a failed completed call invalidates previously confirmed badge and does not retry without a new signal', async () => {
    const write = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockResolvedValue(true);
    const connection = createUnreadBadgeWriter(write).attach();
    connection.submit(2); await flush();
    connection.submit(7); await flush();
    expect(write.mock.calls.map(call => call[0])).toEqual([2, 7]);
    connection.submit(2); await flush();
    expect(write.mock.calls.map(call => call[0])).toEqual([2, 7, 2]);
    connection.dispose();
  });

  it('uses the native writer once, with real snapshot and foreground subscription cleanup', () => {
    const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
    expect(bridge).toContain('const unreadBadgeWriter = createUnreadBadgeWriter');
    expect(bridge).toContain('if (!isCurrent()) return undefined;');
    expect(bridge).toContain('subscribeSocialUnreadBadgeSnapshot(writer.submit)');
    expect(bridge).toContain('if (activation.observe(state)) writer.retry();');
    expect(bridge).toContain('unsubscribe(); sub.remove(); writer.dispose();');
  });
});
