import { useEffect, useState } from 'react';
import { type Problem, toProblem } from '@lacrax/utils/problems';
import { useOneAtATime } from './useOneAtATime';

const MOST = 40;
const kept = new Map<string, unknown>();

// What was deleted, for good: also what the window still had of it.
export const forgetLoaded = () => kept.clear();

function keep(name: string, data: unknown) {
  // The last one that was seen is the last one to go.
  kept.delete(name);
  kept.set(name, data);
  if (kept.size > MOST) kept.delete(kept.keys().next().value!);
}

// Loads a value and refreshes it with no flicker and no stale answers.
export function useLoad<T>(
  key: string,
  load: () => Promise<T>,
  // What was seen before comes back at once. Never for what the person decides on.
  as?: string,
) {
  const name = as && `${as} ${key}`;
  const [loaded, setLoaded] = useState<{ key: string; data?: T; error?: Problem }>();
  const refresh = useOneAtATime(() =>
    load().then(
      (data) => {
        if (name) keep(name, data);
        setLoaded({ key, data });
      },
      (e) => setLoaded({ key, error: toProblem(e) }),
    ),
  );
  useEffect(() => void refresh(), [key, refresh]);
  const before = name ? (kept.get(name) as T | undefined) : undefined;
  const current: { data?: T; error?: Problem } = loaded?.key === key ? loaded : { data: before };
  return { data: current.data, error: current.error, refresh };
}
