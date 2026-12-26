import { useT } from '@verbaly/react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { Lines, Skeleton } from '@lacrax/components/ui/Skeleton';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api, type Task } from '@lacrax/lib/api';

// The only thing that loses work: it says how much, and the button at hand keeps it.
export function DiscardDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const app = useApp();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const { branch, pull_request } = task;
  // As it is now: the person may have written in the copy, or undone what was merged.
  const { data: loss, error } = useLoad(task.id, () => api.loss(task.id));
  const { added = 0, kept_in = '' } = loss ?? {};
  const title = t`Discard the work of this task?`;
  const lost = kept_in
    ? t`Its branch ${branch} is deleted. All its work is already in ${kept_in}, and stays there.`
    : pull_request
      ? t`Its branch and its copy are deleted from this PC. What you uploaded stays on GitHub, in its PR, and whatever was done after that is lost.`
      : added
        ? t`{${added} | one: Its branch and its copy are deleted, with # new line that is nowhere else. | other: Its branch and its copy are deleted, with # new lines that are nowhere else.}`
        : t`Its branch and its copy are deleted, with all that the agent did.`;
  const discard = async () => {
    setBusy(true);
    await app.run(() => api.discard(task.id), t`Discarded.`);
    await app.reload();
    onClose();
  };
  return (
    <Dialog
      name={title}
      width={460}
      onClose={onClose}
      actions={
        <>
          <Button variant="primary" onClick={onClose}>
            {t`Keep it`}
          </Button>
          <Button
            variant="danger"
            disabled={busy || !(loss || error)}
            onClick={() => void discard()}
          >
            {t`Discard`}
          </Button>
        </>
      }
    >
      {loss || error ? (
        <p role="status">{lost}</p>
      ) : (
        <Skeleton name={t`Looking at what would be lost…`}>
          <Lines of={2} />
        </Skeleton>
      )}
      <p className="muted">{t`It cannot be undone. The conversation stays in its project.`}</p>
    </Dialog>
  );
}
