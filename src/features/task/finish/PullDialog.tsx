import { useT } from '@verbaly/react';
import { ArrowRight, GitPullRequest, TriangleAlert } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { FormField } from '@lacrax/components/ui/FormField';
import { Input } from '@lacrax/components/ui/Input';
import { Bone, Lines, Skeleton } from '@lacrax/components/ui/Skeleton';
import { TextArea } from '@lacrax/components/ui/TextArea';
import { useDraft } from '@lacrax/hooks/useDraft';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api, type Task } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { explain, type Problem, toProblem } from '@lacrax/utils/problems';
import { pullName } from '@lacrax/utils/tasks';
import styles from './PullDialog.module.css';

// The only thing that leaves this PC: where it goes, with what words and who can read it.
export function PullDialog({
  task,
  onClose,
  onPublished,
}: {
  task: Task;
  onClose: () => void;
  onPublished: () => void;
}) {
  const app = useApp();
  const t = useT();
  const { data: check, error, refresh } = useLoad(task.id, () => api.checkPull(task.id));
  const [draft, write, clear] = useDraft<{ title?: string; text?: string }>(`pull ${task.id}`, {});
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Problem | null>(null);
  const isGone = useRef(false);
  const about = useId();
  const title = draft.title ?? task.title;
  const text = draft.text ?? check?.text ?? '';
  const { login = '', repo = '', base = '', url = '', is_public } = check?.target ?? {};
  const { own_commits = 0, skips_hook } = check ?? {};
  const openPull = pullName(url);
  // What the person may not count on, and cannot be taken back once it is out.
  const surprises = [
    is_public && t`The repository is public: anyone can read the code and the text.`,
    own_commits > 0 &&
      t`{${own_commits} | one: # commit of yours goes with it, because GitHub does not have it yet. | other: # commits of yours go with it, because GitHub does not have them yet.}`,
    skips_hook &&
      t`This project checks something before each push (pre-push), and Lacrax does not run it.`,
  ].filter((text) => !!text) as string[];
  const canPublish = !!check && !busy && (!!url || !!title.trim());

  const close = () => {
    isGone.current = true;
    onClose();
  };
  const publish = async () => {
    if (!check || !canPublish) return;
    setBusy(true);
    setRefused(null);
    try {
      await api.publish(task.id, check.target, title.trim(), text);
    } catch (e) {
      // With the dialog closed meanwhile, it is said where the rest of the problems are.
      if (isGone.current) return void app.run(() => Promise.reject(e));
      setRefused(toProblem(e));
      await refresh();
      return setBusy(false);
    }
    clear();
    await app.run(app.reload, url ? t`The new work is in the PR.` : t`PR created.`);
    if (!isGone.current) close();
    onPublished();
  };

  // Once it goes up nothing takes it back: closing is not cancelling.
  const cancel = !busy && (
    <Button variant="quiet" onClick={close}>
      {t`Cancel`}
    </Button>
  );
  const name = url ? t`Upload the new work` : t`Create a PR`;
  const problem = refused ?? error;
  const isUnconnected =
    problem?.reason === 'github_missing' || problem?.reason === 'github_signed_out';
  return (
    <Dialog
      name={name}
      width={620}
      close={t`Close`}
      className={styles.pull}
      onClose={close}
      actions={
        <>
          {isUnconnected ? (
            <Button
              variant="primary"
              onClick={() => {
                close();
                app.openDialog('connections');
              }}
            >
              {t`Connect GitHub`}
            </Button>
          ) : check ? (
            <Button
              variant="primary"
              disabled={!canPublish}
              aria-describedby={about}
              onClick={() => void publish()}
            >
              {busy ? t`Uploading…` : url ? t`Upload` : t`Create PR`}
            </Button>
          ) : (
            error && <Button onClick={() => void refresh()}>{t`Try again`}</Button>
          )}
          {cancel}
        </>
      }
    >
      {check && (
        <>
          <p className={classes(styles.route, 'selectable')}>
            <GitPullRequest size={16} className="muted" aria-hidden />
            <b>{repo}</b>
            <span className="muted">{is_public ? t`Public` : t`Private`}</span>
            <code>{task.branch}</code>
            <ArrowRight size={14} className="muted" role="img" aria-label={t`into`} />
            <code>{base}</code>
          </p>
          {!url && (
            <>
              <FormField label={t`Title`}>
                <Input
                  autoFocus
                  maxLength={256}
                  value={title}
                  onChange={(e) => write({ ...draft, title: e.target.value })}
                />
              </FormField>
              <FormField label={t`Text, from what the agent said at the end`}>
                <TextArea
                  rows={8}
                  value={text}
                  onChange={(e) => write({ ...draft, text: e.target.value })}
                />
              </FormField>
            </>
          )}
          <div id={about} className={styles.about}>
            <p className="muted">
              {url
                ? t`It goes to ${openPull}, which is already open, with your account ${login}.`
                : t`When you press the button, the branch is uploaded and the PR is published with your account ${login}. Until then, nothing leaves your PC.`}
            </p>
            {surprises.length > 0 && (
              <ul>
                {surprises.map((text) => (
                  <li key={text}>
                    <TriangleAlert size={14} className="amber" aria-hidden />
                    {text}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
      {problem ? (
        <p className="red selectable" role="alert">
          {explain(t, problem)}
        </p>
      ) : (
        !check && (
          <Skeleton name={t`Asking GitHub…`} className={styles.coming}>
            <Bone width="64%" />
            {!task.pull_request && (
              <>
                <Bone width="100%" height={32} />
                <Bone width="100%" height={168} />
              </>
            )}
            <Lines of={2} />
          </Skeleton>
        )
      )}
    </Dialog>
  );
}
