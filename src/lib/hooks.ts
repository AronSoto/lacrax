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

// Loads a value and refreshes it with no flicker and no stale answers.
export function useLoad<T>(key: string, load: () => Promise<T>) {
  const [loaded, setLoaded] = useState<{ key: string; data?: T; error?: Problem }>({ key });
  const latest = useRef({ key, load });
  const queue = useRef({ busy: false, again: false });
  useLayoutEffect(() => {
    latest.current = { key, load };
  });
  const refresh = useCallback(async () => {
    const q = queue.current;
    if (q.busy) {
      q.again = true;
      return;
    }
    q.busy = true;
    do {
      q.again = false;
      const asked = latest.current;
      const answer = await asked.load().then(
        (data) => ({ key: asked.key, data }),
        (e) => ({ key: asked.key, error: toProblem(e) }),
      );
      if (asked.key === latest.current.key) setLoaded(answer);
      else q.again = true;
    } while (q.again);
    q.busy = false;
  }, []);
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
