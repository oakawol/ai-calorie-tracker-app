// Social tab unread badge total with a revision counter.
// Local room updates (socket message, viewed messages, read on another
// device) and the slow server poll both write this total. A poll that
// started before a local change must not overwrite the newer local
// total with its stale server snapshot, so the poll captures the
// revision before fetching and only applies if it is still current.
let total = 0;
let revision = 0;
const listeners = new Set<(value: number) => void>();

export function getSocialUnread(): number {
  return total;
}

export function getSocialUnreadRevision(): number {
  return revision;
}

export function setSocialUnread(value: number, expectedRevision?: number): boolean {
  if (expectedRevision !== undefined && expectedRevision !== revision) return false;
  const next = Math.max(0, Math.floor(value));
  // Bump the revision even when the total is unchanged. This write is
  // newer information than any poll that started before it (the rooms
  // behind the same total may have swapped), so that poll must not
  // apply its older snapshot afterwards.
  revision += 1;
  if (next === total) return true;
  total = next;
  listeners.forEach(listener => listener(total));
  return true;
}

export function subscribeSocialUnread(listener: (value: number) => void) {
  listeners.add(listener);
  listener(total);
  return () => { listeners.delete(listener); };
}
