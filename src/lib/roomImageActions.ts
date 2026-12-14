import { Platform, Share } from 'react-native';

// Save share and copy for one original chat photo file.
// Older binaries may not carry these native modules yet.
// Every action falls back to the system share sheet then.

function hasNativeModule(names: string | string[]): boolean {
  if (Platform.OS === 'web') return false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const core = require('expo-modules-core') as {
      requireOptionalNativeModule?: (moduleName: string) => unknown;
    };
    const list = Array.isArray(names) ? names : [names];
    return list.some(name => Boolean(core.requireOptionalNativeModule?.(name)));
  } catch {
    return false;
  }
}

export type SaveRoomImageResult = 'saved' | 'shared';

export async function saveRoomImageToGallery(fileUri: string, mimeType: string): Promise<SaveRoomImageResult> {
  if (!hasNativeModule(['ExpoMediaLibrary', 'ExpoMediaLibraryNext'])) {
    await shareRoomImage(fileUri, mimeType);
    return 'shared';
  }
  // eslint-disable-next-line import/no-unresolved
  const mediaLibrary = await import('expo-media-library').catch(() => null);
  if (!mediaLibrary?.saveToLibraryAsync) {
    await shareRoomImage(fileUri, mimeType);
    return 'shared';
  }
  let granted = false;
  try {
    const permission = await mediaLibrary.requestPermissionsAsync(true, ['photo']);
    granted = permission.granted;
  } catch {
    granted = false;
  }
  try {
    await mediaLibrary.saveToLibraryAsync(fileUri);
    return 'saved';
  } catch {
    if (!granted) {
      throw new Error('Gallery permission nahi mili. Settings me Photos permission on karke phir try karo.');
    }
    throw new Error('Photo gallery me save nahi hui. Phir try karo.');
  }
}

export async function shareRoomImage(fileUri: string, mimeType: string): Promise<void> {
  if (hasNativeModule('ExpoSharing')) {
    // eslint-disable-next-line import/no-unresolved
    const sharing = await import('expo-sharing').catch(() => null);
    if (sharing?.shareAsync && await sharing.isAvailableAsync().catch(() => false)) {
      await sharing.shareAsync(fileUri, { mimeType, dialogTitle: 'Photo share karo' });
      return;
    }
  }
  await Share.share(Platform.OS === 'ios'
    ? { url: fileUri }
    : { message: 'Oakawol chat photo' });
}

export async function copyRoomImage(base64: string): Promise<boolean> {
  if (!hasNativeModule('ExpoClipboard')) return false;
  // eslint-disable-next-line import/no-unresolved
  const clipboard = await import('expo-clipboard').catch(() => null);
  if (!clipboard?.setImageAsync) return false;
  await clipboard.setImageAsync(base64);
  return true;
}

export async function copyRoomText(text: string): Promise<boolean> {
  if (!hasNativeModule('ExpoClipboard')) return false;
  // eslint-disable-next-line import/no-unresolved
  const clipboard = await import('expo-clipboard').catch(() => null);
  if (!clipboard?.setStringAsync) return false;
  await clipboard.setStringAsync(text);
  return true;
}
