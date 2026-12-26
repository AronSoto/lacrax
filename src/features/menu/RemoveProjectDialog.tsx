import { useT } from '@verbaly/react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { api, type Project } from '@lacrax/lib/api';
import { isClosed } from '@lacrax/utils/tasks';

// Out of Lacrax, and nothing else. With a task open its work could be lost of sight, so it stays.
export function RemoveProjectDialog({
  project: { id, name },
  onClose,
}: {
  project: Project;
  onClose: () => void;
}) {
  const app = useApp();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const own = app.tasks.filter((task) => task.project === id);
  const open = own.filter((task) => !isClosed(task)).length;
  if (open > 0)
    return (
      <Dialog
        name={t`${name} cannot be removed yet`}
        width={460}
        onClose={onClose}
        actions={
          <>
            <Button
              variant="primary"
              onClick={() => {
                onClose();
                app.openPlace('project', id);
              }}
            >
              {t`See its tasks`}
            </Button>
            <Button onClick={onClose}>{t`Cancel`}</Button>
          </>
        }
      >
        <p>
          {t`{${open} | one: It has # open task. Finish it or discard it first, and its work is not lost. | other: It has # open tasks. Finish them or discard them first, and their work is not lost.}`}
        </p>
      </Dialog>
    );
  const remove = async () => {
    setBusy(true);
    await app.run(() => api.removeProject(id), t`Removed. Its folder is still on your PC.`);
    await app.reload();
    onClose();
  };
  return (
    <Dialog
      name={t`Remove ${name} from Lacrax?`}
      width={460}
      onClose={onClose}
      actions={
        <>
          <Button variant="primary" onClick={onClose}>
            {t`Keep it`}
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => void remove()}>
            {t`Remove`}
          </Button>
        </>
      }
    >
      <p>{t`Your folder and its branches stay as they are.`}</p>
      <p className="muted">
        {own.length
          ? t`Its tasks are no longer seen, and they are back if you add the folder again. What you always allow in it is forgotten.`
          : t`You can add it again whenever you want. What you always allow in it is forgotten.`}
      </p>
    </Dialog>
  );
}
