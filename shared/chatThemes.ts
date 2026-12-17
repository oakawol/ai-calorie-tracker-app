export type ChatThemeCategory = 'amoled' | 'themed' | 'classic';

export type ChatThemePatternKind =
  | 'none'
  | 'stars'
  | 'rain'
  | 'carbon'
  | 'terminal'
  | 'eclipse'
  | 'pets'
  | 'anime'
  | 'movies'
  | 'songs';

export type ChatThemeId =
  | 'oled-void'
  | 'oled-rain'
  | 'oled-carbon'
  | 'oled-terminal'
  | 'oled-eclipse'
  | 'pets'
  | 'anime'
  | 'movies'
  | 'songs'
  | 'love'
  | 'cosmic'
  | 'aurora'
  | 'sunset'
  | 'cyberpunk'
  | 'candy'
  | 'farm-night'
  | 'parchment'
  | 'matcha'
  | 'midnight';

export interface ChatThemeSpec {
  id: ChatThemeId;
  label: string;
  category: ChatThemeCategory;
  isLight?: boolean;
  bgColors: readonly [string, string, ...string[]];
  txGrad: readonly [string, string];
  rxBg: string;
  rxText: string;
  rxBorder: string;
  pattern: ChatThemePatternKind;
  patternOpacity: number;
  glowColor?: string;
}

export const ANIMATED_CHAT_THEMES: readonly ChatThemeSpec[] = [
  // Pure Dark Mode (AMOLED #000000)
  {
    id: 'oled-void',
    label: 'OLED Void',
    category: 'amoled',
    bgColors: ['#000000', '#03030A', '#000000'],
    txGrad: ['#4F46E5', '#1D4ED8'],
    rxBg: 'rgba(18, 18, 22, 0.95)',
    rxText: '#E5E7EB',
    rxBorder: 'rgba(255, 255, 255, 0.08)',
    pattern: 'stars',
    patternOpacity: 0.45,
    glowColor: 'rgba(79, 70, 229, 0.14)',
  },
  {
    id: 'oled-rain',
    label: 'OLED Rain',
    category: 'amoled',
    bgColors: ['#000000', '#02080F', '#000000'],
    txGrad: ['#0284C7', '#0F766E'],
    rxBg: 'rgba(15, 18, 22, 0.94)',
    rxText: '#E2E8F0',
    rxBorder: 'rgba(56, 189, 248, 0.14)',
    pattern: 'rain',
    patternOpacity: 0.36,
    glowColor: 'rgba(14, 165, 233, 0.10)',
  },
  {
    id: 'oled-carbon',
    label: 'OLED Carbon',
    category: 'amoled',
    bgColors: ['#000000', '#090506', '#000000'],
    txGrad: ['#DC2626', '#991B1B'],
    rxBg: 'rgba(20, 20, 22, 0.96)',
    rxText: '#F4F4F5',
    rxBorder: 'rgba(255, 255, 255, 0.08)',
    pattern: 'carbon',
    patternOpacity: 0.28,
    glowColor: 'rgba(220, 38, 38, 0.12)',
  },
  {
    id: 'oled-terminal',
    label: 'OLED Terminal',
    category: 'amoled',
    bgColors: ['#000000', '#020A06', '#000000'],
    txGrad: ['#059669', '#065F46'],
    rxBg: 'rgba(13, 18, 15, 0.95)',
    rxText: '#D1FAE5',
    rxBorder: 'rgba(16, 185, 129, 0.18)',
    pattern: 'terminal',
    patternOpacity: 0.26,
    glowColor: 'rgba(16, 185, 129, 0.08)',
  },
  {
    id: 'oled-eclipse',
    label: 'OLED Eclipse',
    category: 'amoled',
    bgColors: ['#000000', '#0A0602', '#000000'],
    txGrad: ['#D97706', '#B45309'],
    rxBg: 'rgba(20, 17, 14, 0.95)',
    rxText: '#FEF3C7',
    rxBorder: 'rgba(245, 158, 11, 0.16)',
    pattern: 'eclipse',
    patternOpacity: 0.34,
    glowColor: 'rgba(245, 158, 11, 0.13)',
  },

  // Themed
  {
    id: 'pets',
    label: 'Pets',
    category: 'themed',
    bgColors: ['#1C1427', '#2B1D3B', '#181024'],
    txGrad: ['#F59E0B', '#EA580C'],
    rxBg: 'rgba(38, 28, 52, 0.90)',
    rxText: '#FEF3C7',
    rxBorder: 'rgba(251, 191, 36, 0.16)',
    pattern: 'pets',
    patternOpacity: 0.28,
  },
  {
    id: 'anime',
    label: 'Sakura',
    category: 'themed',
    bgColors: ['#140E2E', '#2A184D', '#100C24'],
    txGrad: ['#FF8FAB', '#7B2CBF'],
    rxBg: 'rgba(26, 22, 54, 0.88)',
    rxText: '#F8F7FF',
    rxBorder: 'rgba(255, 179, 198, 0.18)',
    pattern: 'anime',
    patternOpacity: 0.38,
    glowColor: 'rgba(255, 243, 176, 0.12)',
  },
  {
    id: 'movies',
    label: 'Cinema',
    category: 'themed',
    bgColors: ['#090A1A', '#1D1135', '#3A0CA3', '#10002B'],
    txGrad: ['#F72585', '#4361EE'],
    rxBg: 'rgba(20, 16, 40, 0.88)',
    rxText: '#F1F5F9',
    rxBorder: 'rgba(76, 201, 240, 0.16)',
    pattern: 'movies',
    patternOpacity: 0.24,
    glowColor: 'rgba(76, 201, 240, 0.12)',
  },
  {
    id: 'songs',
    label: 'Lofi Vinyl',
    category: 'themed',
    bgColors: ['#10002B', '#240046', '#003554', '#1B263B'],
    txGrad: ['#00F5D4', '#7209B7'],
    rxBg: 'rgba(18, 22, 42, 0.88)',
    rxText: '#EEF2FF',
    rxBorder: 'rgba(0, 245, 212, 0.16)',
    pattern: 'songs',
    patternOpacity: 0.24,
  },

  // Instagram Classics
  {
    id: 'love',
    label: 'Love',
    category: 'classic',
    bgColors: ['#2B061E', '#6B0F3E', '#A4133C', '#3C096C'],
    txGrad: ['#FF4D6D', '#C9184A'],
    rxBg: 'rgba(42, 12, 34, 0.88)',
    rxText: '#FFF1F2',
    rxBorder: 'rgba(255, 77, 109, 0.18)',
    pattern: 'none',
    patternOpacity: 0,
  },
  {
    id: 'cosmic',
    label: 'Cosmic',
    category: 'classic',
    bgColors: ['#050517', '#1B1464', '#480CA8', '#0B132B'],
    txGrad: ['#7209B7', '#3A86FF'],
    rxBg: 'rgba(17, 16, 48, 0.88)',
    rxText: '#EEF2FF',
    rxBorder: 'rgba(129, 140, 248, 0.18)',
    pattern: 'stars',
    patternOpacity: 0.30,
  },
  {
    id: 'aurora',
    label: 'Aurora',
    category: 'classic',
    bgColors: ['#061A23', '#0B525B', '#1B4332', '#102A43'],
    txGrad: ['#06D6A0', '#118AB2'],
    rxBg: 'rgba(10, 32, 38, 0.88)',
    rxText: '#ECFDF5',
    rxBorder: 'rgba(6, 214, 160, 0.18)',
    pattern: 'none',
    patternOpacity: 0,
  },
  {
    id: 'sunset',
    label: 'Sunset',
    category: 'classic',
    bgColors: ['#2D142C', '#801336', '#C72C41', '#EE4540'],
    txGrad: ['#FF9F1C', '#E71D36'],
    rxBg: 'rgba(45, 20, 44, 0.88)',
    rxText: '#FFF7ED',
    rxBorder: 'rgba(255, 159, 28, 0.18)',
    pattern: 'none',
    patternOpacity: 0,
  },
  {
    id: 'cyberpunk',
    label: 'Cyberpunk',
    category: 'classic',
    bgColors: ['#0B0C10', '#1F0036', '#002B36', '#240046'],
    txGrad: ['#00F5D4', '#FF006E'],
    rxBg: 'rgba(16, 14, 28, 0.90)',
    rxText: '#ECFEFF',
    rxBorder: 'rgba(0, 245, 212, 0.18)',
    pattern: 'carbon',
    patternOpacity: 0.18,
  },
  {
    id: 'candy',
    label: 'Candy',
    category: 'classic',
    isLight: true,
    bgColors: ['#FFD6FF', '#E7C6FF', '#C8B6FF', '#BDE0FE'],
    txGrad: ['#FF70A6', '#70D6FF'],
    rxBg: 'rgba(255, 255, 255, 0.92)',
    rxText: '#1E1B4B',
    rxBorder: 'rgba(30, 27, 75, 0.08)',
    pattern: 'none',
    patternOpacity: 0,
  },
];

const LEGACY_PRESETS: Record<string, ChatThemeSpec> = {
  'farm-night': {
    id: 'farm-night',
    label: 'Farm Night',
    category: 'classic',
    bgColors: ['#241631', '#3A2450'],
    txGrad: ['#7C3AED', '#6C4CF1'],
    rxBg: 'rgba(28, 20, 40, 0.92)',
    rxText: '#F5F3FF',
    rxBorder: 'rgba(255, 255, 255, 0.08)',
    pattern: 'stars',
    patternOpacity: 0.25,
  },
  parchment: {
    id: 'parchment',
    label: 'Parchment',
    category: 'classic',
    isLight: true,
    bgColors: ['#EFE3C8', '#E2D2AC'],
    txGrad: ['#D97706', '#B45309'],
    rxBg: 'rgba(255, 252, 245, 0.92)',
    rxText: '#292524',
    rxBorder: 'rgba(41, 37, 36, 0.08)',
    pattern: 'none',
    patternOpacity: 0,
  },
  matcha: {
    id: 'matcha',
    label: 'Matcha',
    category: 'classic',
    bgColors: ['#1E3325', '#2C4A36'],
    txGrad: ['#10B981', '#059669'],
    rxBg: 'rgba(22, 42, 30, 0.92)',
    rxText: '#ECFDF5',
    rxBorder: 'rgba(16, 185, 129, 0.14)',
    pattern: 'none',
    patternOpacity: 0,
  },
  midnight: {
    id: 'midnight',
    label: 'Midnight',
    category: 'amoled',
    bgColors: ['#101014', '#1D1D24'],
    txGrad: ['#6C4CF1', '#4F46E5'],
    rxBg: 'rgba(24, 24, 30, 0.95)',
    rxText: '#F4F4F5',
    rxBorder: 'rgba(255, 255, 255, 0.08)',
    pattern: 'none',
    patternOpacity: 0,
  },
};

export const ALL_ROOM_WALLPAPER_PRESET_IDS: readonly ChatThemeId[] = [
  ...ANIMATED_CHAT_THEMES.map(t => t.id),
  'farm-night',
  'parchment',
  'matcha',
  'midnight',
];

export function findChatTheme(id: string | null | undefined): ChatThemeSpec | null {
  if (!id) return null;
  return ANIMATED_CHAT_THEMES.find(t => t.id === id) ?? LEGACY_PRESETS[id] ?? null;
}
