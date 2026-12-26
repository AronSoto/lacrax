import { useEffect, useLayoutEffect, useRef } from 'react';

// As long as a double click: what was pressed a moment ago was something else.
const STILL = 500;

// Whether what is under the mouse has been there long enough to be what the person meant to press.
export function useStill(shown: string) {
  const thread = useRef<HTMLDivElement>(null);
  const moved = useRef(0);
  // It has just come, in the place of whatever led to it.
  useLayoutEffect(() => {
    moved.current = Date.now();
  }, [shown]);
  // What grows above pushes it. What the person scrolls does not: they see where it goes.
  useEffect(() => {
    const seen = new ResizeObserver(() => {
      moved.current = Date.now();
    });
    seen.observe(thread.current!);
    return () => seen.disconnect();
  }, []);
  return { thread, isStill: () => Date.now() - moved.current >= STILL };
}
