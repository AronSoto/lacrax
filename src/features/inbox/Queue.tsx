import { useT } from '@verbaly/react';
import { type KeyboardEvent, useRef } from 'react';
import { useApp } from '@lacrax/app/context';
import { TaskFace } from '@lacrax/components/TaskFace';
import { useNow } from '@lacrax/hooks/useNow';
import { classes } from '@lacrax/utils/classes';
import { agentName } from '@lacrax/utils/agents';
import { formatDuration, formatMoment } from '@lacrax/utils/format';
import { isClosed, needsYou, taskLine } from '@lacrax/utils/tasks';
import styles from './Queue.module.css';

// Every task to choose from. The one that is chosen opens next to it.
export function Queue({ width }: { width: number }) {
  const app = useApp();
  const t = useT();
  const now = useNow();
  const container = useRef<HTMLElement>(null);
  const name =
    app.view === 'agent'
      ? agentName(t, app.agent(app.place))
      : (app.project(app.place)?.name ?? '');
  const title = {
    inbox: t`Inbox`,
    ais: t`Inbox`,
    history: t`History`,
    agent: t`Tasks of ${name}`,
    project: t`Tasks in ${name}`,
  }[app.view];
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
      className={classes(styles.queue, app.settings.density === 'compact' && styles.compact)}
      aria-label={t`Tasks`}
      style={{ width }}
      onKeyDown={moveSelection}
    >
      <h1 className="truncate">{title}</h1>
      {!app.groups.length && <p className={classes(styles.none, 'muted')}>{t`No tasks yet.`}</p>}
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
              className={styles.task}
              title={task.title}
              aria-current={app.selected?.id === task.id}
              onClick={() => app.openTask(task.id)}
            >
              <TaskFace task={task} works={task.status === 'running'} waits={needsYou(task)} />
              <b>{task.title}</b>
              <small>
                <span className="truncate">
                  {taskLine(t, task, app.project(task.project)?.name ?? '')}
                </span>
                <time>
                  {isClosed(task) ? formatMoment(task.since) : formatDuration(t, now - task.since)}
                </time>
              </small>
            </button>
          ))}
        </section>
      ))}
    </nav>
  );
}
