import { useApp } from '@lacrax/app/context';
import { useSettled } from '@lacrax/hooks/useSettled';
import type { Task } from '@lacrax/lib/api';

// Settles what a task waits for, and opens the next one that waits.
export function useSettle(task: Task) {
  const app = useApp();
  // Of this turn: when the task comes back with another one, it can be settled again.
  const { settle, ...state } = useSettled(`${task.since} ${task.decision?.id}`, app.run);
  return {
    ...state,
    settle: (action: () => Promise<unknown>, notice: string, onDone: () => void) =>
      settle(action, notice, () => {
        onDone();
        app.goOn(task.id);
      }),
  };
}
