import type { MouseEvent } from 'react';
import { isSame, type ItemAt, useApp } from './context';

// How the menu of something is asked for: its three dots, the right button or the key for it.
export function useItemMenu(item: ItemAt) {
  const app = useApp();
  const ask = (from: Element) => app.openMenu({ ...item, at: from.getBoundingClientRect() });
  return {
    isOpen: isSame(app.menu, item),
    ask,
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault();
      // The key has no mouse: it opens under what has the focus.
      if (e.button !== 2) return ask(e.currentTarget);
      app.openMenu({ ...item, at: { x: e.clientX, y: e.clientY, width: 0, height: 0 } });
    },
  };
}
