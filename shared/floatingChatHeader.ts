export interface FloatingChatHeaderLayout {
  backSize: number;
  avatarSize: number;
  pillHeight: number;
  actionSize: number;
  sideWidth: number;
  namePillHeight: number;
  actionTop: number;
  paddingHorizontal: number;
  pillGap: number;
  actionOverlap: number;
  actionGap: number;
  backIconSize: number;
  actionIconSize: number;
  nameFontSize: number;
  statusFontSize: number;
}

export function floatingChatHeaderLayout(width: number): FloatingChatHeaderLayout {
  const wide = width >= 410;
  const compact = width < 380;
  const avatarSize = compact ? 58 : 60;
  const actionSize = wide ? 46 : 44;
  const actionGap = 4;
  const namePillHeight = 28;
  return {
    backSize: actionSize,
    avatarSize,
    pillHeight: avatarSize + namePillHeight + 24,
    actionSize,
    sideWidth: actionSize * 2 + actionGap,
    namePillHeight,
    actionTop: (avatarSize - actionSize) / 2,
    paddingHorizontal: wide ? 16 : compact ? 8 : 12,
    pillGap: 2,
    actionOverlap: 0,
    actionGap,
    backIconSize: 25,
    actionIconSize: 22,
    nameFontSize: wide ? 16 : 15.5,
    statusFontSize: wide ? 13.5 : compact ? 12.5 : 13,
  };
}

export function directChatPeer<T extends { userId: string }>(
  room: { memberCount: number; members: readonly T[] }, me: string,
): T | undefined {
  // A two-person room's header represents the actual peer, even if a
  // shared room icon exists. Never show the signed-in user's own photo.
  if (!me || room.memberCount !== 2) return undefined;
  return room.members.find(member => !!member.userId && member.userId !== me);
}

export function floatingChatHeaderClearance(width: number, safeTop: number): number {
  const layout = floatingChatHeaderLayout(width);
  return safeTop + 8 + layout.pillHeight + 12;
}

export function floatingChatGlass(dark: boolean, wallpaper: boolean, customTheme = false) {
  if (wallpaper) {
    return {
      circle: 'rgba(255,255,255,0.10)',
      pill: 'rgba(255,255,255,0.09)',
      composer: dark ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.68)',
      border: 'rgba(255,255,255,0.22)',
      text: '#FFFFFF',
      muted: 'rgba(255,255,255,0.88)',
      gradient: ['rgba(0,0,0,0.32)', 'rgba(0,0,0,0.10)', 'rgba(0,0,0,0)'] as const,
    };
  }
  if (dark) {
    return {
      circle: customTheme ? 'rgba(255,255,255,0.08)' : '#1B1B1B',
      pill: customTheme ? 'rgba(255,255,255,0.07)' : '#19191B',
      composer: customTheme ? 'rgba(255,255,255,0.08)' : '#19191B',
      border: 'rgba(255,255,255,0.18)',
      text: '#FFFFFF',
      muted: '#B8B8BD',
      gradient: ['rgba(0,0,0,0.32)', 'rgba(0,0,0,0.10)', 'rgba(0,0,0,0)'] as const,
    };
  }
  return {
    circle: customTheme ? 'rgba(255,255,255,0.68)' : '#F4F4F6',
    pill: customTheme ? 'rgba(255,255,255,0.64)' : '#FFFFFF',
    composer: customTheme ? 'rgba(255,255,255,0.72)' : '#FFFFFF',
    border: 'rgba(15,15,25,0.11)',
    text: '#0C0C12',
    muted: '#454556',
    gradient: ['rgba(255,255,255,0.46)', 'rgba(255,255,255,0.20)', 'rgba(255,255,255,0)'] as const,
  };
}
