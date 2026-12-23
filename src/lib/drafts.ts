import { useState } from 'react';

const kept = new Map<string, unknown>();

// What was written and not sent outlives a change of task: the queue moves on by itself.
export function useDraft<T>(key: string, empty: T) {
  const [value, setValue] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : empty));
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
