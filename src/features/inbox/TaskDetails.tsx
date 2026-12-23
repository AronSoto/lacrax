import { useApp } from '../../app/context';
import { ChangeCount } from '../../components/ChangeCount';
import { api, type Task } from '../../lib/api';
import { useBackendEvent, useLoad } from '../../lib/hooks';
import { isActive, verbFor, wasDenied } from '../../lib/tasks';
import { DecisionCard } from '../task/DecisionCard';
import { TaskFacts } from '../task/TaskFacts';

export function TaskDetails({ task: t, width }: { task: Task; width: number }) {
  const app = useApp();
  const changes = useLoad(`${t.id} ${t.since}`, () => api.changes(t.id));
  const thread = useLoad(t.id, () => api.conversation(t.id));
  useBackendEvent<string>('conversation', (id) => {
    if (id === t.id) return thread.refresh();
  });
  const actions = thread.data?.filter((x) => x.kind === 'action').slice(-8) ?? [];
  return (
    <aside
      className="details"
      aria-label="Detalle de la tarea"
      style={{ width: width, flex: 'none' }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}>
        <h2 className="grow selectable">{t.title}</h2>
        <button className="button" onClick={() => app.openTask(t.id)}>
          Abrir tarea
        </button>
      </div>
      <DecisionCard task={t} onAdjust={() => app.openTask(t.id)} />
      <div style={{ marginTop: 18 }}>
        <TaskFacts task={t} />
      </div>
      {isActive(t) && (
        <div style={{ marginTop: 14 }}>
          <button
            className="button"
            onClick={() => void app.run(() => api.stop(t.id), 'Tarea detenida.')}
          >
            Detener
          </button>
        </div>
      )}
      {!!changes.data?.length && (
        <>
          <h3>Archivos modificados</h3>
          {changes.data.slice(0, 12).map((c) => (
            <button
              key={c.path}
              className="option code"
              title={c.path}
              style={{ padding: '0 6px' }}
              onClick={() => app.openTask(t.id, 'changes')}
            >
              <span className="grow truncate" style={{ direction: 'rtl', textAlign: 'left' }}>
                <bdi>{c.path}</bdi>
              </span>
              <ChangeCount {...c} />
            </button>
          ))}
          {changes.data.length > 12 && (
            <p className="muted" style={{ padding: '4px 6px' }}>
              Y {changes.data.length - 12} más.
            </p>
          )}
        </>
      )}
      {actions.length > 0 && (
        <>
          <h3>Actividad</h3>
          <ul>
            {actions.map((a, i) => (
              <li key={i} style={{ display: 'flex', gap: 10, padding: '4px 0' }}>
                <span className="muted" style={{ flex: '0 0 58px' }}>
                  {verbFor(a)}
                </span>
                <span
                  className={`grow code truncate ${a.error && !wasDenied(a) ? 'red' : ''}`}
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
