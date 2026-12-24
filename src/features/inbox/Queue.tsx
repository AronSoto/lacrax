import { useT } from '@verbaly/react';
import { type KeyboardEvent, useRef } from 'react';
import { useApp } from '../../app/context';
import { StatusIcon } from '../../components/StatusIcon';
import { formatDuration, formatMoment } from '../../lib/format';
import { useNow } from '../../lib/hooks';
import { isClosed, needsYou, taskLine } from '../../lib/tasks';

// Every task to choose from. The one that is chosen opens next to it.
export function Queue({ width }: { width: number }) {
  const app = useApp();
  const t = useT();
  const now = useNow();
  const container = useRef<HTMLElement>(null);
  const project = app.project(app.projectFilter)?.name;
  const title = { inbox: t`Inbox`, history: t`History` }[
    app.view === 'history' ? 'history' : 'inbox'
  ];
  const names = {
    waiting: t`Need you`,
    working: t.id('queue.working')`Working`,
    today: t`Closed today`,
    closed: t`Closed`,
  };

  const moveSelection = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const rows = [...container.current!.querySelectorAll<HTMLButtonElement>('button')];
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = rows[Math.min(rows.length - 1, Math.max(0, i + step))];
    next?.focus();
    if (next?.dataset.id) app.openTask(next.dataset.id);
  };

  return (
    <nav
      ref={container}
      className="queue"
      aria-label={t`Tasks`}
      style={{ width }}
      onKeyDown={moveSelection}
    >
      <h1 className="truncate">{project ? t`${title} of ${project}` : title}</h1>
      {app.groups.map((group) => (
        <section key={group.id} aria-label={names[group.id]}>
          <h2>
            {names[group.id]}
            <span>{group.tasks.length}</span>
          </h2>
          {group.tasks.map((task) => (
            <button
              key={task.id}
              data-id={task.id}
              title={task.title}
              aria-current={app.selected?.id === task.id}
              onClick={() => app.openTask(task.id)}
            >
              <StatusIcon status={task.status} />
              <b className="truncate">{task.title}</b>
              <small>
                {isClosed(task) ? formatMoment(task.since) : formatDuration(t, now - task.since)}
              </small>
              <span className="line truncate">{taskLine(t, task)}</span>
              {needsYou(task) && <i className="piece" aria-hidden />}
            </button>
          ))}
        </section>
      ))}
    </nav>
  );
}
