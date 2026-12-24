import { useT } from '@verbaly/react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { StatusIcon } from '@lacrax/components/StatusIcon';
import { Button } from '@lacrax/components/ui/Button';
import { FormField } from '@lacrax/components/ui/FormField';
import { Input } from '@lacrax/components/ui/Input';
import { useDraft } from '@lacrax/hooks/useDraft';
import { api, type Task } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { explain, toProblem } from '@lacrax/utils/problems';
import { isEdit, requestTitle } from '@lacrax/utils/tasks';
import styles from './DecisionCard.module.css';

let lastDecision = 0;

const holdClicks = () => {
  lastDecision = Date.now();
};

// The next decision lands in the same spot: a double click must not approve it.
const tooSoon = () => {
  if (Date.now() - lastDecision < 700) return true;
  holdClicks();
  return false;
};

// What the agent needs from the person, with all it takes to settle it in place.
export function DecisionCard({
  task,
  onWrite,
  onStop,
}: {
  task: Task;
  onWrite: () => void;
  onStop: () => void;
}) {
  const app = useApp();
  const t = useT();
  const d = task.decision ?? {};
  const [text, write, clear] = useDraft(`${task.id} ${d.id ?? task.status}`, '');
  // Coming back to a reason half written, it is still a denial.
  const [denying, setDenying] = useState(task.status === 'permission' && !!text);
  const [busy, setBusy] = useState(false);
  const [settled, setSettled] = useState(false);
  const project = app.project(task.project)?.name;
  const card = useRef<HTMLElement>(null);
  // The button that settled the last one took the focus with it. On the card, no key approves.
  useEffect(() => {
    if (document.activeElement === document.body) card.current?.focus({ preventScroll: true });
  }, []);

  const run = async (f: () => Promise<unknown>, notice: string) => {
    if (busy || tooSoon()) return;
    setBusy(true);
    if (await app.run(f, notice)) {
      // The next one comes now, however long this took: from here it cannot be a click for it.
      holdClicks();
      clear();
      setSettled(true);
      app.goOn(task.id);
    } else setBusy(false);
  };
  const reply = (response: string) =>
    run(
      () =>
        api.send(task.id, {
          text: response,
          images: [],
          model: task.model,
          effort: task.effort,
          permissions: task.permissions,
        }),
      t`Answer sent.`,
    );
  const answerPermission = (allowed: boolean, always = false) =>
    run(
      () =>
        api
          .answer(task.id, d.id!, allowed, text, always)
          .then(() => (always ? app.reload() : undefined)),
      allowed
        ? always
          ? t`Allowed. It will not ask about this command again.`
          : t`Allowed. The agent continues.`
        : t`Denied. It did not run.`,
    );

  const title = {
    permission: requestTitle(t, d),
    question: d.question,
    review: t`Finished and waits for your review`,
    stopped: t`The task stopped`,
    queued: '',
    running: '',
    done: '',
    cancelled: '',
  }[task.status];
  if (!title) return null;

  const hasChanges = task.added + task.removed > 0;
  const { branch } = task;
  // Next to the code, the review leaves it all the room it can.
  const flat = task.status === 'review' && app.tab !== 'conversation';
  return (
    <section
      ref={card}
      tabIndex={-1}
      className={classes('panel', styles.decision, flat && styles.flat)}
      aria-label={t`Pending decision`}
      aria-busy={busy}
      data-settled={settled || undefined}
    >
      <i className={classes('piece', styles.corner)} aria-hidden />
      <h3 className={styles.request}>
        <StatusIcon status={task.status} />
        <span className="selectable">{title}</span>
      </h3>

      {task.status === 'permission' && (
        <>
          {d.everywhere && (
            <p className={styles.scope}>{t`It changes every match in the file, not only one.`}</p>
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
                    {l}
                  </div>
                ))
              : d.code}
          </div>
          {d.detail && <p className="selectable">{d.detail}</p>}
          {denying && (
            <FormField label={t`What it should do instead (optional)`} className={styles.instead}>
              <Input
                autoFocus
                value={text}
                onChange={(e) => write(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setDenying(false);
                  }
                }}
              />
            </FormField>
          )}
          <div className={styles.actions}>
            {denying ? (
              <>
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() => void answerPermission(false)}
                >
                  {t`Deny`}
                </Button>
                <Button onClick={() => setDenying(false)}>{t`Back`}</Button>
              </>
            ) : (
              <>
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() => void answerPermission(true)}
                >
                  {t`Allow`}
                </Button>
                <Button disabled={busy} onClick={() => setDenying(true)}>
                  {t`Deny`}
                </Button>
                {d.command && (
                  <Button
                    disabled={busy}
                    title={t`Only this exact command, in ${project}`}
                    onClick={() => void answerPermission(true, true)}
                  >
                    {t`Always allow`}
                  </Button>
                )}
              </>
            )}
            <span className="grow" />
            <Button variant="quiet" disabled={busy} onClick={onStop}>
              {t`Stop`}
            </Button>
          </div>
        </>
      )}

      {task.status === 'question' && (
        <>
          {!!d.options?.length && (
            <div className={styles.actions}>
              {d.options.map((o) => (
                <Button key={o} disabled={busy} onClick={() => void reply(o)}>
                  {o}
                </Button>
              ))}
            </div>
          )}
          <form
            className={styles.answer}
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) void reply(text);
            }}
          >
            <Input
              className="grow"
              aria-label={t`Another answer`}
              placeholder={t`Another answer`}
              value={text}
              onChange={(e) => write(e.target.value)}
            />
            <Button type="submit" disabled={busy || !text.trim()}>
              {t`Answer`}
            </Button>
            <Button variant="quiet" disabled={busy} onClick={onWrite}>
              {t`With an image`}
            </Button>
          </form>
        </>
      )}

      {task.status === 'review' && (
        <>
          <div className={styles.actions}>
            {hasChanges && !flat && (
              <Button variant="primary" onClick={() => app.openTask(task.id, 'changes')}>
                {t`See changes`}
              </Button>
            )}
            <Button
              variant={hasChanges && !flat ? undefined : 'primary'}
              disabled={busy}
              onClick={() =>
                void run(
                  () => api.close(task.id, true),
                  hasChanges ? t`Done. Its changes are in the branch ${branch}.` : t`Done.`,
                )
              }
            >
              {t`Mark as done`}
            </Button>
            <Button variant="quiet" disabled={busy} onClick={onWrite}>
              {t`Ask for adjustments`}
            </Button>
          </div>
        </>
      )}

      {task.status === 'stopped' && (
        <>
          <p className="selectable">{explain(t, toProblem(d))}</p>
          <div className={styles.actions}>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() =>
                void run(
                  () => api.resume(task.id, t`Go on from where you left off.`),
                  t`Task resumed.`,
                )
              }
            >
              {t`Resume`}
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                void run(
                  () => api.close(task.id, false),
                  hasChanges
                    ? t`Task cancelled. Its changes are in the branch ${branch}.`
                    : t`Task cancelled.`,
                )
              }
            >
              {t`Cancel task`}
            </Button>
            <Button variant="quiet" disabled={busy} onClick={onWrite}>
              {t`Write to the agent`}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
