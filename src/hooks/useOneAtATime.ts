import { useCallback, useLayoutEffect, useRef } from 'react';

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
