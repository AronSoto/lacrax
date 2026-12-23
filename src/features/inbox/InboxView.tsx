import { useT } from '@verbaly/react';
import { type KeyboardEvent, useRef, useState } from 'react';
import { useApp } from '../../app/context';
import { ChangeCount } from '../../components/ChangeCount';
import { EmptyState } from '../../components/EmptyState';
import { StatusLabel } from '../../components/StatusLabel';
import type { Status, Task } from '../../lib/api';
import { formatDuration, formatMoment } from '../../lib/format';
import { useNow } from '../../lib/hooks';
import type { T } from '../../lib/i18n';
import { isClosed, modelName, needsYou } from '../../lib/tasks';
import { explain } from '../../lib/problems';

// With an id where English says one word and other languages say two: a stopped task, all of them.
const filters = (t: T): [Status | '', string][] => [
  ['', t.id('filter.all')`All`],
  ['permission', t`Permissions`],
  ['question', t`Questions`],
  ['review', t`Reviews`],
  ['stopped', t.id('filter.stopped')`Stopped`],
];

export function InboxView({ withDetails }: { withDetails: boolean }) {
  const app = useApp();
  const t = useT();
  const now = useNow();
  const [filter, setFilter] = useState<Status | ''>('');
  const container = useRef<HTMLDivElement>(null);

  const mine = app.tasks.filter((x) => !app.projectFilter || x.project === app.projectFilter);
  const pending = mine.filter(needsYou).sort((a, b) => a.since - b.since);
  const active = mine.filter((x) => x.status === 'running' || x.status === 'queued');
  const closed = mine.filter(isClosed);
  const today = new Date().setHours(0, 0, 0, 0);
  const groups = (
    {
      inbox: [
        [t`Need you`, t`Waiting`, pending.filter((x) => !filter || x.status === filter)],
        ...(filter
          ? []
          : [
              [t`In progress`, t`Running for`, active],
              [t`Closed today`, t`Time`, closed.filter((x) => x.since >= today)],
            ]),
      ],
      running: [[t`In progress`, t`Running for`, active]],
      history: [[t`Closed`, t`Date`, closed]],
    }[app.view] as [string, string, Task[]][]
  ).filter(([, , f]) => f.length);
  const paused = pending.reduce((n, x) => n + Math.max(0, now - x.since), 0);
  const pausedFor = formatDuration(t, paused);
  const project = app.project(app.projectFilter)?.name;
  const title = { inbox: t`Inbox`, running: t`In progress`, history: t`History` }[app.view];

  const moveSelection = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const rows = [...container.current!.querySelectorAll<HTMLButtonElement>('tbody button')];
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = rows[Math.min(rows.length - 1, Math.max(0, i + step))];
    next?.focus();
    if (next?.dataset.id) app.select(next.dataset.id);
  };

  return (
    <main className="main-area">
      <header className="page-header">
        <h1>{project ? t`${title} of ${project}` : title}</h1>
        <span className="muted grow truncate">
          {app.view === 'inbox' &&
            (!pending.length
              ? t`Nothing pending`
              : paused >= 60000
                ? t`${pending.length} pending, ${pausedFor} on hold`
                : t`${pending.length} pending`)}
        </span>
      </header>
      {app.view === 'inbox' && pending.length > 0 && (
        <div className="filters" role="group" aria-label={t`Filter by status`}>
          {filters(t).map(([id, text]) => {
            const n = id
              ? pending.filter((x) => x.status === id).length
              : mine.filter((x) => !isClosed(x)).length;
            return (
              <button
                key={id}
                className="option"
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
              >
                {text}
                <span className="muted">{n}</span>
              </button>
            );
          })}
        </div>
      )}
      <div className="scroll" ref={container} onKeyDown={moveSelection}>
        {!groups.length && <NothingHere filter={!!filter} onClear={() => setFilter('')} />}
        {groups.map(([title, timeLabel, rows]) => (
          <section key={title} className="group" aria-label={title}>
            <h2>
              {title} <span>{rows.length}</span>
            </h2>
            <table className="table">
              <thead>
                <tr>
                  <th scope="col" style={{ width: '46%' }}>
                    {t`Task`}
                  </th>
                  <th scope="col" style={{ width: '16%' }}>
                    {t`Status`}
                  </th>
                  <th scope="col" style={{ width: '14%' }}>
                    {t`Model`}
                  </th>
                  <th scope="col" style={{ width: '11%' }}>
                    {t`Changes`}
                  </th>
                  <th scope="col" style={{ width: '13%' }} className="right">
                    {timeLabel}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((task) => (
                  <tr
                    key={task.id}
                    className={app.selected?.id === task.id ? 'selected' : ''}
                    onClick={() => (withDetails ? app.select(task.id) : app.openTask(task.id))}
                    onDoubleClick={() => app.openTask(task.id)}
                  >
                    <th scope="row">
                      <button
                        data-id={task.id}
                        aria-current={app.selected?.id === task.id}
                        title={task.title}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            app.openTask(task.id);
                          }
                        }}
                      >
                        <b className="truncate">{task.title}</b>
                        <span className="truncate">
                          {app.project(task.project)?.name}, {task.branch}
                        </span>
                      </button>
                    </th>
                    <td>
                      <StatusLabel status={task.status} />
                    </td>
                    <td className="truncate">{modelName(t, task)}</td>
                    <td>
                      <ChangeCount added={task.added} removed={task.removed} />
                    </td>
                    <td className="right muted truncate">
                      {isClosed(task)
                        ? formatMoment(task.since)
                        : formatDuration(t, now - task.since)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </main>
  );
}

function NothingHere({ filter, onClear }: { filter: boolean; onClear: () => void }) {
  const app = useApp();
  const t = useT();
  if (app.claude?.error)
    return (
      <EmptyState title={t`Claude Code is missing`}>
        <p>{explain(t, app.claude.error)}</p>
        <button className="button primary" onClick={() => app.openDialog('settings')}>
          {t`Open settings`}
        </button>
      </EmptyState>
    );
  if (!app.projects.length)
    return (
      <EmptyState logo title={t`Add your first project`}>
        <p>
          {t`Choose the folder of a git repository. Agents work on separate copies and never touch your files.`}
        </p>
        <button className="button primary" onClick={() => void app.addProject()}>
          {t`Choose folder`}
        </button>
      </EmptyState>
    );
  if (filter)
    return (
      <EmptyState title={t`Nothing with this filter`}>
        <p>{t`There are no pending tasks of this kind.`}</p>
        <button className="button" onClick={onClear}>
          {t`See all`}
        </button>
      </EmptyState>
    );
  if (app.view === 'history')
    return (
      <EmptyState title={t`The history is empty`}>
        <p>{t`The tasks you mark as done or cancel stay here.`}</p>
      </EmptyState>
    );
  return (
    <EmptyState title={app.view === 'running' ? t`No agent is working` : t`Nothing pending`}>
      <p>
        {t`Create a task and get on with your own work. If the agent needs something, it will show up here and Windows will notify you.`}
      </p>
      <button className="button primary" onClick={() => app.openDialog('new-task')}>
        {t`New task`}
      </button>
    </EmptyState>
  );
}
