import { useT } from '@verbaly/react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { api, type Task } from '@lacrax/lib/api';
import { programNames } from '@lacrax/utils/ais';
import { hasWork, titleOf } from '@lacrax/utils/tasks';
import styles from './DeleteDialog.module.css';

// A conversation goes away for good. The work of a task is of the person, and stays in its branch.
export function DeleteDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const app = useApp();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const { branch } = task;
  const [title, program] = [titleOf(t, task), programNames[task.ai]];
  const name = t`Delete “${title}”?`;
  const remove = async () => {
    setBusy(true);
    const isGone = await app.run(() => api.deleteTask(task.id), t`Deleted.`);
    if (isGone) await app.reload();
    onClose();
  };
  return (
    <Dialog name={name} width={460} onClose={onClose}>
      <div className={styles.delete}>
        <h2>{name}</h2>
        <p>
          {hasWork(task)
            ? t`What was said and its images are deleted from Lacrax. Its work stays in the branch ${branch}.`
            : t`What was said, its images and the files it wrote are deleted from Lacrax.`}
        </p>
        <p className="muted">
          {t`It cannot be undone. ${program} keeps its own history, which Lacrax does not touch.`}
        </p>
        <div className={styles.actions}>
          <Button variant="primary" onClick={onClose}>
            {t`Keep it`}
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => void remove()}>
            {t`Delete`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
