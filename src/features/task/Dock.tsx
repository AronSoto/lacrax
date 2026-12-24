import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { api, type Task } from '@lacrax/lib/api';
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
      {task.status === 'permission' ? (
        <PermissionTurn key={turn} task={task} onStop={stop} />
      ) : task.status === 'question' ? (
        <QuestionTurn key={turn} task={task} />
      ) : (
        <MessageTurn task={task} onStop={stop} />
      )}
    </div>
  );
}
