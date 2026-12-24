/** Cache module evaluation, not mounted tab instances. A failed optional
 * warm must not poison a later real navigation. */
export function createTabModuleCache<K, T>(load: (key: K) => T) {
  const modules = new Map<K, T>();
  return {
    load(key: K): T {
      if (modules.has(key)) return modules.get(key)!;
      const value = load(key);
      modules.set(key, value);
      return value;
    },
    loaded(key: K): boolean { return modules.has(key); },
  };
}
