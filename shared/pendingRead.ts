// Pending read mark batch for the open room.
//
// Viewed messages and socket arrivals at the bottom both queue here.
// Each queue replaces the pending mark with the newest one and resets
// the short timer, so a burst of twenty arrivals is one read request
// with the newest time and sequence. Leaving or switching rooms
// flushes at once.
//
// Rollback keeps the earliest unconfirmed point per room. The first
// mark in a chain carries the last confirmed read point. If that
// send fails and a newer mark was queued or sent behind it, the
// newer mark still rolls back to the same earliest point, never to
// the failed mark in between. Consecutive failures therefore land
// on the one point the server last confirmed. A success clears the
// chain: the server now holds that mark, so the next failure rolls
// back only to the successful point. A late failure from an older
// send that a newer success already covered rolls nothing back.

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

interface UnconfirmedChain {
  prevReadAt: number;
  prevReadSeq?: number;
  latestAt: number;
  latestSeq?: number;
  inFlight: number;
}

function markAfter(at: number, seq: number | undefined, otherAt: number, otherSeq: number | undefined): boolean {
  if (at !== otherAt) return at > otherAt;
  return (seq ?? 0) > (otherSeq ?? 0);
}

export function createPendingReadBatch(options: {
  send: (mark: PendingReadMark) => Promise<void>;
  onRollback: (mark: PendingReadMark) => void;
  delayMs?: number;
}): PendingReadBatch {
  const delayMs = options.delayMs ?? PENDING_READ_DELAY_MS;
  let pending: PendingReadMark | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  // Earliest unconfirmed rollback point per room, kept across
  // consecutive failures until a send for that room succeeds.
  const unconfirmed = new Map<string, UnconfirmedChain>();
  // Highest successful mark per room, so an older send failing
  // after a newer success cannot roll the read point back.
  const confirmed = new Map<string, { at: number; seq?: number }>();
  // Clear bumps the generation. Sends from before an account switch
  // clear neither roll back nor confirm anything in the new account.
  let generation = 0;

  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const flush = () => {
    clearTimer();
    const mark = pending;
    pending = null;
    if (!mark) return;
    const sentGeneration = generation;
    let chain = unconfirmed.get(mark.roomId);
    if (!chain) {
      chain = {
        prevReadAt: mark.prevReadAt,
        prevReadSeq: mark.prevReadSeq,
        latestAt: mark.at,
        latestSeq: mark.seq,
        inFlight: 0,
      };
      unconfirmed.set(mark.roomId, chain);
    } else if (markAfter(mark.at, mark.seq, chain.latestAt, chain.latestSeq)) {
      chain.latestAt = mark.at;
      chain.latestSeq = mark.seq;
    }
    chain.inFlight += 1;
    let result: Promise<void>;
    try {
      result = options.send(mark);
    } catch {
      result = Promise.reject(new Error('read send failed'));
    }
    void result.then(
      () => {
        if (sentGeneration !== generation) return;
        chain.inFlight = Math.max(0, chain.inFlight - 1);
        const known = confirmed.get(mark.roomId);
        if (!known || markAfter(mark.at, mark.seq, known.at, known.seq)) {
          confirmed.set(mark.roomId, { at: mark.at, seq: mark.seq });
          while (confirmed.size > 50) {
            const oldest = confirmed.keys().next().value;
            if (oldest === undefined) break;
            confirmed.delete(oldest);
          }
        }
        // Success clears the chain once it covers the newest mark
        // sent in it. A still newer send keeps its own chain, with
        // this successful point as its rollback floor.
        if (!markAfter(chain.latestAt, chain.latestSeq, mark.at, mark.seq)) {
          unconfirmed.delete(mark.roomId);
        } else {
          chain.prevReadAt = mark.at;
          chain.prevReadSeq = mark.seq;
        }
        // A pending newer mark now rolls back to this confirmed
        // point, not to the earliest point before it.
        if (pending?.roomId === mark.roomId
          && markAfter(pending.at, pending.seq, mark.at, mark.seq)) {
          pending = { ...pending, prevReadAt: mark.at, prevReadSeq: mark.seq };
        }
      },
      () => {
        if (sentGeneration !== generation) return;
        chain.inFlight = Math.max(0, chain.inFlight - 1);
        const known = confirmed.get(mark.roomId);
        if (known && !markAfter(mark.at, mark.seq, known.at, known.seq)) {
          // A newer success already covers this mark.
          if (!markAfter(chain.latestAt, chain.latestSeq, known.at, known.seq)) {
            unconfirmed.delete(mark.roomId);
          }
          return;
        }
        if (pending?.roomId === mark.roomId) {
          // The pending mark will send the newer point. It carries
          // the earliest unconfirmed rollback point with it, so
          // its own failure lands there in one rollback.
          pending = {
            ...pending,
            prevReadAt: chain.prevReadAt,
            prevReadSeq: chain.prevReadSeq,
          };
          return;
        }
        if (chain.inFlight > 0) {
          // A newer send is still out. Its success clears the
          // chain and its failure rolls back to the earliest
          // point, so this older failure waits for that verdict.
          return;
        }
        // Final failure in the chain. Roll back to the earliest
        // unconfirmed point, and keep the chain until a success
        // so a retry queued with a later prev point still lands
        // on the same earliest point if it fails too.
        options.onRollback({
          ...mark,
          at: chain.latestAt,
          seq: chain.latestSeq,
          prevReadAt: chain.prevReadAt,
          prevReadSeq: chain.prevReadSeq,
        });
      },
    );
  };

  return {
    queue(mark) {
      // Keep the rollback point from the first mark in this batch
      // for the same room. A mark queued behind an unconfirmed
      // chain inherits that chain earliest point. Later arrivals
      // only move the mark forward.
      const chain = unconfirmed.get(mark.roomId);
      const known = confirmed.get(mark.roomId);
      const prev = pending && pending.roomId === mark.roomId
        ? { prevReadAt: pending.prevReadAt, prevReadSeq: pending.prevReadSeq }
        : chain && (!known || markAfter(mark.at, mark.seq, known.at, known.seq))
          ? { prevReadAt: chain.prevReadAt, prevReadSeq: chain.prevReadSeq }
          : { prevReadAt: mark.prevReadAt, prevReadSeq: mark.prevReadSeq };
      pending = { ...mark, ...prev };
      clearTimer();
      timer = setTimeout(flush, delayMs);
    },
    flush,
    clear() {
      clearTimer();
      pending = null;
      unconfirmed.clear();
      confirmed.clear();
      generation += 1;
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
