import { useT } from '@verbaly/react';
import { ExternalLink, Folder, History, Inbox, Plus, SlidersHorizontal } from 'lucide-react';
import { useRef } from 'react';
import { useApp } from '@lacrax/app/context';
import { Face } from '@lacrax/components/Face';
import { TaskFace } from '@lacrax/components/TaskFace';
import { Button } from '@lacrax/components/ui/Button';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Option } from '@lacrax/components/ui/Option';
import { AgentInvite } from '@lacrax/features/agents/AgentInvite';
import { AiList } from '@lacrax/features/ais/AiList';
import { agentName, invitesToAgents } from '@lacrax/utils/agents';
import { ownAis } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { chatsOf } from '@lacrax/utils/queue';
import { needsYou, titleOf } from '@lacrax/utils/tasks';
import { Section } from './Section';
import styles from './Sidebar.module.css';

// The rest are in the history.
const RECENT = 5;

const VIEWS = [
  ['inbox', Inbox],
  ['history', History],
] as const;

// The only numbers are of what waits for the person. Folded, only its icons are left.
export function Sidebar({ width }: { width: number }) {
  const app = useApp();
  const t = useT();
  const names = { inbox: t`Inbox`, history: t`History` };
  const newChat = t`New chat`;
  const chats = chatsOf(app.tasks);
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
  return (
    <aside
      className={styles.sidebar}
      data-folded={app.folded || undefined}
      style={app.folded ? undefined : { width }}
    >
      <Button
        className={styles.new}
        tip={`${newChat} (Ctrl N)`}
        aria-current={app.view === 'home' ? 'page' : undefined}
        onClick={app.goHome}
      >
        <Plus size={16} aria-hidden />
        <span className="grow label">{newChat}</span>
        <kbd className="unfolded-only" aria-hidden>
          Ctrl N
        </kbd>
      </Button>
      <nav aria-label={t`Views`}>
        {VIEWS.map(([id, Icon]) => (
          <Option
            key={id}
            tip={names[id]}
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
      {chats.length > 0 && !app.folded && (
        <Section id="chats" name={t`Chats`} count={chats.length}>
          {chats.slice(0, RECENT).map((chat) => {
            const title = titleOf(t, chat);
            return (
              <Option
                key={chat.id}
                tip={title}
                aria-current={app.view === 'chat' && app.selected?.id === chat.id}
                onClick={() => app.openTask(chat.id)}
              >
                <TaskFace
                  task={chat}
                  size={18}
                  works={chat.status === 'running'}
                  waits={needsYou(chat)}
                />
                <span className="grow truncate">{title}</span>
              </Option>
            );
          })}
          {chats.length > RECENT && (
            <Option className={styles.all} onClick={() => app.showView('history')}>
              {t`See all of them`}
            </Option>
          )}
        </Section>
      )}
      <Section
        id="agents"
        name={t`Agents`}
        action={
          <IconButton ref={add} name={newAgent} onClick={() => app.openDialog('new-agent')}>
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
              tip={[name, agent.job, how].filter(Boolean).join('\n')}
              aria-current={app.view === 'agent' && app.place === agent.id}
              onClick={() => app.openPlace('agent', agent.id)}
            >
              <Face ai={agent.ai} seed={agent.face} size={22} waits={isWaiting} />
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
          <IconButton name={t`Add project`} onClick={() => void app.addProject()}>
            <Plus size={16} />
          </IconButton>
        }
      >
        {app.projects.map((p) => (
          <Option
            key={p.id}
            tip={`${p.name}\n${p.path}`}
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
              data-tip={`${e.folder}\n${t`Manage it in the window where you opened it.`}`}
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
        <AiList ais={ownAis(app.ais)} />
      </section>
      <Option tip={`${settings} (Ctrl ,)`} onClick={() => app.openDialog('settings')}>
        <SlidersHorizontal size={16} aria-hidden />
        <span className="label">{settings}</span>
      </Option>
    </aside>
  );
}
