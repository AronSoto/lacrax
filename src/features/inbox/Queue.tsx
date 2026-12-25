import { useT } from '@verbaly/react';
import { type KeyboardEvent, useRef } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { agentName } from '@lacrax/utils/agents';
import { classes } from '@lacrax/utils/classes';
import { TaskRow } from './TaskRow';
import styles from './Queue.module.css';

// Every task to choose from. The one that is chosen opens next to it.
export function Queue({ width }: { width: number }) {
  const app = useApp();
  const t = useT();
  const container = useRef<HTMLElement>(null);
  const name =
    app.view === 'agent'
      ? agentName(t, app.agent(app.place))
      : (app.project(app.place)?.name ?? '');
  const inbox = t`Inbox`;
  const title = {
    home: inbox,
    chat: inbox,
    inbox,
    ais: inbox,
    history: t`History`,
    agent: t`Tasks of ${name}`,
    project: t`Tasks in ${name}`,
  }[app.view];
  const names = {
    waiting: t`Need you`,
    working: t.id('queue.working')`Working`,
    today: t`Closed today`,
    closed: t`Closed`,
    chats: t`Chats`,
  };

  const moveSelection = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const rows = [...container.current!.querySelectorAll<HTMLButtonElement>('button[data-id]')];
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = rows[Math.min(rows.length - 1, Math.max(0, i + step))];
    next?.focus();
    if (next) app.openTask(next.dataset.id!);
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
          <div className={styles.name}>
            <h2>
              {names[group.id]}
              <span>{group.tasks.length}</span>
            </h2>
            {group.id === 'today' && (
              <Button
                variant="faint"
                tip={t`They stay in the history.`}
                onClick={() => app.updateSettings({ cleared: Date.now() })}
              >
                {t`Clear`}
              </Button>
            )}
          </div>
          {group.tasks.map((task) => (
            <TaskRow key={task.id} task={task} />
          ))}
        </section>
      ))}
    </nav>
  );
}
