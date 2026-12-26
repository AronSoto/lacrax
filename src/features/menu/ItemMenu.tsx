import { useT } from '@verbaly/react';
import { type KeyboardEvent, useEffect, useState } from 'react';
import { type OpenMenu, useApp } from '@lacrax/state/context';
import { ContextMenu } from '@lacrax/components/ui/ContextMenu';
import { DeleteAgentDialog } from '@lacrax/features/agents/page/DeleteAgentDialog';
import { DeleteDialog } from '@lacrax/features/task/finish/DeleteDialog';
import { DiscardDialog } from '@lacrax/features/task/finish/DiscardDialog';
import { TaskFacts } from '@lacrax/features/task/TaskFacts';
import { agentName } from '@lacrax/utils/agents';
import { moveFocus } from '@lacrax/utils/focus';
import { titleOf } from '@lacrax/utils/tasks';
import { AgentLines } from './AgentLines';
import { ProjectLines } from './ProjectLines';
import { RemoveProjectDialog } from './RemoveProjectDialog';
import { TaskLines } from './TaskLines';
import styles from './ItemMenu.module.css';

// What is asked before losing something, once the menu is gone. Of what, by its id: it may change.
interface Question {
  about: 'delete' | 'discard' | 'agent' | 'project';
  id: string;
}

// The only menu of the window for what is in the sidebar, whoever asked for it.
export function ItemMenu() {
  const app = useApp();
  const { menu } = app;
  const [question, ask] = useState<Question | null>(null);
  const end = () => ask(null);
  const { about, id = '' } = question ?? {};
  const task = app.tasks.find((x) => x.id === id);
  const agent = about === 'agent' ? app.agent(id) : undefined;
  const project = about === 'project' ? app.project(id) : undefined;
  useEffect(() => {
    if (!question) return;
    return () => {
      // What opened it went away with what was deleted: the keyboard goes on from the page.
      if (document.activeElement !== document.body) return;
      const page = document.querySelector('main');
      const next = page?.querySelector('textarea') ?? page?.querySelector('button');
      next?.focus();
    };
  }, [question]);
  return (
    <>
      {menu && <Menu key={menu.key} menu={menu} ask={ask} />}
      {task && about === 'delete' && <DeleteDialog task={task} onClose={end} />}
      {task && about === 'discard' && <DiscardDialog task={task} onClose={end} />}
      {agent && <DeleteAgentDialog agent={agent} onClose={end} />}
      {project && <RemoveProjectDialog project={project} onClose={end} />}
    </>
  );
}

function Menu({ menu, ask }: { menu: OpenMenu; ask: (question: Question) => void }) {
  const app = useApp();
  const t = useT();
  const { kind, id, spot, at } = menu;
  const agent = kind === 'agent' ? app.agent(id) : undefined;
  const project = kind === 'project' ? app.project(id) : undefined;
  const task = kind === 'task' ? app.tasks.find((x) => x.id === id) : undefined;
  // It went away with its menu open.
  if (!agent && !project && !task) return null;
  const name = task ? titleOf(t, task) : agent ? agentName(t, agent) : project!.name;
  const label = t`More about ${name}`;
  // In its page, first what it is: there is room, and it is not anywhere else.
  const facts = spot === 'page' && task;
  return (
    <ContextMenu
      at={at}
      name={label}
      role={facts ? 'dialog' : 'menu'}
      side={spot === 'page' ? 'end' : 'below'}
      className={facts ? styles.wide : styles.menu}
      onClose={() => app.closeMenu(menu)}
    >
      {(close) => {
        const lines = agent ? (
          <AgentLines
            agent={agent}
            menu={menu}
            close={close}
            onDelete={() => ask({ about: 'agent', id })}
          />
        ) : project ? (
          <ProjectLines
            project={project}
            menu={menu}
            close={close}
            onRemove={() => ask({ about: 'project', id })}
          />
        ) : (
          <TaskLines
            task={task!}
            menu={menu}
            close={close}
            onDelete={() => ask({ about: 'delete', id })}
            onDiscard={() => ask({ about: 'discard', id })}
          />
        );
        const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => moveFocus(e, '[role=menuitem]');
        return (
          <>
            {facts && (
              <div className={styles.facts}>
                <TaskFacts task={facts} />
              </div>
            )}
            <div
              role={facts ? 'menu' : 'none'}
              aria-label={facts ? label : undefined}
              onKeyDown={onKeyDown}
            >
              {lines}
            </div>
          </>
        );
      }}
    </ContextMenu>
  );
}
