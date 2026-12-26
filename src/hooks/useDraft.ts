import { useState } from 'react';

const kept = new Map<string, unknown>();

// Leaves it in another box, after what that one already keeps.
export const addToDraft = <T>(key: string, value: T, join: (before: T, after: T) => T) =>
  void kept.set(key, kept.has(key) ? join(kept.get(key) as T, value) : value);

// What was written and not sent is there again on coming back.
export function useDraft<T>(
  key: string,
  empty: T,
  isWorthKeeping: (kept: T) => boolean = () => true,
) {
  const [value, setValue] = useState<T>(() => {
    const before = kept.has(key) ? (kept.get(key) as T) : undefined;
    return before !== undefined && isWorthKeeping(before) ? before : empty;
  });
  const write = (next: T) => {
    kept.set(key, next);
    setValue(next);
  };
  const clear = (next = empty) => {
    kept.delete(key);
    setValue(next);
  };
  return [value, write, clear] as const;
}
