// Social unread counts with a revision counter.
//
// Normal unread and secret unread are tracked apart. The displayed
// Social tab total and the OS badge are normal plus secret, added
// exactly once in displayedTotal below. The same secret count also
// shows beside AI Coach as if it were Coach unread, so the source
// stays hidden and no lock or secret wording shows in normal mode.
// Local room updates (socket message, viewed messages, read on
// another device) and the slow server poll both write these counts.
// A poll or bridge lookup that started before a local change must
// not overwrite the newer local counts with its stale snapshot, so
// it captures the revision before fetching and only applies if the
// revision is still current. Reading a secret room clears its share
// through the same room updates. Unlocking alone clears nothing.
let normalTotal = 0;
let secretCount = 0;
let revision = 0;
// False until the first real total lands (server poll, room list or
// a signed out zero). The OS badge must not be written before that:
// the starting zero would clear a real badge on every cold start.
let hydrated = false;
const listeners = new Set<(value: number) => void>();
const secretListeners = new Set<(value: number) => void>();
// Native badge reconciliation needs same-total authoritative refreshes and
// resets. Keep them separate so the ordinary navigation UI does not rerender.
const badgeListeners = new Set<(value: number | null) => void>();
function notifyBadgeSnapshot(): void {
  badgeListeners.forEach(listener => listener(hydrated ? displayedTotal() : null));
}

function displayedTotal(): number {
  return normalTotal + secretCount;
}

function cleanCount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

// Displayed total for the Social tab and the OS badge.
export function getSocialUnread(): number {
  return displayedTotal();
}

export function getNormalSocialUnread(): number {
  return normalTotal;
}

export function getSecretUnreadCount(): number {
  return secretCount;
}

export function getSocialUnreadRevision(): number {
  return revision;
}

export function isSocialUnreadHydrated(): boolean {
  return hydrated;
}

function notifyDisplayed(previous: number, force = false): void {
  const next = displayedTotal();
  if (!force && next === previous) return;
  listeners.forEach(listener => listener(next));
}

function notifySecretCount(previous: number): void {
  if (secretCount === previous) return;
  secretListeners.forEach(listener => listener(secretCount));
}

// Account switch or sign out: the old counts are not the new
// account counts. Drop back to unhydrated so the OS badge keeps its
// last value until the new account poll lands, instead of flashing
// the old count or zero. Both counts clear, so one account never
// shows the previous account number beside AI Coach either.
export function resetSocialUnread(): void {
  hydrated = false;
  revision += 1;
  const previousDisplayed = displayedTotal();
  const previousSecret = secretCount;
  normalTotal = 0;
  secretCount = 0;
  notifySecretCount(previousSecret);
  notifyDisplayed(previousDisplayed);
  notifyBadgeSnapshot();
}

// Writes the normal total and, when given, the secret count. An
// undefined secret count keeps the current one, which covers older
// servers whose unread poll has no secret count yet. The secret
// count is never folded into the normal value by callers, so the
// displayed sum can never double count it.
export function setSocialUnread(value: number, expectedRevision?: number, nextSecretCount?: number): boolean {
  if (expectedRevision !== undefined && expectedRevision !== revision) return false;
  const wasHydrated = hydrated;
  hydrated = true;
  const previousDisplayed = displayedTotal();
  const previousSecret = secretCount;
  normalTotal = cleanCount(value);
  if (nextSecretCount !== undefined) secretCount = cleanCount(nextSecretCount);
  // Bump the revision even when nothing moved. This write is newer
  // information than any poll that started before it (the rooms
  // behind the same total may have swapped), so that poll must not
  // apply its older snapshot afterwards.
  revision += 1;
  notifySecretCount(previousSecret);
  // First hydration notifies even at the same total, so the OS badge
  // writer learns the zero (or count) is real now.
  notifyDisplayed(previousDisplayed, !wasHydrated);
  notifyBadgeSnapshot();
  return true;
}

// Direct secret count update from a fresh room list, for example
// the notification bridge lookup while the person is on another
// tab. Same revision rule as the total, so a stale lookup cannot
// revive a count that reading already cleared. It does not hydrate
// the OS badge on its own, because the normal total may not have
// landed yet and writing secret alone would clear a real badge.
export function setSecretUnreadCount(value: number, expectedRevision?: number): boolean {
  if (expectedRevision !== undefined && expectedRevision !== revision) return false;
  const previousDisplayed = displayedTotal();
  const previousSecret = secretCount;
  secretCount = cleanCount(value);
  revision += 1;
  notifySecretCount(previousSecret);
  notifyDisplayed(previousDisplayed);
  notifyBadgeSnapshot();
  return true;
}

export function subscribeSocialUnread(listener: (value: number) => void) {
  listeners.add(listener);
  listener(displayedTotal());
  return () => { listeners.delete(listener); };
}

export function subscribeSecretUnreadCount(listener: (value: number) => void) {
  secretListeners.add(listener);
  listener(secretCount);
  return () => { secretListeners.delete(listener); };
}

export function subscribeSocialUnreadBadgeSnapshot(listener: (value: number | null) => void) {
  badgeListeners.add(listener);
  listener(hydrated ? displayedTotal() : null);
  return () => { badgeListeners.delete(listener); };
}
