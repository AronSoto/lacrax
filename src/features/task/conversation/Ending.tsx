import { useT } from '@verbaly/react';
import { Check, CircleSlash } from 'lucide-react';
import type { Task } from '@lacrax/lib/api';
import { formatMoment } from '@lacrax/utils/format';
import { isClosed } from '@lacrax/utils/tasks';
import styles from './Ending.module.css';

// How the person left it, as one more line of what happened.
export function Ending({ task }: { task: Task }) {
  const t = useT();
  if (!isClosed(task)) return null;
  const isDone = task.status === 'done';
  const Icon = isDone ? Check : CircleSlash;
  return (
    <p className={styles.ending}>
      <Icon size={14} aria-hidden />
      {task.discarded
        ? t`You discarded its work`
        : isDone
          ? t`You marked it as done`
          : t`You cancelled it`}
      <time>{formatMoment(task.since)}</time>
    </p>
  );
}
