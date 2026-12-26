import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { ConfirmDialog } from '@lacrax/components/page/ConfirmDialog';
import { forgetLoaded } from '@lacrax/hooks/useLoad';
import { api, type Task } from '@lacrax/lib/api';
import { programNames } from '@lacrax/utils/ais';
import { hasWork, titleOf } from '@lacrax/utils/tasks';

// A conversation goes away for good. The work of a task is of the person, and stays in its branch.
export function DeleteDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const app = useApp();
  const t = useT();
  const { branch } = task;
  const [title, program] = [titleOf(t, task), programNames[task.ai]];
  const name = t`Delete “${title}”?`;
  const remove = async () => {
    const isGone = await app.run(() => api.deleteTask(task.id), t`Deleted.`);
    if (isGone) {
      forgetLoaded();
      await app.reload();
    }
    onClose();
  };
  return (
    <ConfirmDialog name={name} lose={t`Delete`} onLose={() => void remove()} onClose={onClose}>
      <p>
        {hasWork(task)
          ? t`What was said and what was attached are deleted from Lacrax. Its work stays in the branch ${branch}.`
          : t`What was said, what was attached and the files it wrote are deleted from Lacrax.`}
      </p>
      <p className="muted">
        {t`It cannot be undone. ${program} keeps its own history, which Lacrax does not touch.`}
      </p>
    </ConfirmDialog>
  );
}
