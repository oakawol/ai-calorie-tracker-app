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

export const PREMIUM_CHAT_THEME_IDS = [
  'premium-midnight-glass', 'premium-aurora', 'premium-ocean', 'premium-sunset',
  'premium-rose-quartz', 'premium-violet-haze', 'premium-forest', 'premium-monochrome',
  'premium-starfield', 'premium-rain', 'premium-ember', 'premium-northern-lights',
] as const;
export type PremiumChatThemeId = typeof PREMIUM_CHAT_THEME_IDS[number];
export type PremiumChatArt = 'midnight-glass' | 'aurora' | 'ocean' | 'sunset' | 'rose-quartz'
  | 'violet-haze' | 'forest' | 'monochrome' | 'starfield' | 'rain' | 'ember' | 'northern-lights';

export type ChatThemeId =
  | PremiumChatThemeId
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
  /** New versioned artwork; legacy pattern/gradient semantics stay intact. */
  premiumArt?: PremiumChatArt;
  animated?: boolean;
  txText?: string;
  artColors?: readonly [string, string, ...string[]];
  minimumDimness?: number;
}

export const ANIMATED_CHAT_THEMES: readonly ChatThemeSpec[] = [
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

type PremiumSpec = Omit<ChatThemeSpec, 'category' | 'pattern' | 'patternOpacity' | 'rxText' | 'txText'> & {
  id: PremiumChatThemeId;
  premiumArt: PremiumChatArt;
  animated: boolean;
  artColors: readonly [string, string, ...string[]];
  minimumDimness: number;
};
function premium(spec: PremiumSpec): ChatThemeSpec {
  return {
    ...spec, category: 'classic', pattern: 'none', patternOpacity: 0,
    rxText: '#FFFFFF', txText: '#FFFFFF',
  };
}

/** Versioned shared wallpapers. The palette is also used for the actual
 * message colors, not just the picker. Both appearances use these dark
 * contrast-safe surfaces; Clean still follows the OS appearance. */
export const PREMIUM_CHAT_THEMES: readonly ChatThemeSpec[] = [
  premium({ id: 'premium-midnight-glass', label: 'Midnight Glass', premiumArt: 'midnight-glass', animated: true,
    bgColors: ['#080A10', '#1D2330'], artColors: ['#090B13', '#313846', '#0B0D14'], minimumDimness: 0.10,
    txGrad: ['#46556B', '#344156'], rxBg: '#232C38', rxBorder: '#434C5A' }),
  premium({ id: 'premium-aurora', label: 'Aurora', premiumArt: 'aurora', animated: true,
    bgColors: ['#050C19', '#0D2632'], artColors: ['#070918', '#10233D', '#0A1524'], minimumDimness: 0.08,
    txGrad: ['#007C72', '#00695F'], rxBg: '#283742', rxBorder: '#4A606C' }),
  premium({ id: 'premium-ocean', label: 'Ocean', premiumArt: 'ocean', animated: false,
    bgColors: ['#071C2C', '#0B3954'], artColors: ['#133D61', '#0B2D43', '#031320'], minimumDimness: 0.12,
    txGrad: ['#12689E', '#07537E'], rxBg: '#1C3548', rxBorder: '#3E5970' }),
  premium({ id: 'premium-sunset', label: 'Sunset', premiumArt: 'sunset', animated: true,
    bgColors: ['#21162E', '#57303A'], artColors: ['#54385E', '#D56F75', '#F4AE76', '#2E2340'], minimumDimness: 0.20,
    txGrad: ['#A74727', '#873B35'], rxBg: '#432D3F', rxBorder: '#704D55' }),
  premium({ id: 'premium-rose-quartz', label: 'Rose Quartz', premiumArt: 'rose-quartz', animated: false,
    bgColors: ['#342032', '#684153'], artColors: ['#EBD0D9', '#BA819B', '#704154'], minimumDimness: 0.30,
    txGrad: ['#9C4169', '#79344F'], rxBg: '#473140', rxBorder: '#765466' }),
  premium({ id: 'premium-violet-haze', label: 'Violet Haze', premiumArt: 'violet-haze', animated: true,
    bgColors: ['#180E2C', '#45294F'], artColors: ['#21142E', '#604679', '#190E24'], minimumDimness: 0.10,
    txGrad: ['#68449A', '#51317A'], rxBg: '#33283F', rxBorder: '#5A466C' }),
  premium({ id: 'premium-forest', label: 'Forest', premiumArt: 'forest', animated: false,
    bgColors: ['#0B231B', '#183B2B'], artColors: ['#547E6C', '#294D3B', '#0B1E17'], minimumDimness: 0.12,
    txGrad: ['#286B4B', '#20553C'], rxBg: '#24372D', rxBorder: '#466650' }),
  premium({ id: 'premium-monochrome', label: 'Monochrome', premiumArt: 'monochrome', animated: false,
    bgColors: ['#1B1B1E', '#3B3B3F'], artColors: ['#C4C5C7', '#777A81', '#292B31'], minimumDimness: 0.26,
    txGrad: ['#55575D', '#414349'], rxBg: '#2C2D30', rxBorder: '#55575C' }),
  premium({ id: 'premium-starfield', label: 'Starfield', premiumArt: 'starfield', animated: true,
    bgColors: ['#050712', '#171E3C'], artColors: ['#080B18', '#171D3C', '#060913'], minimumDimness: 0.02,
    txGrad: ['#4D5797', '#3D447B'], rxBg: '#252D44', rxBorder: '#444F6E' }),
  premium({ id: 'premium-rain', label: 'Rain', premiumArt: 'rain', animated: true,
    bgColors: ['#091A27', '#143B50'], artColors: ['#225778', '#183C51', '#091D2A'], minimumDimness: 0.16,
    txGrad: ['#246B88', '#18526D'], rxBg: '#233B48', rxBorder: '#466676' }),
  premium({ id: 'premium-ember', label: 'Ember', premiumArt: 'ember', animated: true,
    bgColors: ['#180B0B', '#371B14'], artColors: ['#1F1119', '#48231C', '#130A10'], minimumDimness: 0.10,
    txGrad: ['#A14B25', '#81391C'], rxBg: '#3B2A28', rxBorder: '#62443A' }),
  premium({ id: 'premium-northern-lights', label: 'Northern Lights', premiumArt: 'northern-lights', animated: true,
    bgColors: ['#051A16', '#0B2E2C'], artColors: ['#041A20', '#0D3535', '#061A21'], minimumDimness: 0.09,
    txGrad: ['#137B55', '#0A6243'], rxBg: '#233B36', rxBorder: '#3D6657' }),
];

export function wallpaperDimOpacity(theme: ChatThemeSpec, dimness = 0, thumbnail = false): number {
  if (thumbnail) return 0;
  const base = theme.minimumDimness ?? 0;
  const fraction = Number.isFinite(dimness) ? Math.max(0, Math.min(1, dimness)) : 0;
  return base + (0.82 - base) * fraction;
}

export function premiumBubbleColors(theme: ChatThemeSpec | null | undefined, own: boolean) {
  if (!theme?.premiumArt) return null;
  const text = own ? (theme.txText ?? '#FFFFFF') : theme.rxText;
  return {
    background: own ? theme.txGrad[0] : theme.rxBg,
    text, secondary: text, link: text,
    quoteBackground: '#18232E', quoteText: '#FFFFFF', quoteAccent: '#A4DAE8',
  };
}

export const ALL_ROOM_WALLPAPER_PRESET_IDS: readonly ChatThemeId[] = [
  ...ANIMATED_CHAT_THEMES.map(t => t.id),
  ...PREMIUM_CHAT_THEME_IDS,
  'farm-night',
  'parchment',
  'matcha',
  'midnight',
];

export function findChatTheme(id: string | null | undefined): ChatThemeSpec | null {
  if (!id) return null;
  return PREMIUM_CHAT_THEMES.find(t => t.id === id) ?? ANIMATED_CHAT_THEMES.find(t => t.id === id) ?? (Object.prototype.hasOwnProperty.call(LEGACY_PRESETS, id) ? (LEGACY_PRESETS[id] ?? null) : null);
}
