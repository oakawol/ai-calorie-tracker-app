import { Platform } from 'react-native';
import { widgetSnapshotSyncKey, type WidgetSnapshot } from '../../shared/widgetData';

interface OakawolWidgetNative {
  setSnapshot(json: string): boolean;
}

let nativeModule: OakawolWidgetNative | null | undefined;
let lastSyncKey: string | null = null;

function loadNative(): OakawolWidgetNative | null {
  if (nativeModule !== undefined) return nativeModule;
  if (Platform.OS === 'web') {
    nativeModule = null;
    return nativeModule;
  }
  try {
    // Optional native module. Older binaries and Expo Go simply skip widget sync.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const core = require('expo-modules-core') as {
      requireOptionalNativeModule?: (name: string) => OakawolWidgetNative | null;
      requireNativeModule?: (name: string) => OakawolWidgetNative;
    };
    nativeModule = core.requireOptionalNativeModule
      ? core.requireOptionalNativeModule('OakawolWidget')
      : core.requireNativeModule?.('OakawolWidget') ?? null;
  } catch {
    nativeModule = null;
  }
  return nativeModule;
}

export const hasNativeWidget = () => loadNative() !== null;

export function syncWidgetSnapshot(snapshot: WidgetSnapshot): boolean {
  const syncKey = widgetSnapshotSyncKey(snapshot);
  if (syncKey === lastSyncKey) return true;
  try {
    const ok = loadNative()?.setSnapshot(JSON.stringify(snapshot)) ?? false;
    if (ok) lastSyncKey = syncKey;
    return ok;
  } catch {
    return false;
  }
}

/**
 * Clear through the existing native setter with empty text.
 * Android then has no dated snapshot and iOS decode falls back.
 * Both widgets show the open app state with no nutrition numbers.
 * This works on current binaries so it needs no native bucket.
 */
export function clearWidgetSnapshot(): boolean {
  if (lastSyncKey === '') return true;
  try {
    const ok = loadNative()?.setSnapshot('') ?? false;
    if (ok) lastSyncKey = '';
    return ok;
  } catch {
    return false;
  }
}
