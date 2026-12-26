import { useT } from '@verbaly/react';
import { memo } from 'react';
import { type ItemAt, useApp } from '@lacrax/state/context';
import { useItemMenu } from '@lacrax/state/useItemMenu';
import { useNaming } from '@lacrax/state/useNaming';
import { NameBox } from '@lacrax/components/page/NameBox';
import { TaskFace } from '@lacrax/components/who/TaskFace';
import { useNow } from '@lacrax/hooks/useNow';
import type { Task } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { formatDuration, formatMoment } from '@lacrax/utils/format';
import { isActive, needsYou, taskLine, titleOf } from '@lacrax/utils/tasks';
import styles from './TaskRow.module.css';

// Kept while its task is the same: a letter in the box over a long list painted all of them.
export const TaskRow = memo(Row);

// A task in a list: who does it, what it needs and since when. It opens where it belongs.
function Row({ task, onOpen }: { task: Task; onOpen: (id: string) => void }) {
  const app = useApp();
  const t = useT();
  const now = useNow();
  const title = titleOf(t, task);
  const isOn = isActive(task) || needsYou(task);
  const item: ItemAt = { kind: 'task', id: task.id, spot: 'list' };
  const { isOpen, onContextMenu } = useItemMenu(item);
  const { isNaming, onEnd } = useNaming(item, title);
  return (
    <>
      {isNaming && <NameBox name={title} label={t`Title`} onEnd={onEnd} />}
      <button
        type="button"
        data-id={task.id}
        className={classes(styles.task, app.settings.density === 'compact' && styles.compact)}
        data-tip={title}
        data-asked={isOpen || undefined}
        hidden={isNaming}
        aria-current={app.selected?.id === task.id}
        onClick={() => onOpen(task.id)}
        onContextMenu={onContextMenu}
      >
        <TaskFace task={task} works={task.status === 'running'} waits={needsYou(task)} />
        <b>{title}</b>
        <small>
          <span className="truncate">
            {taskLine(t, task, app.project(task.project)?.name ?? '')}
          </span>
          <time>{isOn ? formatDuration(t, now - task.since) : formatMoment(task.since)}</time>
        </small>
      </button>
    </>
  );
}
