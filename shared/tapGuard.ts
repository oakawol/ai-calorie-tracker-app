/**
 * One in flight action per key. A rapid second tap on the same
 * saved meal is ignored until the first add finishes, even when
 * saving is slow. A different meal, date or meal slot still works.
 */
export function createTapGuard() {
  const active = new Set<string>();
  return {
    tryStart(key: string): boolean {
      if (active.has(key)) return false;
      active.add(key);
      return true;
    },
    finish(key: string): void {
      active.delete(key);
    },
    isActive(key: string): boolean {
      return active.has(key);
    },
  };
}
