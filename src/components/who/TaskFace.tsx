import { useApp } from '@lacrax/state/context';
import type { Task } from '@lacrax/lib/api';
import { Face } from './Face';

// Who does a task, by its face. How the task is, only where it is told with words too.
export function TaskFace({
  task,
  size,
  works,
  thinks,
  waits,
}: {
  task: Pick<Task, 'ai' | 'agent'>;
  size?: number;
  works?: boolean;
  thinks?: boolean;
  waits?: boolean;
}) {
  const app = useApp();
  const seed = app.agent(task.agent)?.face;
  const how = { size, works, thinks, waits };
  return <Face ai={task.ai} seed={seed} {...how} />;
}
