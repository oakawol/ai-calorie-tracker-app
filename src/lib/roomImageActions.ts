import { Platform, Share } from 'react-native';
import { withSystemPicker } from '../../shared/systemPicker';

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

export type SaveRoomImageResult = 'saved' | 'shared' | 'cancelled';

export async function saveRoomImageToGallery(fileUri: string, mimeType: string, isCurrent: () => boolean = () => true): Promise<SaveRoomImageResult> {
  if (!isCurrent()) return 'cancelled';
  if (!hasNativeModule(['ExpoMediaLibrary', 'ExpoMediaLibraryNext'])) {
    await shareRoomImage(fileUri, mimeType, isCurrent);
    return isCurrent() ? 'shared' : 'cancelled';
  }
  const mediaLibrary = await import('expo-media-library').catch(() => null);
  if (!isCurrent()) return 'cancelled';
  if (!mediaLibrary?.saveToLibraryAsync) {
    await shareRoomImage(fileUri, mimeType, isCurrent);
    return isCurrent() ? 'shared' : 'cancelled';
  }
  // On Android 13+ adding an app-owned MediaStore item needs no
  // photo read permission. A rejected read request must not block save.
  const needsPermission = Platform.OS !== 'android' || !(Number(Platform.Version) >= 33);
  let granted = !needsPermission;
  if (needsPermission) {
    try {
      const permission = await withSystemPicker(() => mediaLibrary.requestPermissionsAsync(true, ['photo']));
      granted = permission.granted;
    } catch {
      granted = false;
    }
  }
  if (!isCurrent()) return 'cancelled';
  try {
    await mediaLibrary.saveToLibraryAsync(fileUri);
    return isCurrent() ? 'saved' : 'cancelled';
  } catch {
    if (!isCurrent()) return 'cancelled';
    if (!granted) {
      throw new Error('Gallery permission was not granted. Turn on Photos permission in Settings and try again.');
    }
    throw new Error('Photo could not be saved to your gallery. Please try again.');
  }
}

export async function shareRoomImage(fileUri: string, mimeType: string, isCurrent: () => boolean = () => true, onHandoff?: () => void): Promise<void> {
  if (!isCurrent()) return;
  if (!fileUri) throw new Error('Photo file is not ready yet. Please try again.');
  if (hasNativeModule('ExpoSharing')) {
    const sharing = await import('expo-sharing').catch(() => null);
    if (!isCurrent()) return;
    const available = sharing?.shareAsync && await sharing.isAvailableAsync().catch(() => false);
    if (!isCurrent()) return;
    if (sharing?.shareAsync && available) {
      onHandoff?.();
      await sharing.shareAsync(fileUri, { mimeType, dialogTitle: 'Share photo' });
      return;
    }
    if (Platform.OS === 'android') {
      throw new Error('Sharing is not available on this phone right now. Please try again.');
    }
  }
  if (!isCurrent()) return;
  if (Platform.OS === 'ios') {
    onHandoff?.();
    await Share.share({ url: fileUri });
    return;
  }
  // Android Share.share cannot attach a file. Sharing plain text here
  // would look like the photo was sent when it was not, so older app
  // builds without the sharing module get a clear update message.
  throw new Error(Platform.OS === 'web'
    ? 'Sharing photo files is not available here. Please use the app.'
    : 'You need the latest app update to share this photo as a file.');
}

export async function copyRoomImage(base64: string, isCurrent: () => boolean = () => true): Promise<boolean> {
  if (!isCurrent()) return false;
  if (!hasNativeModule('ExpoClipboard')) return false;
  const clipboard = await import('expo-clipboard').catch(() => null);
  if (!isCurrent() || !clipboard?.setImageAsync) return false;
  await clipboard.setImageAsync(base64);
  return true;
}

export async function copyRoomText(text: string, isCurrent: () => boolean = () => true): Promise<boolean> {
  if (!isCurrent()) return false;
  if (!hasNativeModule('ExpoClipboard')) return false;
  const clipboard = await import('expo-clipboard').catch(() => null);
  if (!isCurrent() || !clipboard?.setStringAsync) return false;
  await clipboard.setStringAsync(text);
  return true;
}
