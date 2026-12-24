import { useT } from '@verbaly/react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/context';
import { StatusIcon } from '../../components/StatusIcon';
import { api, type Task } from '../../lib/api';
import { useDraft } from '../../lib/drafts';
import { explain, toProblem } from '../../lib/problems';
import { isEdit, requestTitle } from '../../lib/tasks';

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
      className={`panel decision ${flat ? 'flat' : ''}`}
      aria-label={t`Pending decision`}
      aria-busy={busy}
      data-settled={settled || undefined}
    >
      <i className="corner" aria-hidden />
      <h3 className="request" style={{ margin: 0 }}>
        <StatusIcon status={task.status} />
        <span className="selectable">{title}</span>
      </h3>

      {task.status === 'permission' && (
        <>
          {d.everywhere && (
            <p className="scope">{t`It changes every match in the file, not only one.`}</p>
          )}
          <div
            className="preview code selectable"
            tabIndex={0}
            role="region"
            aria-label={t`Contents of the request`}
          >
            {isEdit(d)
              ? d.code?.split('\n').map((l, i) => (
                  <div key={i} className={{ '+': 'added', '-': 'removed' }[l[0]!]}>
                    {l}
                  </div>
                ))
              : d.code}
          </div>
          {d.detail && <p className="selectable">{d.detail}</p>}
          {denying && (
            <label>
              {t`What it should do instead (optional)`}
              <input
                className="field"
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
            </label>
          )}
          <div className="actions">
            {denying ? (
              <>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() => void answerPermission(false)}
                >
                  {t`Deny`}
                </button>
                <button className="button" onClick={() => setDenying(false)}>
                  {t`Back`}
                </button>
              </>
            ) : (
              <>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() => void answerPermission(true)}
                >
                  {t`Allow`}
                </button>
                <button className="button" disabled={busy} onClick={() => setDenying(true)}>
                  {t`Deny`}
                </button>
                {d.command && (
                  <button
                    className="button"
                    disabled={busy}
                    title={t`Only this exact command, in ${project}`}
                    onClick={() => void answerPermission(true, true)}
                  >
                    {t`Always allow`}
                  </button>
                )}
              </>
            )}
            <span className="grow" />
            <button className="button quiet" disabled={busy} onClick={onStop}>
              {t`Stop`}
            </button>
          </div>
        </>
      )}

      {task.status === 'question' && (
        <>
          {!!d.options?.length && (
            <div className="actions">
              {d.options.map((o) => (
                <button key={o} className="button" disabled={busy} onClick={() => void reply(o)}>
                  {o}
                </button>
              ))}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) void reply(text);
            }}
          >
            <input
              className="field grow"
              aria-label={t`Another answer`}
              placeholder={t`Another answer`}
              value={text}
              onChange={(e) => write(e.target.value)}
            />
            <button className="button" disabled={busy || !text.trim()}>
              {t`Answer`}
            </button>
            <button type="button" className="button quiet" disabled={busy} onClick={onWrite}>
              {t`With an image`}
            </button>
          </form>
        </>
      )}

      {task.status === 'review' && (
        <>
          <div className="actions">
            {hasChanges && !flat && (
              <button className="button primary" onClick={() => app.openTask(task.id, 'changes')}>
                {t`See changes`}
              </button>
            )}
            <button
              className={`button ${hasChanges && !flat ? '' : 'primary'}`}
              disabled={busy}
              onClick={() =>
                void run(
                  () => api.close(task.id, true),
                  hasChanges ? t`Done. Its changes are in the branch ${branch}.` : t`Done.`,
                )
              }
            >
              {t`Mark as done`}
            </button>
            <button className="button quiet" disabled={busy} onClick={onWrite}>
              {t`Ask for adjustments`}
            </button>
          </div>
        </>
      )}

      {task.status === 'stopped' && (
        <>
          <p className="selectable">{explain(t, toProblem(d))}</p>
          <div className="actions">
            <button
              className="button primary"
              disabled={busy}
              onClick={() =>
                void run(
                  () => api.resume(task.id, t`Go on from where you left off.`),
                  t`Task resumed.`,
                )
              }
            >
              {t`Resume`}
            </button>
            <button
              className="button"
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
            </button>
            <button className="button quiet" disabled={busy} onClick={onWrite}>
              {t`Write to the agent`}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
