import { useT } from '@verbaly/react';
import { Plus, SlidersHorizontal } from 'lucide-react';
import { useRef } from 'react';
import { useApp } from '@lacrax/state/context';
import { Face } from '@lacrax/components/who/Face';
import { TaskFace } from '@lacrax/components/who/TaskFace';
import { Button } from '@lacrax/components/ui/Button';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Option } from '@lacrax/components/ui/Option';
import { AgentInvite } from '@lacrax/features/agents/create/AgentInvite';
import { AiList } from '@lacrax/features/ais/AiList';
import type { Agent } from '@lacrax/lib/api';
import { agentName, invitesToAgents } from '@lacrax/utils/agents';
import { ownAis } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { chatsOf, lastChats, pinnedFirst } from '@lacrax/utils/lists';
import { isChat, isUnread, needsYou, titleOf } from '@lacrax/utils/tasks';
import { ProjectBranch } from './ProjectBranch';
import { Row } from './Row';
import { Section } from './Section';
import styles from './Sidebar.module.css';

// The rest are in their own page.
const RECENT = 5;

// Whoever works for the person, where, and what they talk about. What waits has the orange piece.
export function Sidebar({ width }: { width: number }) {
  const app = useApp();
  const t = useT();
  const newChat = t`New chat`;
  const chats = chatsOf(app.tasks);
  const last = lastChats(chats, RECENT);
  const settings = t`Settings`;
  const agents = pinnedFirst(app.agents.filter((agent) => !agent.is_gone));
  const newAgent = t`Create an agent`;
  const agentWaits = (agent: Agent) =>
    agent.is_waiting || app.tasks.some((task) => task.agent === agent.id && needsYou(task));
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
      <Section
        id="agents"
        name={t`Agents`}
        waits={agents.some(agentWaits)}
        action={
          <IconButton ref={add} name={newAgent} onClick={() => app.showView('new-agent')}>
            <Plus size={16} />
          </IconButton>
        }
      >
        {agents.map((agent) => {
          const name = agentName(t, agent);
          const own = app.tasks.filter((task) => task.agent === agent.id);
          const isWaiting = agentWaits(agent);
          const isWorking = !!agent.builder || own.some((task) => task.status === 'running');
          const how = isWaiting ? t`Needs you` : isWorking ? t`Working` : '';
          return (
            <Row
              key={agent.id}
              kind="agent"
              id={agent.id}
              name={name}
              isPinned={agent.is_pinned}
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
            </Row>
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
        waits={app.tasks.some((task) => !isChat(task) && needsYou(task))}
        action={
          <IconButton name={t`Add project`} onClick={() => void app.addProject()}>
            <Plus size={16} />
          </IconButton>
        }
      >
        {pinnedFirst(app.projects).map((project) => (
          <ProjectBranch key={project.id} project={project} />
        ))}
        {!app.projects.length && (
          <p className={classes(styles.none, 'muted unfolded-only')}>{t`No projects yet.`}</p>
        )}
      </Section>
      {chats.length > 0 && (
        <Section id="chats" name={t`Chats`} count={chats.length} waits={chats.some(needsYou)}>
          {last.map((chat) => {
            const title = titleOf(t, chat);
            return (
              <Row
                key={chat.id}
                kind="task"
                id={chat.id}
                name={title}
                isPinned={chat.is_pinned}
                tip={title}
                aria-current={app.selected?.id === chat.id}
                onClick={() => app.openTask(chat.id)}
              >
                <TaskFace
                  task={chat}
                  size={18}
                  works={chat.status === 'running'}
                  waits={needsYou(chat)}
                />
                <span className="grow truncate label">{title}</span>
                {isUnread(chat) && (
                  <>
                    <i className={classes(styles.unread, 'unfolded-only')} aria-hidden />
                    <span className="visually-hidden">{t`Not read yet`}</span>
                  </>
                )}
              </Row>
            );
          })}
          {chats.length > last.length && (
            <Option
              className={classes(styles.all, 'unfolded-only')}
              aria-current={app.view === 'chats'}
              onClick={() => app.showView('chats')}
            >
              {t`See all of them`}
            </Option>
          )}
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
