import { type KeyboardEvent, useRef, useState } from 'react';
import { useApp } from '../../app/context';
import { ChangeCount } from '../../components/ChangeCount';
import { EmptyState } from '../../components/EmptyState';
import { StatusLabel } from '../../components/StatusLabel';
import type { Status, Task } from '../../lib/api';
import { formatDuration, formatMoment } from '../../lib/format';
import { useNow } from '../../lib/hooks';
import { isClosed, modelName, needsYou } from '../../lib/tasks';

const FILTERS: [Status | '', string][] = [
  ['', 'Todas'],
  ['permission', 'Permisos'],
  ['question', 'Preguntas'],
  ['review', 'Revisiones'],
  ['stopped', 'Detenidas'],
];

const TITLES = { inbox: 'Bandeja', running: 'En curso', history: 'Historial' };

export function InboxView({ withDetails }: { withDetails: boolean }) {
  const app = useApp();
  const now = useNow();
  const [filter, setFilter] = useState<Status | ''>('');
  const container = useRef<HTMLDivElement>(null);

  const mine = app.tasks.filter((t) => !app.projectFilter || t.project === app.projectFilter);
  const pending = mine.filter(needsYou).sort((a, b) => a.since - b.since);
  const active = mine.filter((t) => t.status === 'running' || t.status === 'queued');
  const closed = mine.filter(isClosed);
  const today = new Date().setHours(0, 0, 0, 0);
  const groups = (
    {
      inbox: [
        ['Te necesitan', 'Espera', pending.filter((t) => !filter || t.status === filter)],
        ...(filter
          ? []
          : [
              ['En curso', 'Lleva', active],
              ['Cerradas hoy', 'Hora', closed.filter((t) => t.since >= today)],
            ]),
      ],
      running: [['En curso', 'Lleva', active]],
      history: [['Cerradas', 'Fecha', closed]],
    }[app.view] as [string, string, Task[]][]
  ).filter(([, , f]) => f.length);
  const paused = pending.reduce((n, t) => n + Math.max(0, now - t.since), 0);
  const name = app.project(app.projectFilter)?.name;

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
        <h1>
          {TITLES[app.view]}
          {name && ` de ${name}`}
        </h1>
        <span className="muted grow truncate">
          {app.view === 'inbox' &&
            (pending.length
              ? `${pending.length} ${pending.length === 1 ? 'pendiente' : 'pendientes'}${paused >= 60000 ? `, ${formatDuration(paused)} en pausa` : ''}`
              : 'Nada pendiente')}
        </span>
      </header>
      {app.view === 'inbox' && pending.length > 0 && (
        <div className="filters" role="group" aria-label="Filtrar por estado">
          {FILTERS.map(([id, text]) => {
            const n = id
              ? pending.filter((t) => t.status === id).length
              : mine.filter((t) => !isClosed(t)).length;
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
                    Tarea
                  </th>
                  <th scope="col" style={{ width: '16%' }}>
                    Estado
                  </th>
                  <th scope="col" style={{ width: '14%' }}>
                    Modelo
                  </th>
                  <th scope="col" style={{ width: '11%' }}>
                    Cambios
                  </th>
                  <th scope="col" style={{ width: '13%' }} className="right">
                    {timeLabel}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <tr
                    key={t.id}
                    className={app.selected?.id === t.id ? 'selected' : ''}
                    onClick={() => (withDetails ? app.select(t.id) : app.openTask(t.id))}
                    onDoubleClick={() => app.openTask(t.id)}
                  >
                    <th scope="row">
                      <button
                        data-id={t.id}
                        aria-current={app.selected?.id === t.id}
                        title={t.title}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            app.openTask(t.id);
                          }
                        }}
                      >
                        <b className="truncate">{t.title}</b>
                        <span className="truncate">
                          {app.project(t.project)?.name}, {t.branch}
                        </span>
                      </button>
                    </th>
                    <td>
                      <StatusLabel status={t.status} />
                    </td>
                    <td className="truncate">{modelName(t)}</td>
                    <td>
                      <ChangeCount added={t.added} removed={t.removed} />
                    </td>
                    <td className="right muted truncate">
                      {isClosed(t) ? formatMoment(t.since) : formatDuration(now - t.since)}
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
  if (app.claude?.error)
    return (
      <EmptyState title="Falta Claude Code">
        <p>{app.claude.error}</p>
        <button className="button primary" onClick={() => app.openDialog('settings')}>
          Abrir configuración
        </button>
      </EmptyState>
    );
  if (!app.projects.length)
    return (
      <EmptyState logo title="Agrega tu primer proyecto">
        <p>
          Elige la carpeta de un repo de git. Los agentes trabajan en copias aparte, sin tocar tus
          archivos.
        </p>
        <button className="button primary" onClick={() => void app.addProject()}>
          Elegir carpeta
        </button>
      </EmptyState>
    );
  if (filter)
    return (
      <EmptyState title="Nada con este filtro">
        <p>No hay tareas pendientes de este tipo.</p>
        <button className="button" onClick={onClear}>
          Ver todas
        </button>
      </EmptyState>
    );
  if (app.view === 'history')
    return (
      <EmptyState title="El historial está vacío">
        <p>Aquí quedan las tareas que marques como terminadas o canceles.</p>
      </EmptyState>
    );
  return (
    <EmptyState title={app.view === 'running' ? 'Ningún agente trabajando' : 'Nada pendiente'}>
      <p>
        Crea una tarea y sigue con lo tuyo. Si el agente necesita algo, aparecerá aquí y recibirás
        un aviso de Windows.
      </p>
      <button className="button primary" onClick={() => app.openDialog('new-task')}>
        Nueva tarea
      </button>
    </EmptyState>
  );
}
