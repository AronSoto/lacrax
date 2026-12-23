import { useT } from '@verbaly/react';
import { useApp } from '../../app/context';
import { ChangeCount } from '../../components/ChangeCount';
import { api, type Task } from '../../lib/api';
import { useBackendEvent, useLoad } from '../../lib/hooks';
import { isActive, verbFor } from '../../lib/tasks';
import { DecisionCard } from '../task/DecisionCard';
import { TaskFacts } from '../task/TaskFacts';

export function TaskDetails({ task, width }: { task: Task; width: number }) {
  const app = useApp();
  const t = useT();
  const changes = useLoad(`${task.id} ${task.since}`, () => api.changes(task.id));
  const thread = useLoad(task.id, () => api.conversation(task.id));
  useBackendEvent<string>('conversation', (id) => {
    if (id === task.id) return thread.refresh();
  });
  const rest = (changes.data?.length ?? 0) - 12;
  const actions = thread.data?.filter((x) => x.kind === 'action').slice(-8) ?? [];
  return (
    <aside className="details" aria-label={t`Task details`} style={{ width: width, flex: 'none' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}>
        <h2 className="grow selectable">{task.title}</h2>
        <button className="button" onClick={() => app.openTask(task.id)}>
          {t`Open task`}
        </button>
      </div>
      <DecisionCard task={task} onAdjust={() => app.openTask(task.id)} />
      <div style={{ marginTop: 18 }}>
        <TaskFacts task={task} />
      </div>
      {isActive(task) && (
        <div style={{ marginTop: 14 }}>
          <button
            className="button"
            onClick={() => void app.run(() => api.stop(task.id), t`Task stopped.`)}
          >
            {t`Stop`}
          </button>
        </div>
      )}
      {!!changes.data?.length && (
        <>
          <h3>{t`Changed files`}</h3>
          {changes.data.slice(0, 12).map((c) => (
            <button
              key={c.path}
              className="option code"
              title={c.path}
              style={{ padding: '0 6px' }}
              onClick={() => app.openTask(task.id, 'changes')}
            >
              <span className="grow truncate" style={{ direction: 'rtl', textAlign: 'left' }}>
                <bdi>{c.path}</bdi>
              </span>
              <ChangeCount {...c} />
            </button>
          ))}
          {rest > 0 && (
            <p className="muted" style={{ padding: '4px 6px' }}>
              {t`And ${rest} more.`}
            </p>
          )}
        </>
      )}
      {actions.length > 0 && (
        <>
          <h3>{t`Activity`}</h3>
          <ul>
            {actions.map((a, i) => (
              <li key={i} style={{ display: 'flex', gap: 10, padding: '4px 0' }}>
                <span className="muted" style={{ flex: '0 0 58px' }}>
                  {verbFor(t, a)}
                </span>
                <span
                  className={`grow code truncate ${a.error && !a.denied ? 'red' : ''}`}
                  title={a.text}
                >
                  {a.text}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </aside>
  );
}
