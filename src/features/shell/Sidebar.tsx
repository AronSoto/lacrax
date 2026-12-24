import { useT } from '@verbaly/react';
import { ExternalLink, Folder, History, Inbox, Plus, SlidersHorizontal } from 'lucide-react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Option } from '@lacrax/components/ui/Option';
import { AiRow } from '@lacrax/features/ais/AiRow';
import { classes } from '@lacrax/utils/classes';
import { needsYou } from '@lacrax/utils/tasks';
import { UpdateCard } from './UpdateCard';
import styles from './Sidebar.module.css';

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
    <aside className={styles.sidebar} style={{ width }}>
      <Button title="Ctrl N" onClick={() => app.openDialog('new-task')}>
        <Plus size={16} aria-hidden />
        <span className="label">{t`New task`}</span>
      </Button>
      <nav className={styles.views} aria-label={t`Views`}>
        {VIEWS.map(([id, Icon]) => (
          <Option
            key={id}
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
          </Option>
        ))}
      </nav>
      <section className="wide-only" aria-labelledby="sidebar-projects">
        <div className={styles.titleRow}>
          <h2 id="sidebar-projects" className={styles.title}>{t`Projects`}</h2>
          <IconButton
            name={t`Add project`}
            title={t`Add project`}
            onClick={() => void app.addProject()}
          >
            <Plus size={16} />
          </IconButton>
        </div>
        {app.projects.map((p) => (
          <Option
            key={p.id}
            title={p.path}
            aria-pressed={app.projectFilter === p.id}
            onClick={() => {
              app.filterByProject(app.projectFilter === p.id ? '' : p.id);
              if (app.view === 'ais') app.showView('inbox');
            }}
          >
            <Folder size={16} aria-hidden />
            <span className="grow truncate">{p.name}</span>
            <span className="brand-text">
              {waiting.filter((task) => task.project === p.id).length || ''}
            </span>
          </Option>
        ))}
        {!app.projects.length && (
          <p className={classes(styles.none, 'muted')}>{t`No projects yet.`}</p>
        )}
      </section>
      {app.externalSessions.length > 0 && (
        <section className="wide-only" aria-labelledby="sidebar-external">
          <div className={styles.titleRow}>
            <h2 id="sidebar-external" className={styles.title}>{t`Open elsewhere`}</h2>
          </div>
          {app.externalSessions.map((e, i) => (
            <div
              key={i}
              className={styles.session}
              title={`${e.folder}\n${t`Manage it in the window where you opened it.`}`}
            >
              <ExternalLink size={16} aria-hidden />
              <span className="grow truncate">{e.folder.split(/[\\/]/).pop()}</span>
              <span className="muted">{externalStatus[e.status] ?? ''}</span>
            </div>
          ))}
        </section>
      )}
      <div className={styles.space} />
      <section aria-labelledby="sidebar-ais">
        <h2
          id="sidebar-ais"
          className={classes(styles.title, styles.aisTitle, 'label')}
        >{t`Your AIs`}</h2>
        <AiRow />
      </section>
      <UpdateCard />
      <Option title="Ctrl ," onClick={() => app.openDialog('settings')}>
        <SlidersHorizontal size={16} aria-hidden />
        <span className="label">{t`Settings`}</span>
      </Option>
    </aside>
  );
}
