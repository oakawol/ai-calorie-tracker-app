export const TABLET_LANDSCAPE_MIN_WIDTH = 700;
export const TABLET_CONTENT_MAX_WIDTH = 1180;
export const TABLET_NAVBAR_MAX_WIDTH = 760;
export const TABLET_COLUMN_GAP = 24;

export function isTabletLandscape(width: number, height: number, platform?: string): boolean {
  return platform !== 'web'
    && width >= TABLET_LANDSCAPE_MIN_WIDTH
    && width > height;
}

export function tabletContentWidth(width: number): number {
  return Math.min(width, TABLET_CONTENT_MAX_WIDTH);
}

export function tabletNavbarWidth(width: number): number {
  return Math.min(Math.max(0, width - 32), TABLET_NAVBAR_MAX_WIDTH);
}

export function tabletNavbarLeft(width: number): number {
  return Math.max(16, (width - tabletNavbarWidth(width)) / 2);
}
