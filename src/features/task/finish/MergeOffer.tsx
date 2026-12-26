import { useT } from '@verbaly/react';
import { ExternalLink, GitMerge, GitPullRequest } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Bone, Skeleton } from '@lacrax/components/ui/Skeleton';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api, type Fit, type Task } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { explain } from '@lacrax/utils/problems';
import { emptyPrompt, fileList, pullName } from '@lacrax/utils/tasks';
import { PullDialog } from './PullDialog';
import styles from './MergeOffer.module.css';

// Where the work of a closed task is, and how it gets to the folder of the person or to GitHub.
export function MergeOffer({ task, onSettled }: { task: Task; onSettled?: () => void }) {
  const app = useApp();
  const t = useT();
  const { data, error, refresh } = useLoad(`${task.id} ${task.since}`, () =>
    Promise.all([api.checkMerge(task.id), api.pullOffer(task.id)]),
  );
  const [check, pull] = data ?? [];
  const { branch, started_from, pull_request } = task;
  const isIn = check?.fit === 'merged' || check?.fit === 'placed';
  // Each time it is a trip to GitHub: only while there is something left to offer.
  const itsUrl = check && !isIn ? pull_request : '';
  const { data: pullState, refresh: lookAtPull } = useLoad(itsUrl, () =>
    itsUrl ? api.pullState(task.id) : Promise.resolve(null),
  );
  const [busy, setBusy] = useState(false);
  const [isPublishing, setPublishing] = useState(false);
  const { github, openDialog } = app;
  const isAsked = !!github.info || !!github.error || github.running;
  const canPublish = !!pull?.repo;
  const { refresh: askGithub } = github;
  useEffect(() => {
    if (canPublish && !isAsked) void askGithub();
  }, [canPublish, isAsked, askGithub]);
  // The person commits, changes branch or closes the PR in another window, and comes back.
  useEffect(() => {
    const look = () => {
      void refresh();
      void lookAtPull();
    };
    addEventListener('focus', look);
    return () => removeEventListener('focus', look);
  }, [refresh, lookAtPull]);
  const run = async (action: () => Promise<unknown>, notice?: string) => {
    if (busy) return;
    setBusy(true);
    const isDone = await app.run(action, notice);
    await refresh();
    setBusy(false);
    return isDone;
  };

  const { into = '', files: found = [] } = check ?? {};
  const files = fileList(t, found);
  const merge = async () => {
    if (await run(() => api.merge(task.id, into))) onSettled?.();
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
      <Button
        key="merge"
        variant={pull_request ? 'quiet' : undefined}
        disabled={busy}
        onClick={() => void merge()}
      >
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

  const hasPull = !!check && !!pull_request && !isIn;
  const itsPull = pullName(pull_request);
  const isBehind = !!pull?.is_behind;
  const isMergedThere = pullState === 'merged';
  // All of it is there: merging it here too would clash with it later.
  const isDoneThere = hasPull && isMergedThere && !isBehind;
  const isOver = pullState === 'closed' || isMergedThere;
  const aboutPull = isDoneThere
    ? t`Its PR, ${itsPull}, is already merged on GitHub. Update your folder to have it here.`
    : isMergedThere
      ? t`Its PR, ${itsPull}, was merged without what was done since.`
      : isOver
        ? t`Its PR, ${itsPull}, was closed without merging.`
        : isBehind
          ? t`Its PR is ${itsPull}, without what was done since.`
          : t`Its PR is ${itsPull}.`;
  const canMerge = check?.fit === 'ready' || isDoneThere;
  const line = !hasPull ? text : canMerge ? aboutPull : `${aboutPull} ${text}`;
  const isConnected = !github.info || github.info.state === 'ready';
  const publish = (what: string) => (
    <Button
      variant={pull_request ? undefined : 'quiet'}
      disabled={busy}
      onClick={() => (isConnected ? setPublishing(true) : openDialog('connections'))}
    >
      <GitPullRequest size={14} aria-hidden />
      {isConnected ? what : t`Connect GitHub`}
    </Button>
  );
  const seeIt = (
    <Button variant="quiet" onClick={() => void run(() => api.openLink(pull_request))}>
      <ExternalLink size={14} aria-hidden />
      {t`See it on GitHub`}
    </Button>
  );
  return (
    <div className={styles.offer}>
      <p className={classes(styles.text, 'muted selectable')} role="status">
        {line}
      </p>
      <div className={styles.actions}>
        {!data && !error && (
          <Skeleton name={t`Loading…`}>
            <Bone width={150} height={32} />
          </Skeleton>
        )}
        {hasPull && canPublish && isOver && !isDoneThere && publish(t`Create another PR`)}
        {hasPull && canPublish && !isOver && isBehind && publish(t`Upload the new work`)}
        {!isDoneThere && action}
        {!pull_request && canPublish && !isIn && publish(t`Create a PR`)}
        {!!pull_request && seeIt}
      </div>
      {isPublishing && (
        <PullDialog
          task={task}
          onClose={() => {
            setPublishing(false);
            void refresh();
          }}
          onPublished={() => onSettled?.()}
        />
      )}
    </div>
  );
}
