import { useT } from '@verbaly/react';
import { Copy, Ellipsis, FolderOpen, Pencil, Repeat, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Option } from '@lacrax/components/ui/Option';
import { Popover } from '@lacrax/components/ui/Popover';
import { api, type Task } from '@lacrax/lib/api';
import { emptyPrompt, isActive, isChat, isClosed } from '@lacrax/utils/tasks';
import { DeleteDialog } from '@lacrax/features/task/finish/DeleteDialog';
import { DiscardDialog } from '@lacrax/features/task/finish/DiscardDialog';
import { TaskFacts } from './TaskFacts';
import styles from './TaskMenu.module.css';

// What is not needed every time: the facts of a task, and what can be done with its branch.
export function TaskMenu({ task, onRename }: { task: Task; onRename: () => void }) {
  const app = useApp();
  const t = useT();
  const [asks, setAsks] = useState<'discard' | 'delete' | ''>('');
  const inChat = isChat(task);
  // Until a task is closed, part of its work may be only in its copy.
  const canDelete = inChat ? !isActive(task) : isClosed(task);
  // What it was asked for at the beginning, for whoever does it now.
  const save = async () => {
    const [first] = await api.conversation(task.id);
    await api.saveTask(task.project, {
      ...emptyPrompt(task),
      agent: task.agent,
      text: first?.text ?? '',
    });
    await app.reload();
  };
  const { branch } = task;
  const name = inChat ? t`More about this chat` : t`More about this task`;
  return (
    <>
      <Popover
        name={name}
        side="end"
        className={styles.panel}
        button={(opens) => (
          <IconButton name={name} {...opens}>
            <Ellipsis size={16} />
          </IconButton>
        )}
      >
        {(close) => {
          const choose = (action: () => void) => () => {
            close();
            action();
          };
          return (
            <>
              <div className={styles.facts}>
                <TaskFacts task={task} />
              </div>
              <Option onClick={choose(onRename)}>
                <Pencil size={16} aria-hidden />
                {t`Change the title`}
              </Option>
              {inChat ? (
                <Option onClick={choose(() => void app.run(() => api.openFolder(task.id)))}>
                  <FolderOpen size={16} aria-hidden />
                  {t`Open its folder`}
                </Option>
              ) : (
                <Option onClick={choose(() => void app.run(save, t`Saved. It is at the start.`))}>
                  <Repeat size={16} aria-hidden />
                  {t`Save it to repeat it`}
                </Option>
              )}
              {!inChat && !task.discarded && (
                <Option
                  onClick={choose(
                    () =>
                      void app.run(
                        () => navigator.clipboard.writeText(branch),
                        t`Copied: ${branch}`,
                      ),
                  )}
                >
                  <Copy size={16} aria-hidden />
                  {t`Copy the name of the branch`}
                </Option>
              )}
              {!inChat && !task.discarded && !isActive(task) && (
                <Option onClick={choose(() => setAsks('discard'))}>
                  <Undo2 size={16} aria-hidden />
                  {t`Discard the work…`}
                </Option>
              )}
              {canDelete && (
                <Option onClick={choose(() => setAsks('delete'))}>
                  <Trash2 size={16} aria-hidden />
                  {t`Delete…`}
                </Option>
              )}
            </>
          );
        }}
      </Popover>
      {asks === 'discard' && <DiscardDialog task={task} onClose={() => setAsks('')} />}
      {asks === 'delete' && <DeleteDialog task={task} onClose={() => setAsks('')} />}
    </>
  );
}
