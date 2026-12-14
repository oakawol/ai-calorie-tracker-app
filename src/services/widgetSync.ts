import { Platform } from 'react-native';
import type { WidgetSnapshot } from '../../shared/widgetData';

interface OakawolWidgetNative {
  setSnapshot(json: string): boolean;
}

let nativeModule: OakawolWidgetNative | null | undefined;
let lastJson = '';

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

export function syncWidgetSnapshot(snapshot: WidgetSnapshot): boolean {
  const json = JSON.stringify(snapshot);
  if (json === lastJson) return true;
  try {
    const ok = loadNative()?.setSnapshot(json) ?? false;
    if (ok) lastJson = json;
    return ok;
  } catch {
    return false;
  }
}
