// Pending chat room from a notification tap or deep link.
//
// The tap can land while Social is already focused, so setting the
// pending room notifies listeners at once instead of waiting for the
// next focus or room list refresh. The entry carries the time it was
// set and the account it belongs to when known. A stale entry expires
// instead of opening a room long after the tap, and an entry from
// another account never opens in this account. Secret taps clear the
// pending room and open Home, so nothing secret ever sits here.

export const PENDING_CHAT_ROOM_TTL_MS = 5 * 60 * 1000;

export interface PendingChatRoom {
  roomId: string;
  setAt: number;
  accountId?: string;
}

export interface PendingChatRoomStore {
  set: (roomId: string | null, accountId?: string | null, now?: number) => void;
  peek: (now?: number) => PendingChatRoom | null;
  consume: (now?: number) => PendingChatRoom | null;
  subscribe: (listener: (pending: PendingChatRoom | null) => void) => () => void;
}

export function createPendingChatRoomStore(ttlMs = PENDING_CHAT_ROOM_TTL_MS): PendingChatRoomStore {
  let pending: PendingChatRoom | null = null;
  const listeners = new Set<(pending: PendingChatRoom | null) => void>();

  const notify = () => {
    listeners.forEach(listener => {
      try { listener(pending); } catch { /* listener only */ }
    });
  };

  const live = (now: number): PendingChatRoom | null => {
    if (pending && now - pending.setAt > ttlMs) pending = null;
    return pending;
  };

  return {
    set(roomId, accountId, now = Date.now()) {
      // The tap listener sets the room first and the bridge stamps
      // the account right after. Same room again only stamps the
      // account, with no second notify and no expiry restart.
      if (roomId && pending?.roomId === roomId) {
        if (accountId) pending = { ...pending, accountId };
        return;
      }
      pending = roomId
        ? { roomId, setAt: now, ...(accountId ? { accountId } : {}) }
        : null;
      notify();
    },
    peek(now = Date.now()) {
      return live(now);
    },
    consume(now = Date.now()) {
      const current = live(now);
      pending = null;
      return current;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

// An entry with no account came from the notification listener, which
// does not know the signed in account. It may open for the current
// account. An entry stamped with another account may not.
export function pendingChatRoomForAccount(
  pending: PendingChatRoom | null,
  accountId: string | null | undefined,
): boolean {
  if (!pending) return false;
  if (!pending.accountId) return true;
  return Boolean(accountId) && pending.accountId === accountId;
}
