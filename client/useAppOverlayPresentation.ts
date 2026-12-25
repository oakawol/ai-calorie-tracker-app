import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { chatRouteBlocksGlobalOverlays, getChatOverlayImmersive, subscribeChatOverlayImmersive } from '../shared/chatImmersive';

function subscribeAppActive(listener: () => void): () => void {
  const subscription = AppState.addEventListener('change', listener);
  return () => subscription.remove();
}
const getAppActive = () => AppState.currentState === 'active';

// Presentation only: background update/download and reminder settings
// intentionally retain their own work lifecycles.
export function canPresentAppOverlay(pathname: string): boolean {
  return getAppActive() && !chatRouteBlocksGlobalOverlays(pathname, getChatOverlayImmersive());
}

export function useAppOverlayPresentation(pathname: string): boolean {
  const immersive = useSyncExternalStore(subscribeChatOverlayImmersive, getChatOverlayImmersive, getChatOverlayImmersive);
  const active = useSyncExternalStore(subscribeAppActive, getAppActive, getAppActive);
  return active && !chatRouteBlocksGlobalOverlays(pathname, immersive);
}
