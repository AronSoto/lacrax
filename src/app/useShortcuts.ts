import { useEffect, useEffectEvent } from 'react';
import type { AppValue } from '@lacrax/state/context';

// The keys that work anywhere, all with Ctrl. None of them allows anything.
export function useShortcuts({
  openDialog,
  goHome,
  toggleSidebar,
}: Pick<AppValue, 'openDialog' | 'goHome' | 'toggleSidebar'>) {
  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    if (!e.ctrlKey || e.altKey || e.shiftKey) return;
    const keys: Record<string, () => void> = {
      k: () => openDialog('palette'),
      ',': () => openDialog('settings'),
      n: () => {
        openDialog('');
        // What is being written, like a name, is kept as on pressing outside of it
        (document.activeElement as HTMLElement | null)?.blur();
        goHome();
      },
      b: () => {
        // Held down, it would open and close
        if (!e.repeat) toggleSidebar();
      },
    };
    const act = keys[e.key.toLowerCase()];
    if (!act) return;
    e.preventDefault();
    act();
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onShortcut(e);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
}
