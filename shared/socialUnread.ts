// Social tab unread badge total with a revision counter.
// Local room updates (socket message, viewed messages, read on another
// device) and the slow server poll both write this total. A poll that
// started before a local change must not overwrite the newer local
// total with its stale server snapshot, so the poll captures the
// revision before fetching and only applies if it is still current.
let total = 0;
let revision = 0;
// False until the first real total lands (server poll, room list or
// a signed out zero). The OS badge must not be written before that:
// the starting zero would clear a real badge on every cold start.
let hydrated = false;
const listeners = new Set<(value: number) => void>();

export function getSocialUnread(): number {
  return total;
}

export function getSocialUnreadRevision(): number {
  return revision;
}

export function isSocialUnreadHydrated(): boolean {
  return hydrated;
}

// Account switch: the old total is not the new account total. Drop
// back to unhydrated so the OS badge keeps its last value until the
// new account poll lands, instead of flashing the old count or zero.
export function resetSocialUnread(): void {
  hydrated = false;
  revision += 1;
  if (total === 0) return;
  total = 0;
  listeners.forEach(listener => listener(total));
}

export function setSocialUnread(value: number, expectedRevision?: number): boolean {
  if (expectedRevision !== undefined && expectedRevision !== revision) return false;
  const wasHydrated = hydrated;
  hydrated = true;
  const next = Math.max(0, Math.floor(value));
  // Bump the revision even when the total is unchanged. This write is
  // newer information than any poll that started before it (the rooms
  // behind the same total may have swapped), so that poll must not
  // apply its older snapshot afterwards.
  revision += 1;
  // First hydration notifies even at the same total, so the OS badge
  // writer learns the zero (or count) is real now.
  if (next === total && wasHydrated) return true;
  total = next;
  listeners.forEach(listener => listener(total));
  return true;
}

export function subscribeSocialUnread(listener: (value: number) => void) {
  listeners.add(listener);
  listener(total);
  return () => { listeners.delete(listener); };
}
