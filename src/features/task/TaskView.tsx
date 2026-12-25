import { useT } from '@verbaly/react';
import { CodeXml } from 'lucide-react';
import { useRef, useState } from 'react';
import { type TabName, useApp } from '@lacrax/app/context';
import { TaskFace } from '@lacrax/components/TaskFace';
import { Button } from '@lacrax/components/ui/Button';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api, type Task } from '@lacrax/lib/api';
import { isChat, isClosed, modelName, statusLabels } from '@lacrax/utils/tasks';
import { Changes } from './Changes';
import { Conversation } from './Conversation';
import { Dock } from './Dock';
import { Files } from './Files';
import { StatusIcon } from './StatusIcon';
import { TaskMenu } from './TaskMenu';
import { TaskTitle } from './TaskTitle';
import styles from './TaskView.module.css';

const TABS: TabName[] = ['conversation', 'changes', 'files'];

export function TaskView({ task }: { task: Task }) {
  const app = useApp();
  const t = useT();
  const { tab } = app;
  const tabNames = { conversation: t`Conversation`, changes: t`Changes`, files: t`Files` };
  const inChat = isChat(task);
  // A closed one has no copy to open: its work is in its branch.
  const hasCopy = !inChat && !isClosed(task);
  const [isNaming, setNaming] = useState(false);
  const editor = app.settings.editor === 'cursor' ? 'Cursor' : 'VS Code';
  const openIn = t`Open in ${editor}`;
  const model = modelName(t, task);
  const project = app.project(task.project)?.name ?? '';
  const agent = app.agent(task.agent);
  const panel = { role: 'tabpanel', id: 'task-panel', 'aria-labelledby': `tab-${tab}` };
  // Its prefix is the same in every task: it is whole in the menu.
  const branch = task.branch.replace(/^lacrax\//, '');
  // The one that is open in the changes. On coming back to them, the first one again.
  const [file, setFile] = useState('');
  const show = (next: TabName, path = '') => {
    if (next !== tab) setFile(path);
    app.openTask(task.id, next);
  };
  const thread = useLoad(task.id, () => api.conversation(task.id));
  const changes = useLoad(`${task.id} ${task.since}`, async () =>
    inChat ? [] : api.changes(task.id),
  );
  const lastRefresh = useRef(0);
  useBackendEvent<string>('conversation', (id) => {
    if (id !== task.id) return;
    void thread.refresh();
    // Changes come from git: once every couple of seconds is enough.
    if (Date.now() - lastRefresh.current > 2000) {
      lastRefresh.current = Date.now();
      void changes.refresh();
    }
  });

  return (
    <main className={styles.task}>
      <header className={styles.header}>
        <TaskFace task={task} works={task.status === 'running'} />
        <div className="grow">
          <TaskTitle task={task} isOpen={isNaming} onOpen={setNaming} />
          <p className={styles.about}>
            <span className={styles.status}>
              <StatusIcon status={task.status} />
              {statusLabels(t)[task.status]}
            </span>
            <span className="truncate muted">
              {inChat
                ? agent
                  ? t`${agent.name} with ${model}, with no project`
                  : t`${model}, with no project`
                : agent
                  ? t`${agent.name} with ${model}, in ${project}, branch ${branch}`
                  : t`${model} in ${project}, branch ${branch}`}
            </span>
          </p>
        </div>
        {hasCopy && (
          <Button
            aria-label={openIn}
            tip={openIn}
            onClick={() => void app.run(() => api.openEditor(task.id))}
          >
            <CodeXml size={16} aria-hidden />
            <span className={styles.editor}>{openIn}</span>
          </Button>
        )}
        <TaskMenu task={task} onRename={() => setNaming(true)} />
      </header>
      {!inChat && (
        <div
          className={styles.tabs}
          role="tablist"
          aria-label={t`Parts of the task`}
          onKeyDown={(e) => {
            const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (!step) return;
            const i = (TABS.indexOf(tab) + step + 3) % 3;
            show(TABS[i]!);
            (e.currentTarget.children[i] as HTMLElement).focus();
          }}
        >
          {TABS.map((id) => (
            <button
              key={id}
              role="tab"
              id={`tab-${id}`}
              aria-controls="task-panel"
              aria-selected={tab === id}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => show(id)}
            >
              {tabNames[id]}
              {id === 'changes' && changes.data?.length ? ` ${changes.data.length}` : ''}
            </button>
          ))}
        </div>
      )}
      <div className={styles.part} {...(!inChat && panel)}>
        {tab === 'conversation' && (
          <Conversation
            task={task}
            messages={thread.data}
            error={thread.error}
            changes={changes.data ?? []}
            openChanges={(path) => {
              show('changes', path);
              // What was pressed leaves with the conversation, and the keyboard goes on from here.
              document.getElementById('tab-changes')?.focus();
            }}
          />
        )}
        {tab === 'changes' && (
          <Changes
            task={task}
            changes={changes.data}
            error={changes.error}
            selected={file}
            onSelect={setFile}
          />
        )}
        {tab === 'files' && <Files task={task} changes={changes.data ?? []} />}
      </div>
      <Dock task={task} />
    </main>
  );
}
