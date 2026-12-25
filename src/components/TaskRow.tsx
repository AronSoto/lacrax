import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { TaskFace } from '@lacrax/components/TaskFace';
import { useNow } from '@lacrax/hooks/useNow';
import type { Task } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { formatDuration, formatMoment } from '@lacrax/utils/format';
import { isActive, needsYou, taskLine, titleOf } from '@lacrax/utils/tasks';
import styles from './TaskRow.module.css';

// A task in a list: who does it, what it needs and since when. It opens where it belongs.
export function TaskRow({ task, onOpen }: { task: Task; onOpen: (id: string) => void }) {
  const app = useApp();
  const t = useT();
  const now = useNow();
  const title = titleOf(t, task);
  const isOn = isActive(task) || needsYou(task);
  return (
    <button
      type="button"
      data-id={task.id}
      className={classes(styles.task, app.settings.density === 'compact' && styles.compact)}
      data-tip={title}
      aria-current={app.selected?.id === task.id}
      onClick={() => onOpen(task.id)}
    >
      <TaskFace task={task} works={task.status === 'running'} waits={needsYou(task)} />
      <b>{title}</b>
      <small>
        <span className="truncate">{taskLine(t, task, app.project(task.project)?.name ?? '')}</span>
        <time>{isOn ? formatDuration(t, now - task.since) : formatMoment(task.since)}</time>
      </small>
    </button>
  );
}
