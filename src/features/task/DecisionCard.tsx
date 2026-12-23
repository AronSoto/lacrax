import { useT } from '@verbaly/react';
import { useState } from 'react';
import { useApp } from '../../app/context';
import { AgentText } from '../../components/AgentText';
import { StatusIcon } from '../../components/StatusLabel';
import { api, type Task } from '../../lib/api';
import { explain, toProblem } from '../../lib/problems';
import { isEdit, requestTitle } from '../../lib/tasks';

let lastDecision = 0;

// The next decision lands in the same spot: a double click must not approve it.
const tooSoon = () => {
  if (Date.now() - lastDecision < 700) return true;
  lastDecision = Date.now();
  return false;
};

// What the agent needs from the person, with all it takes to settle it in place.
export function DecisionCard({
  task,
  inThread,
  onAdjust,
}: {
  task: Task;
  inThread?: boolean;
  onAdjust: () => void;
}) {
  const app = useApp();
  const t = useT();
  const [denying, setDenying] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const d = task.decision ?? {};
  const project = app.project(task.project)?.name;
  const waiting = app.tasks.filter((x) => x.status === 'permission').length;

  const run = async (f: () => Promise<unknown>, notice: string) => {
    if (busy || tooSoon()) return;
    setBusy(true);
    if (await app.run(f, notice)) {
      setDenying(false);
      setText('');
    }
    setBusy(false);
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
    queued: t`Waiting for a free slot`,
    running: '',
    done: '',
    cancelled: '',
  }[task.status];
  if (!title) return null;

  return (
    <section className="decision" aria-label={t`Pending decision`}>
      <h3 className="request" style={{ margin: 0 }}>
        <StatusIcon status={task.status} />
        <span className="selectable">{title}</span>
      </h3>

      {task.status === 'permission' && (
        <>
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
                onChange={(e) => setText(e.target.value)}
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
              onChange={(e) => setText(e.target.value)}
            />
            <button className="button" disabled={busy || !text.trim()}>
              {t`Answer`}
            </button>
          </form>
        </>
      )}

      {task.status === 'review' && (
        <>
          {d.summary && !inThread && (
            <div style={{ marginTop: 10 }}>
              <AgentText>{d.summary}</AgentText>
            </div>
          )}
          <div className="actions">
            <button
              className="button primary"
              disabled={busy}
              onClick={() =>
                void run(
                  () => api.close(task.id, true),
                  t`Done. The changes stay on the branch ${task.branch}.`,
                )
              }
            >
              {t`Mark as done`}
            </button>
            {task.added + task.removed > 0 && (
              <button className="button" onClick={() => app.openTask(task.id, 'changes')}>
                {t`See changes`}
              </button>
            )}
            <button className="button" onClick={onAdjust}>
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
                void run(() => api.close(task.id, false), t`Task cancelled. The branch is kept.`)
              }
            >
              {t`Cancel task`}
            </button>
          </div>
        </>
      )}

      {task.status === 'queued' && (
        <p>
          {waiting > 0
            ? t`All slots are taken: {${waiting} | one: # agent waits | other: # agents wait} for your answer. It starts on its own when one finishes.`
            : t`All slots are taken. It starts on its own when an agent finishes.`}
        </p>
      )}
    </section>
  );
}
