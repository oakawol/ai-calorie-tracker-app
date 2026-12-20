let total = 0;
const listeners = new Set<(value: number) => void>();
export function setSocialUnread(value: number) {
  const next = Math.max(0, Math.floor(value));
  if (next === total) return;
  total = next;
  listeners.forEach(listener => listener(total));
}
export function subscribeSocialUnread(listener: (value: number) => void) {
  listeners.add(listener);
  listener(total);
  return () => { listeners.delete(listener); };
}
