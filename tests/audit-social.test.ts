import { expect, it } from 'vitest';
import { createPendingReadBatch, type PendingReadMark } from '../shared/pendingRead';

it('drops a failed receipt when an unread gap surfaces after rollback', async () => {
  const sent: number[] = [];
  const batch = createPendingReadBatch({
    send: mark => {
      sent.push(mark.at);
      return mark.at === 9 ? Promise.reject(new Error('offline')) : Promise.resolve();
    },
    onRollback: () => {},
  });
  batch.queue({ roomId: 'room', at: 9, prevReadAt: 1 });
  batch.flush();
  await Promise.resolve();
  batch.clearIfRoom('room');
  expect(batch.retryFailed()).toEqual([]);
  // Viewing only part of the gap must not revive the stale receipt.
  batch.queue({ roomId: 'room', at: 4, prevReadAt: 1 });
  batch.flush();
  await Promise.resolve();
  expect(batch.retryFailed()).toEqual([]);
  expect(sent).toEqual([9, 4]);
});

it.each(['success', 'failure'])('ignores late %s after a newer receipt retired the chain', async outcome => {
  const rollbacks: PendingReadMark[] = [];
  let finishFirst!: () => void;
  const batch = createPendingReadBatch({
    send: mark => {
      if (mark.at === 1) return new Promise<void>((resolve, reject) => {
        finishFirst = outcome === 'success' ? resolve : () => reject(new Error('late'));
      });
      return mark.at === 2 ? Promise.resolve() : Promise.reject(new Error('offline'));
    },
    onRollback: mark => { rollbacks.push(mark); },
  });
  const send = (at: number) => {
    batch.queue({ roomId: 'room', at, prevReadAt: at - 1 });
    batch.flush();
  };
  send(1);
  send(2);
  await Promise.resolve();
  batch.queue({ roomId: 'room', at: 3, prevReadAt: 2 });
  finishFirst();
  batch.flush();
  await Promise.resolve();
  expect(rollbacks).toEqual([expect.objectContaining({ at: 3, prevReadAt: 2 })]);
  expect(batch.retryFailed().map(mark => mark.at)).toEqual([3]);
});
