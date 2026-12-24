export const CHAT_TOKENS = {
  own: { bg: '#FFFFFF', text: '#000000', meta: '#525252', tick: '#737373', tickRead: '#000000', quote: '#404040' },
  other: { bg: '#111111', text: '#FFFFFF', meta: '#B8B8B8', name: '#FFFFFF', quote: '#D4D4D4' },
  system: { bg: '#111111', text: '#FFFFFF' },
  input: { bg: '#FFFFFF', text: '#000000', placeholder: '#737373', icon: '#262626' },
} as const;

export const CHAT_THEME_BACKGROUNDS = ['#000000', '#FFFFFF'];
export const CHAT_WALLPAPER_BACKGROUNDS = ['#000000', '#FFFFFF', '#0A0A0A', '#111111', '#F5F5F5'];

function luminance(hex: string): number {
  const value = hex.replace('#', '');
  const channel = (index: number) => {
    const part = parseInt(value.slice(index, index + 2), 16) / 255;
    return part <= 0.03928 ? part / 12.92 : Math.pow((part + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

export function contrastRatio(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);
  const [light, dark] = a >= b ? [a, b] : [b, a];
  return (light + 0.05) / (dark + 0.05);
}

export const DM_CHAT_DARK = {
  bg: '#09090B', surface: '#121214', surfaceStrong: '#1C1C1E', line: '#38383A',
  text: '#FFFFFF', muted: '#A8A8A8', accent: '#0068D9', accentText: '#FFFFFF',
  own: '#0068D9', ownText: '#FFFFFF', ownMeta: '#FFFFFF',
  other: '#29292C', otherText: '#FFFFFF', otherMeta: '#D1D1D6',
  input: '#1C1C1E', inputText: '#FFFFFF', placeholder: '#A8A8A8', icon: '#FFFFFF',
  system: '#242426', systemText: '#D6D6D6', online: '#22C55E', danger: '#FF453A',
} as const;

export const DM_CHAT_LIGHT = {
  bg: '#FFFFFF', surface: '#FFFFFF', surfaceStrong: '#F2F2F7', line: '#D1D1D6',
  text: '#000000', muted: '#737373', accent: '#0068D9', accentText: '#FFFFFF',
  own: '#0068D9', ownText: '#FFFFFF', ownMeta: '#FFFFFF',
  other: '#E9E9ED', otherText: '#1C1C1E', otherMeta: '#52525B',
  input: '#FFFFFF', inputText: '#000000', placeholder: '#737373', icon: '#000000',
  system: '#F5F5F5', systemText: '#404040', online: '#16A34A', danger: '#D92D20',
} as const;

export type DmChatTheme = typeof DM_CHAT_DARK | typeof DM_CHAT_LIGHT;

export function dmChatTheme(scheme: string | null | undefined): DmChatTheme {
  return scheme === 'light' ? DM_CHAT_LIGHT : DM_CHAT_DARK;
}
