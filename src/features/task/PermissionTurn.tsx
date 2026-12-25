import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { addToDraft, useDraft } from '@lacrax/hooks/useDraft';
import { api, type Prompt, type Task } from '@lacrax/lib/api';
import { whoDoes } from '@lacrax/utils/agents';
import { classes } from '@lacrax/utils/classes';
import { emptyPrompt, isEdit, joinPrompts, requestTitle } from '@lacrax/utils/tasks';
import { Composer } from '@lacrax/components/Composer';
import { DecisionCard } from '@lacrax/components/DecisionCard';
import { TaskFace } from '@lacrax/components/TaskFace';
import { useSettle } from './useSettle';
import styles from './PermissionTurn.module.css';

// All that is asked for, and the way out: allow it, or deny it and say what to do instead.
export function PermissionTurn({ task, onStop }: { task: Task; onStop: () => void }) {
  const app = useApp();
  const t = useT();
  const d = task.decision ?? {};
  const [prompt, write, clear] = useDraft<Prompt>(`${task.id} ${d.id}`, emptyPrompt(task));
  const { busy, settled, settle } = useSettle(task);
  const project = app.project(task.project)?.name;
  const written = prompt.text.trim();
  const instead = t`Or tell it what to do instead`;

  // What was not for this request waits in the box of the task.
  const keep = () => {
    if (written) addToDraft(task.id, prompt, joinPrompts);
    clear();
  };
  const answer = (allowed: boolean, always = false) =>
    void settle(
      () =>
        api
          .answer(task.id, d.id!, allowed, allowed ? '' : written, always)
          .then(() => (always ? app.reload() : undefined)),
      allowed
        ? always
          ? t`Allowed. It will not ask about this command again.`
          : t`Allowed. The agent continues.`
        : t`Denied. It did not run.`,
      () => (allowed ? keep() : clear()),
    );

  return (
    <DecisionCard
      face={<TaskFace task={task} size={24} />}
      title={requestTitle(t, d, whoDoes(app, task))}
      busy={busy}
      settled={settled}
      about={
        <>
          {d.everywhere && (
            <p className={styles.scope}>{t`It changes every match in the file, not only one.`}</p>
          )}
          {d.outside && (
            <p className={styles.scope}>{t`It runs in another folder: ${d.outside}`}</p>
          )}
          <div
            className={classes(styles.preview, 'code selectable')}
            tabIndex={0}
            role="region"
            aria-label={t`Contents of the request`}
          >
            {isEdit(d)
              ? d.code?.split('\n').map((l, i) => (
                  <div key={i} className={{ '+': 'green', '-': 'red' }[l[0]!]}>
                    {l || '\u00a0'}
                  </div>
                ))
              : d.code}
          </div>
          {d.detail && <p className={classes(styles.detail, 'muted selectable')}>{d.detail}</p>}
        </>
      }
    >
      <Composer
        prompt={prompt}
        onChange={write}
        label={instead}
        placeholder={instead}
        only="text"
        before={
          <>
            <Button variant="primary" disabled={busy} onClick={() => answer(true)}>
              {t`Allow`}
            </Button>
            <Button disabled={busy} onClick={() => answer(false)}>
              {written ? t`Deny and send` : t`Deny`}
            </Button>
            {d.command && (
              <Button
                disabled={busy}
                title={t`Only this exact command, in ${project}`}
                onClick={() => answer(true, true)}
              >
                {t`Always allow`}
              </Button>
            )}
          </>
        }
        after={
          <Button
            variant="quiet"
            disabled={busy}
            onClick={() => {
              keep();
              onStop();
            }}
          >
            {t`Stop`}
          </Button>
        }
      />
    </DecisionCard>
  );
}
