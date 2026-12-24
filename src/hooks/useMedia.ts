import { useEffect, useState } from 'react';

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
