import {
  ExternalLink,
  Folder,
  History,
  Inbox,
  LoaderCircle,
  Monitor,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import { useApp, type ViewName } from '../../app/context';
import { UsageMeter } from '../../components/UsageMeter';
import { isActive, isClosed, needsYou } from '../../lib/tasks';
import { UpdateCard } from './UpdateCard';

const VIEWS = [
  ['inbox', 'Bandeja', Inbox],
  ['running', 'En curso', LoaderCircle],
  ['history', 'Historial', History],
] as const;

export function Sidebar({ width, inTask }: { width: number; inTask: boolean }) {
  const app = useApp();
  const n: Record<ViewName, number> = {
    inbox: app.tasks.filter(needsYou).length,
    running: app.tasks.filter((t) => isActive(t) && t.status !== 'permission').length,
    history: 0,
  };
  return (
    <aside className="sidebar" style={{ width: width, flex: 'none' }}>
      <button className="button primary" title="Ctrl N" onClick={() => app.openDialog('new-task')}>
        <Plus size={16} aria-hidden />
        Nueva tarea
      </button>
      <nav aria-label="Vistas">
        {VIEWS.map(([id, name, Icon]) => (
          <button
            key={id}
            className="option"
            aria-current={!inTask && app.view === id}
            onClick={() => app.showView(id)}
          >
            <Icon size={16} aria-hidden />
            <span className="grow">{name}</span>
            <span className={id === 'inbox' ? 'brand-text' : 'muted'}>{n[id] || ''}</span>
          </button>
        ))}
      </nav>
      <section aria-labelledby="sidebar-projects">
        <div className="section-title">
          <h2 id="sidebar-projects">Proyectos</h2>
          <button
            className="icon-button"
            aria-label="Agregar proyecto"
            title="Agregar proyecto"
            onClick={() => void app.addProject()}
          >
            <Plus size={16} />
          </button>
        </div>
        {app.projects.map((p) => (
          <button
            key={p.id}
            className="option"
            title={p.path}
            aria-pressed={app.projectFilter === p.id}
            onClick={() => {
              app.filterByProject(app.projectFilter === p.id ? '' : p.id);
              if (inTask) app.showView(app.view);
            }}
          >
            <Folder size={16} aria-hidden />
            <span className="grow truncate">{p.name}</span>
            <span className="muted">
              {app.tasks.filter((t) => t.project === p.id && !isClosed(t)).length || ''}
            </span>
          </button>
        ))}
        {!app.projects.length && (
          <p className="muted" style={{ padding: '0 10px' }}>
            Todavía no hay proyectos.
          </p>
        )}
      </section>
      <section aria-labelledby="sidebar-machines">
        <div className="section-title">
          <h2 id="sidebar-machines">Equipos</h2>
        </div>
        <div className="item" title={app.claude?.path}>
          <Monitor size={16} aria-hidden />
          <span className="grow">Este PC</span>
          {app.claude &&
            (app.claude.version ? (
              <span className="green">Listo</span>
            ) : (
              <span className="red">Sin Claude</span>
            ))}
        </div>
      </section>
      {app.externalSessions.length > 0 && (
        <section aria-labelledby="sidebar-external">
          <div className="section-title">
            <h2 id="sidebar-external">Abiertas en otro lugar</h2>
          </div>
          {app.externalSessions.map((e, i) => (
            <div
              key={i}
              className="item"
              title={`${e.folder}\nSe maneja en la ventana donde la abriste.`}
            >
              <ExternalLink size={16} aria-hidden />
              <span className="grow truncate">{e.folder.split(/[\\/]/).pop()}</span>
              <span className="muted">
                {{ busy: 'Trabaja', waiting: 'Te espera', idle: 'Quieta' }[e.status] ?? ''}
              </span>
            </div>
          ))}
        </section>
      )}
      <div className="grow" />
      {app.usage && (
        <section aria-label="Uso del plan" style={{ padding: '0 10px' }}>
          <UsageMeter
            name="Uso en 5 horas"
            fraction={app.usage.five_hour}
            resetsAt={app.usage.five_hour_resets_at}
          />
          <UsageMeter
            name="Uso semanal"
            fraction={app.usage.weekly}
            resetsAt={app.usage.weekly_resets_at}
          />
        </section>
      )}
      <UpdateCard />
      <button className="option" title="Ctrl ," onClick={() => app.openDialog('settings')}>
        <SlidersHorizontal size={16} aria-hidden />
        Configuración
      </button>
    </aside>
  );
}
