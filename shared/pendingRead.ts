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
//
// The rollback floor only ever moves forward. A prev point ahead of
// every mark sent or queued in the chain cannot be optimistic from
// this chain: another device or a refresh confirmed it, so it is
// the highest known floor and no failure order may roll back past
// it. A prev point at or behind the newest chain mark is the
// optimistic point of a send that may still fail, so it never
// raises the floor.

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
  // Resend the highest failed mark per room, for foreground
  // and socket reconnect. Hole blocked marks never retry:
  // resending one would jump the unseen hole again. Returns
  // the marks requeued so the caller can re-advance its
  // optimistic read point for the open room.
  retryFailed: (roomId?: string) => PendingReadMark[];
}

interface UnconfirmedChain {
  prevReadAt: number;
  prevReadSeq?: number;
  latestAt: number;
  latestSeq?: number;
  inFlight: number;
  // Highest failed mark not yet rolled back or covered by a
  // success. A newer mark can fail while an older send is still
  // out; when that older send then succeeds, the failed newer
  // mark still rolls back, to the successful point.
  failedAt?: number;
  failedSeq?: number;
  // An unseen hole was found while a send was in flight. The
  // send cannot be recalled, so its success must not confirm
  // the mark locally: the chain settles as a rollback to the
  // floor, and the mark stays blocked from retry until the
  // caller queues a fresh gated mark past the hole.
  holeBlocked?: boolean;
  // Highest failed mark kept after its rollback ran, so a
  // foreground or socket retry can resend it. Cleared by a
  // covering success or a newer queued mark.
  retryAt?: number;
  retrySeq?: number;
  // The rollback for this chain already ran through a pending
  // clear, so the in flight settle must not roll back twice.
  rollbackConsumed?: boolean;
}

function markAfter(at: number, seq: number | undefined, otherAt: number, otherSeq: number | undefined): boolean {
  if (at !== otherAt) return at > otherAt;
  return (seq ?? 0) > (otherSeq ?? 0);
}

interface ReadPoint { at: number; seq?: number }

function laterPoint(a: ReadPoint, b: ReadPoint): ReadPoint {
  return markAfter(b.at, b.seq, a.at, a.seq) ? b : a;
}

export function createPendingReadBatch(options: {
  send: (mark: PendingReadMark, isCurrent: () => boolean) => Promise<void>;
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

  // Roll back once a chain settles: nothing in flight, nothing
  // pending for the room, and a failed mark no success covered.
  // The floor is the highest confirmed point the chain knows,
  // and it only ever moved forward. The chain itself stays, so
  // a retry that fails again lands on the same floor.
  const settleChain = (roomId: string, chain: UnconfirmedChain) => {
    if (unconfirmed.get(roomId) !== chain) return;
    if (chain.inFlight > 0 || pending?.roomId === roomId) return;
    if (chain.failedAt === undefined) return;
    const known = confirmed.get(roomId);
    if (known && !markAfter(chain.failedAt, chain.failedSeq, known.at, known.seq)) {
      chain.failedAt = undefined;
      chain.failedSeq = undefined;
      return;
    }
    const failedAt = chain.failedAt;
    const failedSeq = chain.failedSeq;
    chain.failedAt = undefined;
    chain.failedSeq = undefined;
    if (!chain.holeBlocked) {
      chain.retryAt = failedAt;
      chain.retrySeq = failedSeq;
    }
    if (chain.rollbackConsumed) return;
    options.onRollback({
      roomId,
      at: failedAt,
      seq: failedSeq,
      prevReadAt: chain.prevReadAt,
      prevReadSeq: chain.prevReadSeq,
    });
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
    } else {
      // A prev point ahead of the newest sent mark was confirmed
      // outside this chain. Raise the floor to it before this send
      // can fail, so every failure order lands on it or later.
      if (markAfter(mark.prevReadAt, mark.prevReadSeq, chain.latestAt, chain.latestSeq)) {
        const floor = laterPoint(
          { at: chain.prevReadAt, seq: chain.prevReadSeq },
          { at: mark.prevReadAt, seq: mark.prevReadSeq },
        );
        chain.prevReadAt = floor.at;
        chain.prevReadSeq = floor.seq;
      }
      if (markAfter(mark.at, mark.seq, chain.latestAt, chain.latestSeq)) {
        chain.latestAt = mark.at;
        chain.latestSeq = mark.seq;
      }
    }
    chain.inFlight += 1;
    let result: Promise<void>;
    try {
      result = options.send(mark, () => sentGeneration === generation);
    } catch {
      result = Promise.reject(new Error('read send failed'));
    }
    // A covering success can retire this chain while older requests
    // are still out. Their callbacks must never delete its replacement.
    void result.then(
      () => {
        if (sentGeneration !== generation || unconfirmed.get(mark.roomId) !== chain) return;
        chain.inFlight = Math.max(0, chain.inFlight - 1);
        if (chain.holeBlocked) {
          if (chain.failedAt === undefined
            || markAfter(mark.at, mark.seq, chain.failedAt, chain.failedSeq)) {
            chain.failedAt = mark.at;
            chain.failedSeq = mark.seq;
          }
          settleChain(mark.roomId, chain);
          return;
        }
        if (chain.retryAt !== undefined
          && !markAfter(chain.retryAt, chain.retrySeq, mark.at, mark.seq)) {
          chain.retryAt = undefined;
          chain.retrySeq = undefined;
        }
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
          const floor = laterPoint(
            { at: chain.prevReadAt, seq: chain.prevReadSeq },
            { at: mark.at, seq: mark.seq },
          );
          chain.prevReadAt = floor.at;
          chain.prevReadSeq = floor.seq;
        }
        // A pending newer mark now rolls back to this confirmed
        // point, not to the earliest point before it. Forward only:
        // a pending prev already ahead of this success was
        // confirmed elsewhere and stays.
        if (pending?.roomId === mark.roomId
          && markAfter(pending.at, pending.seq, mark.at, mark.seq)) {
          const floor = laterPoint(
            { at: pending.prevReadAt, seq: pending.prevReadSeq },
            { at: mark.at, seq: mark.seq },
          );
          pending = { ...pending, prevReadAt: floor.at, prevReadSeq: floor.seq };
        }
        settleChain(mark.roomId, chain);
      },
      () => {
        if (sentGeneration !== generation || unconfirmed.get(mark.roomId) !== chain) return;
        chain.inFlight = Math.max(0, chain.inFlight - 1);
        if (chain.holeBlocked) {
          if (chain.failedAt === undefined
            || markAfter(mark.at, mark.seq, chain.failedAt, chain.failedSeq)) {
            chain.failedAt = mark.at;
            chain.failedSeq = mark.seq;
          }
          settleChain(mark.roomId, chain);
          return;
        }
        const known = confirmed.get(mark.roomId);
        if (known && !markAfter(mark.at, mark.seq, known.at, known.seq)) {
          // A newer success already covers this mark.
          if (!markAfter(chain.latestAt, chain.latestSeq, known.at, known.seq)) {
            unconfirmed.delete(mark.roomId);
          } else {
            const floor = laterPoint(
              { at: chain.prevReadAt, seq: chain.prevReadSeq },
              known,
            );
            chain.prevReadAt = floor.at;
            chain.prevReadSeq = floor.seq;
          }
          // This covered failure may be the last send out while a
          // newer failed mark still waits for its rollback.
          settleChain(mark.roomId, chain);
          return;
        }
        if (chain.failedAt === undefined
          || markAfter(mark.at, mark.seq, chain.failedAt, chain.failedSeq)) {
          chain.failedAt = mark.at;
          chain.failedSeq = mark.seq;
        }
        if (pending?.roomId === mark.roomId) {
          // The pending mark will send the newer point. It carries
          // the earliest unconfirmed rollback point with it, so
          // its own failure lands there in one rollback. Forward
          // only: a pending prev ahead of every sent mark was
          // confirmed elsewhere, raises the chain floor, and is
          // never overwritten back to the earliest point.
          if (markAfter(pending.prevReadAt, pending.prevReadSeq, chain.latestAt, chain.latestSeq)) {
            const floor = laterPoint(
              { at: chain.prevReadAt, seq: chain.prevReadSeq },
              { at: pending.prevReadAt, seq: pending.prevReadSeq },
            );
            chain.prevReadAt = floor.at;
            chain.prevReadSeq = floor.seq;
          }
          const floor = laterPoint(
            { at: chain.prevReadAt, seq: chain.prevReadSeq },
            markAfter(pending.prevReadAt, pending.prevReadSeq, chain.latestAt, chain.latestSeq)
              ? { at: pending.prevReadAt, seq: pending.prevReadSeq }
              : { at: chain.prevReadAt, seq: chain.prevReadSeq },
          );
          pending = { ...pending, prevReadAt: floor.at, prevReadSeq: floor.seq };
          return;
        }
        // Another send may still be out, older or newer. Its
        // verdict decides the floor: a covering success cancels
        // the rollback, a lower success becomes the floor, and
        // another failure keeps the earliest floor. Settle only
        // when nothing is in flight or pending.
        settleChain(mark.roomId, chain);
      },
    );
  };

  return {
    queue(mark) {
      // A fresh queued mark is gated by the caller: contiguous
      // viewed messages, or a socket arrival with no hole. It
      // can start a fresh chain after a hole invalidated old sends.
      const queuedChain = unconfirmed.get(mark.roomId);
      if (queuedChain && !queuedChain.holeBlocked) {
        queuedChain.rollbackConsumed = false;
        if (queuedChain.retryAt !== undefined
          && !markAfter(queuedChain.retryAt, queuedChain.retrySeq, mark.at, mark.seq)) {
          queuedChain.retryAt = undefined;
          queuedChain.retrySeq = undefined;
        }
      }
      // Keep the rollback point from the first mark in this batch
      // for the same room. A mark queued behind an unconfirmed
      // chain inherits that chain earliest point. Later arrivals
      // only move the mark forward.
      const chain = unconfirmed.get(mark.roomId);
      const known = confirmed.get(mark.roomId);
      const sameRoomPending = pending?.roomId === mark.roomId ? pending : null;
      // Newest point this chain has sent or queued. An incoming
      // prev ahead of it was confirmed outside the chain and is
      // the highest floor; an incoming prev at or behind it is
      // optimistic and must not raise the floor.
      let newest: ReadPoint | null = chain
        ? { at: chain.latestAt, seq: chain.latestSeq }
        : null;
      if (sameRoomPending) {
        newest = newest
          ? laterPoint(newest, { at: sameRoomPending.at, seq: sameRoomPending.seq })
          : { at: sameRoomPending.at, seq: sameRoomPending.seq };
      }
      const externalPrev = newest
        && markAfter(mark.prevReadAt, mark.prevReadSeq, newest.at, newest.seq)
        ? { at: mark.prevReadAt, seq: mark.prevReadSeq }
        : null;
      if (chain && externalPrev) {
        const floor = laterPoint(
          { at: chain.prevReadAt, seq: chain.prevReadSeq },
          externalPrev,
        );
        chain.prevReadAt = floor.at;
        chain.prevReadSeq = floor.seq;
      }
      let floor: ReadPoint;
      if (sameRoomPending) {
        floor = { at: sameRoomPending.prevReadAt, seq: sameRoomPending.prevReadSeq };
        if (chain) {
          floor = laterPoint(floor, { at: chain.prevReadAt, seq: chain.prevReadSeq });
        }
      } else if (chain && (!known || markAfter(mark.at, mark.seq, known.at, known.seq))) {
        floor = { at: chain.prevReadAt, seq: chain.prevReadSeq };
      } else {
        floor = { at: mark.prevReadAt, seq: mark.prevReadSeq };
      }
      if (externalPrev) floor = laterPoint(floor, externalPrev);
      // Preserve the rollback floor while detaching the invalidated sends.
      // A late result must not confirm or retry a mark across the hole.
      if (chain?.holeBlocked) unconfirmed.delete(mark.roomId);
      pending = { ...mark, prevReadAt: floor.at, prevReadSeq: floor.seq };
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
      // Clearing a pending mark for an unseen hole must roll the
      // caller optimistic mark back to the prev point. Dropping
      // it silently left the in memory mark ahead of the hole,
      // so nothing at or below it was ever queued again after
      // the hole loaded. The chain failed state is consumed by
      // this one rollback so it cannot roll back twice.
      const chain = unconfirmed.get(roomId);
      // The gap may surface after a failure has already rolled back.
      // Discard that retry even if a later gated mark is below it.
      if (chain) {
        chain.retryAt = undefined;
        chain.retrySeq = undefined;
      }
      if (chain && chain.inFlight > 0) {
        // A send is already out and cannot be recalled. Block
        // the chain so its success settles as a rollback to
        // the floor instead of confirming a mark that jumped
        // the hole, and so retry never resends it.
        chain.holeBlocked = true;
        if (chain.failedAt === undefined
          || markAfter(chain.latestAt, chain.latestSeq, chain.failedAt, chain.failedSeq)) {
          chain.failedAt = chain.latestAt;
          chain.failedSeq = chain.latestSeq;
        }
      }
      if (pending?.roomId === roomId) {
        clearTimer();
        const cleared = pending;
        pending = null;
        if (chain) {
          if (chain.inFlight > 0) {
            // This rollback covers the in flight mark too. Its
            // settle must not roll back a second time.
            chain.rollbackConsumed = true;
          } else {
            chain.failedAt = undefined;
            chain.failedSeq = undefined;
          }
        }
        options.onRollback(cleared);
        return;
      }
      // No pending mark for this room. A failed chain for it
      // still settles, even while another room mark is pending.
      // An in flight hole blocked chain settles when its send
      // lands, through the success and failure paths above.
      if (chain) settleChain(roomId, chain);
    },
    retryFailed(roomId) {
      const requeued: PendingReadMark[] = [];
      for (const [chainRoomId, chain] of [...unconfirmed.entries()]) {
        if (roomId && chainRoomId !== roomId) continue;
        const failedAt = chain.failedAt ?? chain.retryAt;
        const failedSeq = chain.failedAt !== undefined ? chain.failedSeq : chain.retrySeq;
        if (chain.holeBlocked || failedAt === undefined) continue;
        if (chain.inFlight > 0 || pending?.roomId === chainRoomId) continue;
        const known = confirmed.get(chainRoomId);
        if (known && !markAfter(failedAt, failedSeq, known.at, known.seq)) {
          chain.failedAt = undefined;
          chain.failedSeq = undefined;
          chain.retryAt = undefined;
          chain.retrySeq = undefined;
          continue;
        }
        const mark: PendingReadMark = {
          roomId: chainRoomId,
          at: failedAt,
          seq: failedSeq,
          prevReadAt: chain.prevReadAt,
          prevReadSeq: chain.prevReadSeq,
        };
        chain.failedAt = undefined;
        chain.failedSeq = undefined;
        chain.retryAt = undefined;
        chain.retrySeq = undefined;
        chain.rollbackConsumed = false;
        requeued.push(mark);
      }
      // One pending slot: queue the newest requeued mark and
      // flush the rest through it in order. Each queue keeps
      // its own room floor through the chain logic.
      for (const mark of requeued) {
        if (pending && pending.roomId !== mark.roomId) flush();
        pending = mark;
      }
      if (requeued.length) flush();
      return requeued;
    },
    peek() {
      return pending;
    },
  };
}
