type Listener = (immersive: boolean) => void;

let immersive = false;
let fullBleed = false;
const listeners = new Set<Listener>();
const fullBleedListeners = new Set<Listener>();

export const getChatImmersive = () => immersive;
export const getChatFullBleed = () => fullBleed;

export function setChatImmersive(next: boolean): void {
  if (immersive === next) return;
  immersive = next;
  for (const listener of listeners) listener(next);
}

export function subscribeChatImmersive(listener: Listener): () => void {
  listeners.add(listener);
  listener(immersive);
  return () => { listeners.delete(listener); };
}

export function setChatFullBleed(next: boolean): void {
  if (fullBleed === next) return;
  fullBleed = next;
  for (const listener of fullBleedListeners) listener(next);
}

export function subscribeChatFullBleed(listener: Listener): () => void {
  fullBleedListeners.add(listener);
  listener(fullBleed);
  return () => { fullBleedListeners.delete(listener); };
}


// Global presentation overlays should not cover an immersive chat
// or its full-bleed transition. Read the current value synchronously
// when a lazy bridge first mounts, not one render after subscription.
export function getChatOverlayImmersive(): boolean {
  return immersive || fullBleed;
}

export function subscribeChatOverlayImmersive(listener: () => void): () => void {
  let previous = getChatOverlayImmersive();
  const notify = () => {
    const next = getChatOverlayImmersive();
    if (next === previous) return;
    previous = next;
    listener();
  };
  const removeImmersive = subscribeChatImmersive(notify);
  const removeFullBleed = subscribeChatFullBleed(notify);
  return () => { removeImmersive(); removeFullBleed(); };
}

export function chatRouteBlocksGlobalOverlays(pathname: string, chatImmersive: boolean): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return path === '/ai-chat' || (path === '/chat' && chatImmersive);
}
