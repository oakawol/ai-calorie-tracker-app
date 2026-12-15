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
  bg: '#000000', surface: '#0A0A0A', surfaceStrong: '#111111', line: '#2A2A2A',
  text: '#FFFFFF', muted: '#A8A8A8', accent: '#6C4CF1', accentText: '#FFFFFF',
  own: '#6C4CF1', ownText: '#FFFFFF', ownMeta: '#E7E1FF',
  other: '#111111', otherText: '#FFFFFF', otherMeta: '#C7C7C7',
  input: '#111111', inputText: '#FFFFFF', placeholder: '#A8A8A8', icon: '#FFFFFF',
  system: '#0A0A0A', systemText: '#D6D6D6', online: '#22C55E', danger: '#FF453A',
} as const;

export const DM_CHAT_LIGHT = {
  bg: '#FFFFFF', surface: '#FFFFFF', surfaceStrong: '#F5F5F5', line: '#D9D9D9',
  text: '#000000', muted: '#737373', accent: '#6C4CF1', accentText: '#FFFFFF',
  own: '#6C4CF1', ownText: '#FFFFFF', ownMeta: '#E7E1FF',
  other: '#F5F5F5', otherText: '#000000', otherMeta: '#595959',
  input: '#F5F5F5', inputText: '#000000', placeholder: '#737373', icon: '#000000',
  system: '#F5F5F5', systemText: '#404040', online: '#16A34A', danger: '#D92D20',
} as const;

export type DmChatTheme = typeof DM_CHAT_DARK | typeof DM_CHAT_LIGHT;

export function dmChatTheme(scheme: string | null | undefined): DmChatTheme {
  return scheme === 'light' ? DM_CHAT_LIGHT : DM_CHAT_DARK;
}
