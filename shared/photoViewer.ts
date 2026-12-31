// Full screen photo viewer rules kept pure so they can be tested.
// A single chat photo used to open with no album at all so the
// previous and next arrows never showed. The viewer now walks
// every loaded chat photo when the tapped photo is not part of a
// real album. A real album keeps its own set and order.
// One touch must move at most one photo. The arrow press and the
// pan release can both fire for the same finger. Navigation is
// debounced and a swipe needs clear horizontal travel.
// The tap that opens the viewer can land on the viewer itself
// and hide the controls straight away. Taps inside a short grace
// window after opening never toggle the controls.

export interface ViewerPhoto {
  id: string;
  kind?: string;
  deleted?: boolean;
  createdAt?: number;
  albumIndex?: number;
}

export const VIEWER_NAV_DEBOUNCE_MS = 400;
export const VIEWER_CONTROLS_GRACE_MS = 450;
export const VIEWER_SWIPE_MIN_DX = 64;

export function buildViewerAlbum<T extends ViewerPhoto>(
  message: T,
  album: readonly T[] | undefined,
  loaded: readonly T[],
  explicitAlbum = false,
): T[] | undefined {
  const realAlbum = album && (explicitAlbum || album.length > 1)
    ? [...album].filter(item => item.kind === 'image' && !item.deleted)
    : null;
  if (realAlbum && (explicitAlbum || realAlbum.length > 1) && realAlbum.some(item => item.id === message.id)) {
    return realAlbum;
  }
  const seen = new Set<string>();
  const chatPhotos = loaded.filter(item => {
    if (item.kind !== 'image' || item.deleted || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  }).sort(
    (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.id.localeCompare(b.id),
  );
  if (chatPhotos.length > 1 && chatPhotos.some(item => item.id === message.id)) {
    return chatPhotos;
  }
  return realAlbum && realAlbum.length ? realAlbum : undefined;
}

// Batch-only lookup for gallery pages. Preserve Array.find's first-match
// semantics even if a history snapshot contains duplicate IDs.
export function createViewerMessageLookup<T extends { id: string }>(rows: readonly T[]): (id: string) => T | undefined {
  const byId = new Map<string, T>();
  for (const row of rows) {
    const id = row.id;
    if (!byId.has(id)) byId.set(id, row);
  }
  return id => byId.get(id);
}

export function viewerIndex<T extends ViewerPhoto>(
  album: readonly T[] | undefined,
  messageId: string,
): number {
  if (!album?.length) return -1;
  return album.findIndex(item => item.id === messageId);
}

export function viewerCanPrev<T extends ViewerPhoto>(
  album: readonly T[] | undefined,
  messageId: string,
): boolean {
  return viewerIndex(album, messageId) > 0;
}

export function viewerCanNext<T extends ViewerPhoto>(
  album: readonly T[] | undefined,
  messageId: string,
): boolean {
  const index = viewerIndex(album, messageId);
  return index >= 0 && !!album && index < album.length - 1;
}

export function viewerSwipeDirection(dx: number, dy: number): 1 | -1 | 0 {
  if (Math.abs(dx) < VIEWER_SWIPE_MIN_DX) return 0;
  if (Math.abs(dx) <= Math.abs(dy) * 1.4) return 0;
  return dx < 0 ? 1 : -1;
}

export function viewerNavAllowed(lastNavAt: number, now: number): boolean {
  return now - lastNavAt >= VIEWER_NAV_DEBOUNCE_MS;
}

export function viewerControlsToggleAllowed(openedAt: number, now: number): boolean {
  return now - openedAt >= VIEWER_CONTROLS_GRACE_MS;
}
