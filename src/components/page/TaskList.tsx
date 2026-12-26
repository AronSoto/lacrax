import { useId } from 'react';
import { useApp } from '@lacrax/state/context';
import type { Task } from '@lacrax/lib/api';
import { TaskRow } from './TaskRow';
import styles from './TaskList.module.css';

// Under a box, the tasks of that place. With none, there is nothing to say.
export function TaskList({ title, tasks }: { title: string; tasks: Task[] }) {
  const app = useApp();
  const id = useId();
  if (!tasks.length) return null;
  return (
    <section className={styles.list} aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} onOpen={app.openTask} />
      ))}
    </section>
  );
}
