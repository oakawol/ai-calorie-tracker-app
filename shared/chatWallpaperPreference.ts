/** Presentation only: shared wallpaper data remains on the room. */
export type RoomWallpaperPreference = { mode: 'clean' | 'shared'; dimness: number; animation: boolean };
export type LegacyWallpaperPreference = { kind?: string; id?: string; showShared?: boolean };
export type WallpaperSelection =
  | { kind: 'clean' }
  | { kind: 'shared' }
  | { kind: 'preset'; id: string }
  | { kind: 'photo'; base64: string };

export function roomWallpaperPreferenceKey(account: string, roomId: string): string {
  return `reshape.chatWallpaper.room:${encodeURIComponent(account)}:${encodeURIComponent(roomId)}`;
}
export function readRoomWallpaperPreference(raw: string | null): RoomWallpaperPreference | null {
  try {
    const value = raw ? JSON.parse(raw) : null;
    if (!value || (value.mode !== 'clean' && value.mode !== 'shared')) return null;
    return {
      mode: value.mode,
      dimness: typeof value.dimness === 'number' && Number.isFinite(value.dimness) ? Math.min(1, Math.max(0, value.dimness)) : 0,
      animation: value.animation !== false,
    };
  } catch { return null; }
}
export function sharedWallpaperVisible(
  local: RoomWallpaperPreference | null,
  legacy: LegacyWallpaperPreference | null,
  shared: { kind?: string; id?: string } | null | undefined,
): boolean {
  if (local) return local.mode === 'shared';
  if (typeof legacy?.showShared === 'boolean') return legacy.showShared === true;
  // Existing photos and legacy themes retain their old default. New versioned
  // presets can appear on a recipient's updated phone without another tap.
  return shared?.kind === 'preset' && !!shared.id?.startsWith('premium-');
}
export function selectionWritesShared(selection: WallpaperSelection): boolean {
  return selection.kind === 'preset' || selection.kind === 'photo';
}
