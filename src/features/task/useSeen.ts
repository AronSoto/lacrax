import { useEffect } from 'react';
import { api, type Task } from '@lacrax/lib/api';
import { isFinished, isUnread } from '@lacrax/utils/tasks';

// With the task open and the window in front, what it ended with is no longer news.
export function useSeen(task: Task) {
  const { id } = task;
  const isNew = (isFinished(task) && !task.is_seen) || isUnread(task);
  useEffect(() => {
    if (!isNew) return;
    // If it cannot be written down it is still news, and that harms nobody.
    const see = () => void (document.hasFocus() && api.see(id).catch(() => {}));
    see();
    addEventListener('focus', see);
    return () => removeEventListener('focus', see);
  }, [id, isNew]);
}
