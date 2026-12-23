import { useT } from '@verbaly/react';
import {
  ExternalLink,
  Folder,
  History,
  Inbox,
  Plus,
  SlidersHorizontal,
  TriangleAlert,
} from 'lucide-react';
import { useApp } from '../../app/context';
import { UsageMeter } from '../../components/UsageMeter';
import { needsYou } from '../../lib/tasks';
import { UpdateCard } from './UpdateCard';

const VIEWS = [
  ['inbox', Inbox],
  ['history', History],
] as const;

// The only numbers are of what waits for the person. In a narrow window only its icons are left.
export function Sidebar({ width }: { width: number }) {
  const app = useApp();
  const t = useT();
  const names = { inbox: t`Inbox`, history: t`History` };
  const externalStatus: Record<string, string> = {
    busy: t`Working`,
    waiting: t`Waits for you`,
    idle: t`Idle`,
  };
  const waiting = app.tasks.filter(needsYou);
  return (
    <aside className="sidebar" style={{ width }}>
      <button className="button" title="Ctrl N" onClick={() => app.openDialog('new-task')}>
        <Plus size={16} aria-hidden />
        <span className="label">{t`New task`}</span>
      </button>
      <nav aria-label={t`Views`}>
        {VIEWS.map(([id, Icon]) => (
          <button
            key={id}
            className="option"
            title={names[id]}
            aria-current={app.view === id}
            onClick={() => {
              // In a narrow window this is the only way back from one project.
              app.filterByProject('');
              app.showView(id);
            }}
          >
            <Icon size={16} aria-hidden />
            <span className="grow label">{names[id]}</span>
            {id === 'inbox' && <b className="brand-text">{waiting.length || ''}</b>}
          </button>
        ))}
      </nav>
      <section className="wide-only" aria-labelledby="sidebar-projects">
        <div className="section-title">
          <h2 id="sidebar-projects">{t`Projects`}</h2>
          <button
            className="icon-button"
            aria-label={t`Add project`}
            title={t`Add project`}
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
            onClick={() => app.filterByProject(app.projectFilter === p.id ? '' : p.id)}
          >
            <Folder size={16} aria-hidden />
            <span className="grow truncate">{p.name}</span>
            <span className="brand-text">
              {waiting.filter((task) => task.project === p.id).length || ''}
            </span>
          </button>
        ))}
        {!app.projects.length && (
          <p className="muted" style={{ padding: '0 10px' }}>
            {t`No projects yet.`}
          </p>
        )}
      </section>
      {app.externalSessions.length > 0 && (
        <section className="wide-only" aria-labelledby="sidebar-external">
          <div className="section-title">
            <h2 id="sidebar-external">{t`Open elsewhere`}</h2>
          </div>
          {app.externalSessions.map((e, i) => (
            <div
              key={i}
              className="item"
              title={`${e.folder}\n${t`Manage it in the window where you opened it.`}`}
            >
              <ExternalLink size={16} aria-hidden />
              <span className="grow truncate">{e.folder.split(/[\\/]/).pop()}</span>
              <span className="muted">{externalStatus[e.status] ?? ''}</span>
            </div>
          ))}
        </section>
      )}
      <div className="grow" />
      {app.claude?.error && app.tasks.length > 0 && (
        <button className="option" onClick={() => app.openDialog('settings')}>
          <TriangleAlert size={16} className="red" aria-hidden />
          <span className="label">{t`Claude Code is missing`}</span>
        </button>
      )}
      {app.usage && (
        <section className="wide-only" aria-label={t`Plan usage`} style={{ padding: '0 10px' }}>
          <UsageMeter
            name={t`5-hour usage`}
            fraction={app.usage.five_hour}
            resetsAt={app.usage.five_hour_resets_at}
          />
          <UsageMeter
            name={t`Weekly usage`}
            fraction={app.usage.weekly}
            resetsAt={app.usage.weekly_resets_at}
          />
        </section>
      )}
      <UpdateCard />
      <button className="option" title="Ctrl ," onClick={() => app.openDialog('settings')}>
        <SlidersHorizontal size={16} aria-hidden />
        <span className="label">{t`Settings`}</span>
      </button>
    </aside>
  );
}
