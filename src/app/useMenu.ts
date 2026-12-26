import { useCallback, useMemo, useState } from 'react';
import type { AskedMenu, OpenMenu } from '@lacrax/state/context';

// The menu of something of the window. There is one at most, and another one takes its place.
export function useMenu() {
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const openMenu = useCallback(
    (next: AskedMenu) => setMenu((now) => ({ ...next, key: (now?.key ?? 0) + 1 })),
    [],
  );
  const closeMenu = useCallback(
    (old: OpenMenu) => setMenu((now) => (now === old ? null : now)),
    [],
  );
  return useMemo(() => ({ menu, openMenu, closeMenu }), [menu, openMenu, closeMenu]);
}
