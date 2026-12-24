import { useEffect, useState } from 'react';
import { type Problem, toProblem } from '@lacrax/utils/problems';
import { useOneAtATime } from './useOneAtATime';

// Loads a value and refreshes it with no flicker and no stale answers.
export function useLoad<T>(key: string, load: () => Promise<T>) {
  const [loaded, setLoaded] = useState<{ key: string; data?: T; error?: Problem }>({ key });
  const refresh = useOneAtATime(() =>
    load().then(
      (data) => setLoaded({ key, data }),
      (e) => setLoaded({ key, error: toProblem(e) }),
    ),
  );
  useEffect(() => void refresh(), [key, refresh]);
  const current: { data?: T; error?: Problem } = loaded.key === key ? loaded : {};
  return { data: current.data, error: current.error, refresh };
}
