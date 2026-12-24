import { useT } from '@verbaly/react';
import { GitMerge } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api, type Fit, type Task } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { explain } from '@lacrax/utils/problems';
import { emptyPrompt, fileList } from '@lacrax/utils/tasks';
import styles from './MergeOffer.module.css';

// Where the work of a closed task is, and how it gets to the folder of the person.
export function MergeOffer({ task, onPlaced }: { task: Task; onPlaced?: () => void }) {
  const app = useApp();
  const t = useT();
  const {
    data: check,
    error,
    refresh,
  } = useLoad(`${task.id} ${task.since}`, () => api.checkMerge(task.id));
  const [busy, setBusy] = useState(false);
  // The person commits or changes branch in another window, and comes back.
  useEffect(() => {
    const look = () => void refresh();
    addEventListener('focus', look);
    return () => removeEventListener('focus', look);
  }, [refresh]);
  const run = async (action: () => Promise<unknown>, notice?: string) => {
    if (busy) return;
    setBusy(true);
    const isDone = await app.run(action, notice);
    await refresh();
    setBusy(false);
    return isDone;
  };

  const { branch, started_from } = task;
  const { into = '', files: found = [] } = check ?? {};
  const files = fileList(t, found);
  const merge = async () => {
    if (await run(() => api.merge(task.id, into))) onPlaced?.();
  };
  const askTheAgent = () => {
    const text = t`${into} changed while you worked, and your branch clashes with it in ${files}. Merge ${into} into your branch, solve it keeping what both sides wanted, and commit it.`;
    return run(() => api.send(task.id, { ...emptyPrompt(task), text }), t`Message sent.`);
  };
  const openFolder = (
    <Button variant="quiet" onClick={() => void run(() => api.openProject(task.project))}>
      {t`Open your folder`}
    </Button>
  );
  const here = t`Its work is in ${branch}.`;
  const says: Record<Fit, [text: string, action?: ReactNode]> = {
    ready: [
      started_from && started_from !== into ? t`${here} It started from ${started_from}.` : here,
      <Button key="merge" disabled={busy} onClick={() => void merge()}>
        <GitMerge size={14} aria-hidden />
        {t`Merge into ${into}`}
      </Button>,
    ],
    merged: [t`Its work is already in ${into}.`],
    placed: [
      t`Its changes are in your folder, ready and with no commit, so that you read them first.`,
      openFolder,
    ],
    clash: [
      t`It clashes with what changed in ${into}: ${files}.`,
      <Button key="clash" disabled={busy} onClick={() => void askTheAgent()}>
        {t`Ask the agent to solve it`}
      </Button>,
    ],
    changed: [
      t`To merge it, first commit or put away what you have changed in your folder: ${files}.`,
      openFolder,
    ],
    in_the_way: [
      t`To merge it, first move these files of your folder, which git does not watch: ${files}.`,
      openFolder,
    ],
    no_branch: [t`${here} To merge it, switch to a branch in your folder.`],
  };
  const [text, action] = check ? says[check.fit] : [error ? explain(t, error) : here];
  return (
    <div className={styles.offer}>
      <p className={classes(styles.text, 'muted selectable')} role="status">
        {text}
      </p>
      {action}
    </div>
  );
}
