export const CHAT_TOKENS = {
  own: { bg: '#1E563F', text: '#FFFFFF', meta: '#E6F2E4', tick: '#D8EAD9', tickRead: '#6FD3FF', quote: '#D8EAD9' },
  other: { bg: '#FFF6E3', text: '#2B1D12', meta: '#6B4F33', name: '#9C3D14', quote: '#5A4632' },
  system: { bg: '#2B1D12', text: '#FFF1CF' },
  input: { bg: '#FFF6E3', text: '#2B1D12', placeholder: '#7A6248', icon: '#5A4632' },
} as const;

export const CHAT_THEME_BACKGROUNDS = ['#1B1220', '#000000', '#FAF6EE', '#0A1F16'];
export const CHAT_WALLPAPER_BACKGROUNDS = ['#241631', '#EFE3C8', '#1E3325', '#101014', '#3A2130'];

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
