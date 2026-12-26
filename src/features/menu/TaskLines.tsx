import { useT } from '@verbaly/react';
import { CodeXml, Copy, Repeat, Trash2, Undo2 } from 'lucide-react';
import { type OpenMenu, useApp } from '@lacrax/state/context';
import { api, type Task } from '@lacrax/lib/api';
import { editorName } from '@lacrax/utils/editors';
import { emptyPrompt, isActive, isClosed } from '@lacrax/utils/tasks';
import { Lines } from './Lines';
import { useActions } from './useActions';

export function TaskLines({
  task,
  menu,
  close,
  onDelete,
  onDiscard,
}: {
  task: Task;
  menu: OpenMenu;
  close: () => void;
  onDelete: () => void;
  onDiscard: () => void;
}) {
  const app = useApp();
  const t = useT();
  const { rename } = useActions(menu);
  const { id, branch } = task;
  const isAtWork = isActive(task);
  const editor = editorName(app.settings);
  // What it was asked for at the beginning, for whoever does it now.
  const save = async () => {
    const [first] = await api.conversation(id);
    await api.saveTask(task.project, {
      ...emptyPrompt(task),
      agent: task.agent,
      text: first?.text ?? '',
    });
    await app.reload();
  };
  return (
    <Lines
      close={close}
      groups={[
        [
          rename(t`Change the title`),
          {
            icon: Repeat,
            text: t`Save it to repeat it`,
            run: () => app.run(save, t`Saved. It is at the start.`),
          },
        ],
        [
          !isClosed(task) && {
            icon: CodeXml,
            text: t`Open in ${editor}`,
            run: () => app.run(() => api.openEditor(id)),
          },
          !task.discarded && {
            icon: Copy,
            text: t`Copy the name of the branch`,
            run: () => app.run(() => navigator.clipboard.writeText(branch), t`Copied: ${branch}`),
          },
        ],
        [
          {
            icon: Trash2,
            text: t`Delete…`,
            // Until it is closed, part of its work may be only in its copy.
            note: isClosed(task) ? undefined : t`Finish it or discard it first`,
            isOff: !isClosed(task),
            run: onDelete,
            loses: true,
          },
          !task.discarded && {
            icon: Undo2,
            text: t`Discard the work…`,
            note: isAtWork ? t`Stop it first` : undefined,
            isOff: isAtWork,
            run: onDiscard,
            loses: true,
          },
        ],
      ]}
    />
  );
}
