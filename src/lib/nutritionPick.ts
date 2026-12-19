/**
 * Identity-preserving field pick for the nutrition selector store.
 * Returns the previous object when every picked field is unchanged, so
 * subscribers rerender only when a field they read actually changes.
 */
export function pickNutritionFields<T extends object, K extends keyof T>(
  value: T,
  keys: readonly K[],
  previous: Pick<T, K> | null,
): Pick<T, K> {
  if (previous && Object.keys(previous).length === keys.length &&
      keys.every(key => Object.is(previous[key], value[key]))) return previous;
  const picked = {} as Pick<T, K>;
  for (const key of keys) picked[key] = value[key];
  return picked;
}
