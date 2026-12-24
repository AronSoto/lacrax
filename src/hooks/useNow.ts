import { useEffect, useState } from 'react';

// Repaints every so often, for the waiting times.
export function useNow(ms = 20000) {
  const [now, setState] = useState(Date.now);
  useEffect(() => {
    const i = setInterval(() => setState(Date.now()), ms);
    return () => clearInterval(i);
  }, [ms]);
  return now;
}
