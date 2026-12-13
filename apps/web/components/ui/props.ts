/**
 * Returns a copy of props without the listed keys, so a component can pass
 * the rest on to the element it renders.
 */
export function omitProps<T extends object, K extends keyof T>(props: T, keys: readonly K[]): Omit<T, K> {
  const rest: Partial<T> = { ...props };
  for (const key of keys) delete rest[key];
  return rest as Omit<T, K>;
}
