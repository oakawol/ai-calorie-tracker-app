// Pending chat room from a notification tap or deep link.
//
// The tap can land while Social is already focused, so setting the
// pending room notifies listeners at once instead of waiting for the
// next focus or room list refresh. The entry carries the time it was
// set and the account it belongs to. A stale entry expires instead
// of opening a room long after the tap, and an entry from another
// account never opens in this account. Secret taps clear the pending
// room and open Home, so nothing secret ever sits here.
//
// The notification tap handler never sets this itself. It hands the
// room to the bridge, which stamps the signed in account before any
// listener can open it. While the account is still loading on a cold
// start the bridge may hold the room unstamped, but an unstamped
// entry can never open: the guard below rejects it until the bridge
// stamps the loaded account, and a ready signed out state clears it.
// That closes the old bypass where the handler set an unstamped room,
// listeners opened it for whichever account was signed in, and the
// bridge stamp landed after the room was already open.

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
      // An expired entry is gone before the same room check. A
      // fresh tap for that room after the TTL used to match the
      // stale entry, keep its old set time and never notify, so
      // the tap opened nothing. Expired first means the tap below
      // is a new entry with a fresh expiry and a notify.
      live(now);
      // A repeat tap for the same room is a fresh request to
      // open it. It refreshes the expiry and notifies again so
      // Social retries at once instead of keeping the old set
      // time until the entry quietly expires. The account stamp
      // rides the same path and keeps the stamp already held
      // when this call carries none.
      if (roomId && pending?.roomId === roomId) {
        pending = {
          roomId,
          setAt: now,
          ...((accountId || pending.accountId)
            ? { accountId: accountId || pending.accountId }
            : {}),
        };
        notify();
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

// Only an entry stamped with this exact account may open. An
// unstamped cold start hold, an entry from another account and a
// signed out state all stay closed.
export function pendingChatRoomForAccount(
  pending: PendingChatRoom | null,
  accountId: string | null | undefined,
): boolean {
  if (!pending?.accountId) return false;
  return Boolean(accountId) && pending.accountId === accountId;
}
