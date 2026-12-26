import { useT } from '@verbaly/react';
import { Pencil, Pin, PinOff } from 'lucide-react';
import { type OpenMenu, useApp } from '@lacrax/state/context';
import { api } from '@lacrax/lib/api';
import type { Line } from './Lines';

// What the menus of an agent, of a project and of a chat have in common.
export function useActions(menu: OpenMenu) {
  const app = useApp();
  const t = useT();
  const { kind, id, spot } = menu;
  const rename = (text: string): Line => ({
    icon: Pencil,
    text,
    run: () => {
      // With only its icon in sight there is no room to write: it is changed in its page.
      const isFolded = spot === 'sidebar' && app.folded;
      if (isFolded) {
        if (kind === 'task') app.openTask(id);
        else app.openPlace(kind, id);
      }
      app.setNaming({ kind, id, spot: isFolded ? 'page' : spot });
    },
  });
  const pin = (isPinned: boolean): Line => ({
    icon: isPinned ? PinOff : Pin,
    text: isPinned ? t`Unpin` : t`Pin to the top`,
    run: () =>
      app.run(
        () => api.pin(kind, id, !isPinned),
        isPinned ? t`It is no longer pinned.` : t`Pinned to the top.`,
      ),
  });
  return { rename, pin };
}
