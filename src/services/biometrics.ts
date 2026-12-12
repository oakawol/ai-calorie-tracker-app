import { Platform } from 'react-native';

export interface BiometricResult {
  success: boolean;
  error?: string;
}

/**
 * Prompts Face ID / Touch ID when running in a native iOS build with expo-local-authentication.
 * Gracefully returns success on web or when the native module is unavailable in Expo Go.
 */
export async function authenticateWithBiometrics(
  promptMessage = 'Unlock Oakawol Calorie Tracker'
): Promise<BiometricResult> {
  if (Platform.OS === 'web') {
    return { success: true };
  }

  try {
    const LocalAuth = await import('expo-local-authentication' as string);
    const hasHardware = await LocalAuth.hasHardwareAsync();
    const isEnrolled = await LocalAuth.isEnrolledAsync();

    if (!hasHardware || !isEnrolled) {
      return { success: true };
    }

    const result = await LocalAuth.authenticateAsync({
      promptMessage,
      fallbackLabel: 'Use Passcode',
      cancelLabel: 'Cancel',
    });

    return {
      success: Boolean(result.success),
      error: result.success ? undefined : 'Authentication canceled',
    };
  } catch {
    return { success: true };
  }
}
