export interface FloatingChatHeaderLayout {
  backSize: number;
  avatarSize: number;
  pillHeight: number;
  actionSize: number;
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
  if (width >= 410) {
    return {
      backSize: 52,
      avatarSize: 52,
      pillHeight: 56,
      actionSize: 48,
      paddingHorizontal: 16,
      pillGap: 2,
      actionOverlap: 4,
      actionGap: 4,
      backIconSize: 30,
      actionIconSize: 24,
      nameFontSize: 16,
      statusFontSize: 13.5,
    };
  }
  if (width >= 380) {
    return {
      backSize: 46,
      avatarSize: 46,
      pillHeight: 52,
      actionSize: 44,
      paddingHorizontal: 10,
      pillGap: 2,
      actionOverlap: 3,
      actionGap: 4,
      backIconSize: 28,
      actionIconSize: 22,
      nameFontSize: 15.5,
      statusFontSize: 13,
    };
  }
  return {
    backSize: 42,
    avatarSize: 42,
    pillHeight: 48,
    actionSize: 42,
    paddingHorizontal: 8,
    pillGap: 2,
    actionOverlap: 2,
    actionGap: 3,
    backIconSize: 26,
    actionIconSize: 21,
    nameFontSize: 15,
    statusFontSize: 12.5,
  };
}

export function floatingChatHeaderClearance(width: number, safeTop: number): number {
  const layout = floatingChatHeaderLayout(width);
  return safeTop + 8 + layout.pillHeight + 12;
}

export function floatingChatGlass(dark: boolean, wallpaper: boolean) {
  if (wallpaper) {
    return {
      circle: 'rgba(18,18,24,0.72)',
      pill: 'rgba(18,18,24,0.68)',
      composer: dark ? 'rgba(24,24,30,0.88)' : 'rgba(255,255,255,0.91)',
      border: 'rgba(255,255,255,0.18)',
      text: '#FFFFFF',
      muted: 'rgba(255,255,255,0.90)',
      gradient: ['rgba(0,0,0,0.58)', 'rgba(0,0,0,0.28)', 'rgba(0,0,0,0)'] as const,
    };
  }
  if (dark) {
    return {
      circle: 'rgba(28,28,34,0.80)',
      pill: 'rgba(24,24,32,0.70)',
      composer: 'rgba(24,24,30,0.88)',
      border: 'rgba(255,255,255,0.15)',
      text: '#FFFFFF',
      muted: 'rgba(224,224,236,1)',
      gradient: ['rgba(0,0,0,0.46)', 'rgba(0,0,0,0.20)', 'rgba(0,0,0,0)'] as const,
    };
  }
  return {
    circle: 'rgba(255,255,255,0.80)',
    pill: 'rgba(255,255,255,0.75)',
    composer: 'rgba(255,255,255,0.91)',
    border: 'rgba(15,15,25,0.11)',
    text: '#0C0C12',
    muted: '#454556',
    gradient: ['rgba(255,255,255,0.46)', 'rgba(255,255,255,0.20)', 'rgba(255,255,255,0)'] as const,
  };
}
