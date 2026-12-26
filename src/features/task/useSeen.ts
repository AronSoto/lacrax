import { useEffect, useEffectEvent } from 'react';
import { useOnFocus } from '@lacrax/hooks/useOnFocus';
import { api, type Task } from '@lacrax/lib/api';
import { isFinished, isUnread } from '@lacrax/utils/tasks';

// With the task open and the window in front, what it ended with is no longer news.
export function useSeen(task: Task) {
  const { id } = task;
  const isNew = (isFinished(task) && !task.is_seen) || isUnread(task);
  // If it cannot be written down it is still news, and that harms nobody.
  const see = () => document.hasFocus() && api.see(id).catch(() => {});
  const onNew = useEffectEvent(() => void see());
  useEffect(() => {
    if (isNew) onNew();
  }, [id, isNew]);
  useOnFocus(see, isNew);
}
