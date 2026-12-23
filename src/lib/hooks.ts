import { listen } from '@tauri-apps/api/event';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { type Problem, toProblem } from './problems';

// Listens to a backend event with the latest version of the listener.
export function useBackendEvent<T>(name: string, listener: (payload: T) => unknown) {
  const onEvent = useEffectEvent((payload: T) => void listener(payload));
  useEffect(() => {
    const subscription = listen<T>(name, (e) => onEvent(e.payload));
    return () => void subscription.then((stop) => stop());
  }, [name]);
}

// One at a time: whatever is asked meanwhile becomes a single one more, with the latest version.
export function useOneAtATime(job: () => Promise<void>) {
  const latest = useRef(job);
  const queue = useRef<{ running?: Promise<void>; again: boolean }>({ again: false });
  useLayoutEffect(() => {
    latest.current = job;
  });
  // It ends when nothing is left to run, so what was asked for is already there.
  return useCallback(() => {
    const q = queue.current;
    q.again = true;
    q.running ??= (async () => {
      try {
        while (q.again) {
          q.again = false;
          await latest.current();
        }
      } finally {
        // In the same step the loop ends: a call in between would wait for nobody.
        q.running = undefined;
      }
    })();
    return q.running;
  }, []);
}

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

// Repaints every so often, for the waiting times.
export function useNow(ms = 20000) {
  const [now, setState] = useState(Date.now);
  useEffect(() => {
    const i = setInterval(() => setState(Date.now()), ms);
    return () => clearInterval(i);
  }, [ms]);
  return now;
}

export function useMedia(query: string) {
  const [matches, setState] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query),
      f = () => setState(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [query]);
  return matches;
}
