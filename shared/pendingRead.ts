// Pending read mark batch for the open room.
//
// Viewed messages and socket arrivals at the bottom both queue here.
// Each queue replaces the pending mark with the newest one and resets
// the short timer, so a burst of twenty arrivals is one read request
// with the newest time and sequence. Leaving or switching rooms
// flushes at once. A failed send rolls the in memory mark back
// through the caller callback, and the previous values carried on
// the first queued mark are the ones restored.

export const PENDING_READ_DELAY_MS = 450;

export interface PendingReadMark {
  roomId: string;
  at: number;
  seq?: number;
  prevReadAt: number;
  prevReadSeq?: number;
}

export interface PendingReadBatch {
  queue: (mark: PendingReadMark) => void;
  flush: () => void;
  clear: () => void;
  clearIfRoom: (roomId: string) => void;
  peek: () => PendingReadMark | null;
}

export function createPendingReadBatch(options: {
  send: (mark: PendingReadMark) => Promise<void>;
  onRollback: (mark: PendingReadMark) => void;
  delayMs?: number;
}): PendingReadBatch {
  const delayMs = options.delayMs ?? PENDING_READ_DELAY_MS;
  let pending: PendingReadMark | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const flush = () => {
    clearTimer();
    const mark = pending;
    pending = null;
    if (!mark) return;
    void options.send(mark).catch(() => options.onRollback(mark));
  };

  return {
    queue(mark) {
      // Keep the rollback point from the first mark in this batch
      // for the same room. Later arrivals only move the mark forward.
      pending = pending && pending.roomId === mark.roomId
        ? { ...mark, prevReadAt: pending.prevReadAt, prevReadSeq: pending.prevReadSeq }
        : mark;
      clearTimer();
      timer = setTimeout(flush, delayMs);
    },
    flush,
    clear() {
      clearTimer();
      pending = null;
    },
    clearIfRoom(roomId) {
      if (pending?.roomId !== roomId) return;
      clearTimer();
      pending = null;
    },
    peek() {
      return pending;
    },
  };
}
