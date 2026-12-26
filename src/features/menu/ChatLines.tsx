import { useT } from '@verbaly/react';
import { FolderOpen, Trash2 } from 'lucide-react';
import { type OpenMenu, useApp } from '@lacrax/state/context';
import { api, type Task } from '@lacrax/lib/api';
import { isActive } from '@lacrax/utils/tasks';
import { Lines } from './Lines';
import { useActions } from './useActions';

// A chat has no copy and no branch: only a folder of its own, and what was said.
export function ChatLines({
  chat,
  menu,
  close,
  onDelete,
}: {
  chat: Task;
  menu: OpenMenu;
  close: () => void;
  onDelete: () => void;
}) {
  const app = useApp();
  const t = useT();
  const { rename, pin } = useActions(menu);
  const isAtWork = isActive(chat);
  return (
    <Lines
      close={close}
      groups={[
        [
          rename(t`Change the title`),
          pin(chat.is_pinned),
          {
            icon: FolderOpen,
            text: t`Open its folder`,
            run: () => app.run(() => api.openFolder(chat.id)),
          },
        ],
        [
          {
            icon: Trash2,
            text: t`Delete…`,
            note: isAtWork ? t`Stop the chat first` : undefined,
            isOff: isAtWork,
            run: onDelete,
            loses: true,
          },
        ],
      ]}
    />
  );
}
