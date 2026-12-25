import { chatRoomPeer } from './chatProfile';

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
  const compact = width < 380;
  // Permanent iMessage header: the selected compact profile stack is the
  // same with or without the keyboard. Only the emergency IME budget
  // may choose a horizontal accessible escape on an exceptionally short screen.
  const avatarSize = compact ? 32 : 34;
  const actionSize = 44;
  const namePillHeight = 22;
  const pillHeight = avatarSize + namePillHeight + 18;
  return {
    backSize: actionSize,
    avatarSize,
    pillHeight,
    actionSize,
    sideWidth: actionSize,
    namePillHeight,
    actionTop: (pillHeight - actionSize) / 2,
    paddingHorizontal: width >= 410 ? 16 : compact ? 8 : 12,
    pillGap: 1,
    actionOverlap: 0,
    actionGap: 4,
    backIconSize: 23,
    actionIconSize: 22,
    nameFontSize: 13,
    statusFontSize: compact ? 10.5 : 11,
  };
}

export function directChatPeer<T extends { userId: string }>(
  room: { memberCount: number; members: readonly T[] }, me: string,
): T | undefined {
  // A two-person room's header represents the actual peer, even if a
  // shared room icon exists. Never show the signed-in user's own photo.
  return room.memberCount === 2 ? chatRoomPeer(room, me) : undefined;
}

export function floatingChatHeaderClearance(width: number, safeTop: number): number {
  const layout = floatingChatHeaderLayout(width);
  return safeTop + 4 + layout.pillHeight + 6;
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
