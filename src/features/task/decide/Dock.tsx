import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { api, type Task } from '@lacrax/lib/api';
import { hasWork, waitsForLimit } from '@lacrax/utils/tasks';
import { LimitTurn } from './LimitTurn';
import { MergeOffer } from '@lacrax/features/task/finish/MergeOffer';
import { MessageTurn } from './MessageTurn';
import { PermissionTurn } from './PermissionTurn';
import { QuestionTurn } from './QuestionTurn';
import styles from './Dock.module.css';

// Under what scrolls, whatever it is the turn to do: nothing moves it under a click.
export function Dock({ task }: { task: Task }) {
  const app = useApp();
  const t = useT();
  const turn = `${task.since} ${task.decision?.id}`;
  const stop = () => void app.run(() => api.stop(task.id), t`Task stopped.`);
  return (
    <div className={styles.dock}>
      {hasWork(task) && (
        <div className={styles.offer}>
          <MergeOffer task={task} />
        </div>
      )}
      {task.status === 'permission' ? (
        <PermissionTurn key={turn} task={task} onStop={stop} />
      ) : task.status === 'question' ? (
        <QuestionTurn key={turn} task={task} />
      ) : task.status === 'limit' || waitsForLimit(task) ? (
        <LimitTurn key={turn} task={task} onStop={stop} />
      ) : (
        <MessageTurn task={task} onStop={stop} />
      )}
    </div>
  );
}
