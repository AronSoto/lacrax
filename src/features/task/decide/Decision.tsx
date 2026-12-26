import { useT } from '@verbaly/react';
import type { ReactNode } from 'react';
import { useApp } from '@lacrax/state/context';
import { DecisionCard } from '@lacrax/components/talk/DecisionCard';
import { Button } from '@lacrax/components/ui/Button';
import { Bone } from '@lacrax/components/ui/Skeleton';
import { ChangeCount } from '@lacrax/features/task/code/ChangeCount';
import { useNow } from '@lacrax/hooks/useNow';
import { api, type FileChange, type Task } from '@lacrax/lib/api';
import { whoDoes } from '@lacrax/utils/agents';
import { aiNames } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { formatMoment } from '@lacrax/utils/format';
import { explain, toProblem } from '@lacrax/utils/problems';
import { isChat, isEdit, isSignedOut, requestTitle, waitsForLimit } from '@lacrax/utils/tasks';
import { limitTitle } from '@lacrax/utils/usage';
import type { Answer } from './useAnswer';
import styles from './Decision.module.css';

// What a task waits for, as the last thing of its chat: where it happened, and its box is free.
export function Decision({
  task,
  answer,
  changes,
  openChanges,
}: {
  task: Task;
  answer: Answer;
  // Nothing: they are still being read.
  changes?: FileChange[];
  openChanges: (path?: string) => void;
}) {
  const card: Parts['card'] = (title, about, actions, label) => (
    <DecisionCard
      title={title}
      about={
        <>
          {about}
          {actions && <div className={styles.actions}>{actions}</div>}
        </>
      }
      waits={!label}
      label={label}
      busy={answer.busy}
      settled={answer.settled}
    />
  );
  const parts = { task, answer, card };
  if (waitsForLimit(task) || task.status === 'limit') return <Limit {...parts} />;
  if (task.status === 'permission') return <Permission {...parts} />;
  if (task.status === 'question') return <Question {...parts} />;
  if (task.status === 'stopped') return <Stopped {...parts} />;
  if (task.status === 'review')
    return <Finished {...parts} changes={changes} openChanges={openChanges} />;
  return null;
}

interface Parts {
  task: Task;
  answer: Answer;
  // With a label it waits for something else, and not for the person.
  card: (title: ReactNode, about: ReactNode, actions: ReactNode, label?: string) => ReactNode;
}

// All that is asked for. Allowing is not in orange: it should not be what calls the most.
function Permission({ task, answer: { busy, allow, deny }, card }: Parts) {
  const app = useApp();
  const t = useT();
  const d = task.decision ?? {};
  const project = app.project(task.project)?.name;
  return card(
    requestTitle(t, d, whoDoes(app, task)),
    <>
      {d.everywhere && (
        <p className={styles.scope}>{t`It changes every match in the file, not only one.`}</p>
      )}
      {d.outside && <p className={styles.scope}>{t`It runs in another folder: ${d.outside}`}</p>}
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
    </>,
    <>
      <Button variant="primary" disabled={busy} onClick={() => allow()}>
        {t`Allow`}
      </Button>
      <Button disabled={busy} onClick={deny}>
        {t`Deny`}
      </Button>
      {d.command && (
        <Button
          variant="quiet"
          disabled={busy}
          tip={
            isChat(task) ? t`Only this exact command` : t`Only this exact command, in ${project}`
          }
          onClick={() => allow(true)}
        >
          {t`Always allow`}
        </Button>
      )}
    </>,
  );
}

function Question({ task, answer: { busy, reply }, card }: Parts) {
  const { question, options } = task.decision ?? {};
  return card(
    question,
    null,
    options?.length
      ? options.map((text) => (
          <Button key={text} disabled={busy} onClick={() => reply(text)}>
            {text}
          </Button>
        ))
      : null,
  );
}

const SHOWN = 6;

function Finished({
  task,
  answer: { busy, close },
  card,
  changes,
  openChanges,
}: Parts & { changes?: FileChange[]; openChanges: (path?: string) => void }) {
  const t = useT();
  // Their place is there before they come: they would push the buttons from under a click.
  const many = changes?.length ?? task.files;
  const more = many - SHOWN;
  return card(
    t`It finished. Do you take it as good?`,
    many > 0 && (
      <ul className={styles.files} aria-busy={!changes}>
        {changes
          ? changes.slice(0, SHOWN).map(({ path, added, removed }) => (
              <li key={path}>
                <button type="button" className="code truncate" onClick={() => openChanges(path)}>
                  {path}
                </button>
                <ChangeCount added={added} removed={removed} />
              </li>
            ))
          : Array.from({ length: Math.min(many, SHOWN) }, (_, i) => (
              <li key={i}>
                <Bone width={180} />
              </li>
            ))}
        {more > 0 && <li className="muted">{t`{${more} | one: # file | other: # files} more`}</li>}
      </ul>
    ),
    <>
      <Button variant="decide" disabled={busy} onClick={() => close(true)}>
        {t`Mark as done`}
      </Button>
      {(many || task.files) > 0 && (
        <Button onClick={() => openChanges()}>{t`See the changes`}</Button>
      )}
    </>,
  );
}

function Stopped({ task, answer: { busy, resume, close }, card }: Parts) {
  const app = useApp();
  const t = useT();
  const isOut = isSignedOut(task);
  const name = aiNames[task.ai];
  return card(
    isOut ? t`Your ${name} session expired` : t`The task stopped`,
    <p className={styles.reason}>
      {isOut
        ? t`Sign in again and Lacrax sends your message by itself. Nothing was lost.`
        : explain(t, toProblem(task.decision ?? {}))}
    </p>,
    <>
      {isOut && (
        <Button variant="primary" onClick={() => void app.run(() => api.signIn(task.ai))}>
          {t`Sign in`}
        </Button>
      )}
      <Button variant={isOut ? undefined : 'primary'} disabled={busy} onClick={resume}>
        {t`Resume`}
      </Button>
      {!isChat(task) && (
        <Button variant="quiet" disabled={busy} onClick={() => close(false)}>
          {t`Cancel task`}
        </Button>
      )}
    </>,
  );
}

// Its AI has no plan left: the task waits for it by itself, or the person goes on another way.
function Limit({ task, answer: { busy, wait, resume, close, stop }, card }: Parts) {
  const t = useT();
  const now = useNow(60000);
  const name = aiNames[task.ai];
  const limit = task.decision?.limit;
  const resets_at = limit?.resets_at ?? 0;
  const [back, start] = [formatMoment(resets_at), formatMoment(task.starts_at)];
  if (waitsForLimit(task))
    return card(
      null,
      <p className="muted">
        {t`${name} has no plan left until ${start}. Then the task goes on by itself or, if Lacrax is closed, as soon as you open it.`}
      </p>,
      <Button onClick={stop}>{t`Stop waiting`}</Button>,
      t`Waiting for its plan`,
    );
  const canWait = resets_at > now;
  return card(
    limitTitle(t, task.ai, limit),
    <p className={styles.reason}>
      {canWait
        ? t`What it did is saved. It can go on by itself when the limit is back, or you can try now with another model.`
        : t`What it did is saved. You can go on now, or try with another model.`}
    </p>,
    <>
      {canWait && (
        <Button
          variant="primary"
          disabled={busy}
          onClick={() => wait(t`The task goes on by itself when ${name} is back.`)}
        >
          {t`Wait until ${back}`}
        </Button>
      )}
      <Button variant={canWait ? undefined : 'primary'} disabled={busy} onClick={resume}>
        {canWait ? t`Try now` : t`Resume`}
      </Button>
      {!isChat(task) && (
        <Button variant="quiet" disabled={busy} onClick={() => close(false)}>
          {t`Cancel task`}
        </Button>
      )}
    </>,
  );
}
