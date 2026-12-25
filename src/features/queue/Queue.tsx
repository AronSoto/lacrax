import { useT } from '@verbaly/react';
import { type KeyboardEvent, useRef } from 'react';
import { useApp } from '@lacrax/app/context';
import { TaskRow } from '@lacrax/components/TaskRow';
import { agentName } from '@lacrax/utils/agents';
import { classes } from '@lacrax/utils/classes';
import styles from './Queue.module.css';

// The tasks of an agent or of a project. The one that is chosen opens next to them.
export function Queue({ width }: { width: number }) {
  const app = useApp();
  const t = useT();
  const container = useRef<HTMLElement>(null);
  const isOfAgent = app.view === 'agent';
  const name = isOfAgent
    ? agentName(t, app.agent(app.place))
    : (app.project(app.place)?.name ?? '');
  const title = isOfAgent ? t`Tasks of ${name}` : t`Tasks in ${name}`;
  const names = {
    waiting: t`Need you`,
    working: t.id('queue.working')`Working`,
    closed: t`Closed`,
  };

  const moveSelection = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const rows = [...container.current!.querySelectorAll<HTMLButtonElement>('button[data-id]')];
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = rows[Math.min(rows.length - 1, Math.max(0, i + step))];
    next?.focus();
    if (next) app.showTask(next.dataset.id!);
  };

  return (
    <nav
      ref={container}
      className={styles.queue}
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
            <TaskRow key={task.id} task={task} onOpen={app.showTask} />
          ))}
        </section>
      ))}
    </nav>
  );
}
