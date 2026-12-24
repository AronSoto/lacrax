import { useT } from '@verbaly/react';
import { Copy, Ellipsis, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Option } from '@lacrax/components/ui/Option';
import type { Task } from '@lacrax/lib/api';
import { isActive } from '@lacrax/utils/tasks';
import { DiscardDialog } from './DiscardDialog';
import { TaskFacts } from './TaskFacts';
import styles from './TaskMenu.module.css';

// What is not needed every time: the facts of a task, and what can be done with its branch.
export function TaskMenu({ task }: { task: Task }) {
  const app = useApp();
  const t = useT();
  const panel = useRef<HTMLDivElement>(null);
  const [isDiscarding, setDiscarding] = useState(false);
  const { branch } = task;
  const name = t`More about this task`;
  // The tests have no popovers, and there it is always in sight
  const choose = (action: () => void) => () => {
    panel.current?.hidePopover?.();
    action();
  };
  return (
    <>
      <IconButton
        className={styles.button}
        name={name}
        title={name}
        popoverTarget="task-menu"
        aria-haspopup="dialog"
      >
        <Ellipsis size={16} />
      </IconButton>
      <div
        ref={panel}
        id="task-menu"
        popover="auto"
        role="dialog"
        aria-label={name}
        className={styles.panel}
      >
        <div className={styles.facts}>
          <TaskFacts task={task} />
        </div>
        {!task.discarded && (
          <Option
            onClick={choose(
              () => void app.run(() => navigator.clipboard.writeText(branch), t`Copied: ${branch}`),
            )}
          >
            <Copy size={16} aria-hidden />
            {t`Copy the name of the branch`}
          </Option>
        )}
        {!task.discarded && !isActive(task) && (
          <Option onClick={choose(() => setDiscarding(true))}>
            <Trash2 size={16} aria-hidden />
            {t`Discard the work…`}
          </Option>
        )}
      </div>
      {isDiscarding && <DiscardDialog task={task} onClose={() => setDiscarding(false)} />}
    </>
  );
}
