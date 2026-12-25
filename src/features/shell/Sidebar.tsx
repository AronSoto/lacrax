import { useT } from '@verbaly/react';
import { ExternalLink, Folder, History, Inbox, Plus, SlidersHorizontal } from 'lucide-react';
import { useRef } from 'react';
import { useApp } from '@lacrax/app/context';
import { Face } from '@lacrax/components/Face';
import { Button } from '@lacrax/components/ui/Button';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Option } from '@lacrax/components/ui/Option';
import { AgentInvite } from '@lacrax/features/agents/AgentInvite';
import { AiRow } from '@lacrax/features/ais/AiRow';
import { agentName, invitesToAgents } from '@lacrax/utils/agents';
import { isHere } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { needsYou } from '@lacrax/utils/tasks';
import { Section } from './Section';
import styles from './Sidebar.module.css';

const VIEWS = [
  ['inbox', Inbox],
  ['history', History],
] as const;

// The only numbers are of what waits for the person. Folded, only its icons are left.
export function Sidebar({ width }: { width: number }) {
  const app = useApp();
  const t = useT();
  const names = { inbox: t`Inbox`, history: t`History` };
  const newTask = t`New task`;
  const settings = t`Settings`;
  const externalStatus: Record<string, string> = {
    busy: t`Working`,
    waiting: t`Waits for you`,
    idle: t`Idle`,
  };
  const waiting = app.tasks.filter(needsYou);
  const agents = app.agents.filter((agent) => !agent.is_gone);
  const newAgent = t`Create an agent`;
  const add = useRef<HTMLButtonElement>(null);
  // With none, the first one says what is missing.
  const here = app.ais.filter(isHere);
  const ais = here.length ? here : app.ais.slice(0, 1);
  return (
    <aside
      className={styles.sidebar}
      data-folded={app.folded || undefined}
      style={app.folded ? undefined : { width }}
    >
      <Button
        className={styles.new}
        title={`${newTask} (Ctrl N)`}
        onClick={() => app.openDialog('new-task')}
      >
        <Plus size={16} aria-hidden />
        <span className="label">{newTask}</span>
      </Button>
      <nav aria-label={t`Views`}>
        {VIEWS.map(([id, Icon]) => (
          <Option
            key={id}
            title={names[id]}
            aria-current={app.view === id}
            onClick={() => app.showView(id)}
          >
            <Icon size={16} aria-hidden />
            <span className="grow label">{names[id]}</span>
            {id === 'inbox' && waiting.length > 0 && (
              <b className={classes(styles.waiting, 'brand-text')}>{waiting.length}</b>
            )}
          </Option>
        ))}
      </nav>
      <Section
        id="agents"
        name={t`Agents`}
        action={
          <IconButton
            ref={add}
            name={newAgent}
            title={newAgent}
            onClick={() => app.openDialog('new-agent')}
          >
            <Plus size={16} />
          </IconButton>
        }
      >
        {agents.map((agent) => {
          const name = agentName(t, agent);
          const own = app.tasks.filter((task) => task.agent === agent.id);
          const isWaiting = agent.is_waiting || own.some(needsYou);
          const isWorking = !!agent.builder || own.some((task) => task.status === 'running');
          const how = isWaiting ? t`Needs you` : isWorking ? t`Working` : '';
          return (
            <Option
              key={agent.id}
              title={[name, agent.job, how].filter(Boolean).join('\n')}
              aria-current={app.view === 'agent' && app.place === agent.id}
              onClick={() => app.openPlace('agent', agent.id)}
            >
              <Face ai="claude" seed={agent.face} size={22} waits={isWaiting} />
              <span className="grow truncate label">
                {name} <span className="muted">{agent.job}</span>
              </span>
              {how && <span className="visually-hidden">{how}</span>}
              {isWorking && <i className={classes(styles.working, 'unfolded-only')} aria-hidden />}
            </Option>
          );
        })}
        {invitesToAgents(app) ? (
          <AgentInvite onClose={() => add.current?.focus()} />
        ) : (
          !agents.length && (
            <p className={classes(styles.none, 'muted unfolded-only')}>{t`No agents yet.`}</p>
          )
        )}
      </Section>
      <Section
        id="projects"
        name={t`Projects`}
        action={
          <IconButton
            name={t`Add project`}
            title={t`Add project`}
            onClick={() => void app.addProject()}
          >
            <Plus size={16} />
          </IconButton>
        }
      >
        {app.projects.map((p) => (
          <Option
            key={p.id}
            title={`${p.name}\n${p.path}`}
            aria-current={app.view === 'project' && app.place === p.id}
            onClick={() => app.openPlace('project', p.id)}
          >
            {app.folded ? (
              <span className={styles.initial} aria-hidden>
                {[...p.name][0]?.toUpperCase()}
              </span>
            ) : (
              <Folder size={16} aria-hidden />
            )}
            <span className="grow truncate label">{p.name}</span>
            <span className="muted unfolded-only">
              {waiting.filter((task) => task.project === p.id).length || ''}
            </span>
          </Option>
        ))}
        {!app.projects.length && (
          <p className={classes(styles.none, 'muted unfolded-only')}>{t`No projects yet.`}</p>
        )}
      </Section>
      {app.externalSessions.length > 0 && !app.folded && (
        <Section id="elsewhere" name={t`Open elsewhere`} count={app.externalSessions.length}>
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
        </Section>
      )}
      <div className={styles.space} />
      <section aria-labelledby="sidebar-ais">
        <h2 id="sidebar-ais" className={classes(styles.aisTitle, 'label')}>{t`Your AIs`}</h2>
        {ais.map((ai) => (
          <AiRow key={ai.id} ai={ai} />
        ))}
      </section>
      <Option title={`${settings} (Ctrl ,)`} onClick={() => app.openDialog('settings')}>
        <SlidersHorizontal size={16} aria-hidden />
        <span className="label">{settings}</span>
      </Option>
    </aside>
  );
}
