type Listener = (immersive: boolean) => void;

let immersive = false;
const listeners = new Set<Listener>();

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
