type Listener = (immersive: boolean) => void;

let immersive = false;
let fullBleed = false;
const listeners = new Set<Listener>();
const fullBleedListeners = new Set<Listener>();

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
