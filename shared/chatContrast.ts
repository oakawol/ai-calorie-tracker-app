export const CHAT_TOKENS = {
  own: { bg: '#FFFFFF', text: '#000000', meta: '#525252', tick: '#737373', tickRead: '#000000', quote: '#404040' },
  other: { bg: '#171717', text: '#FFFFFF', meta: '#B8B8B8', name: '#FFFFFF', quote: '#D4D4D4' },
  system: { bg: '#262626', text: '#FFFFFF' },
  input: { bg: '#FFFFFF', text: '#000000', placeholder: '#737373', icon: '#262626' },
} as const;

export const CHAT_THEME_BACKGROUNDS = ['#000000', '#FFFFFF'];
export const CHAT_WALLPAPER_BACKGROUNDS = ['#000000', '#FFFFFF', '#171717', '#262626', '#E5E5E5'];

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
