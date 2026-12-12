import { Platform } from 'react-native';
import { hapticGoalCelebration } from '../utils/haptics';

export type ReshapeIconKey = 'default' | 'gold' | 'emerald' | 'light';

export interface ReshapeAppIconOption {
  key: ReshapeIconKey;
  label: string;
  bg: string;
  ring: string;
  nativeName: string | null;
}

export const RESHAPE_APP_ICONS: ReshapeAppIconOption[] = [
  { key: 'default', label: 'Charcoal', bg: '#0A0A0F', ring: '#FF6B4A', nativeName: null },
  { key: 'gold', label: 'Midnight Gold', bg: '#0A0A0F', ring: '#FBBF24', nativeName: 'IconGold' },
  { key: 'emerald', label: 'Emerald Fit', bg: '#0A0A0F', ring: '#4ADE80', nativeName: 'IconEmerald' },
  { key: 'light', label: 'Minimal Light', bg: '#F8FAFC', ring: '#0F172A', nativeName: 'IconLight' },
];

/**
 * Switches the iOS Home Screen icon when running in a native EAS build with
 * expo-alternate-app-icons. Gracefully previews in Expo Go / Web.
 */
export async function setReshapeAppIcon(key: ReshapeIconKey): Promise<{ applied: boolean }> {
  const option = RESHAPE_APP_ICONS.find((i) => i.key === key) ?? RESHAPE_APP_ICONS[0]!;
  void hapticGoalCelebration();

  if (Platform.OS !== 'ios') {
    return { applied: false };
  }

  try {
    const mod = await import('expo-alternate-app-icons' as string);
    if (typeof mod.setAlternateAppIcon === 'function') {
      await mod.setAlternateAppIcon(option.nativeName);
      return { applied: true };
    }
  } catch {
    // Graceful fallback in Expo Go
  }

  return { applied: false };
}
