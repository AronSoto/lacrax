import { useT } from '@verbaly/react';
import { CodeXml } from 'lucide-react';
import { useRef, useState } from 'react';
import { type TabName, useApp } from '@lacrax/state/context';
import { ItemDots } from '@lacrax/components/page/ItemDots';
import { TaskFace } from '@lacrax/components/who/TaskFace';
import { Button } from '@lacrax/components/ui/Button';
import { panelOf, Tabs } from '@lacrax/components/ui/Tabs';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api, type Task } from '@lacrax/lib/api';
import { aiNames } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { editorName } from '@lacrax/utils/editors';
import { effortNameOf } from '@lacrax/utils/models';
import { isBlocked, isChat, isClosed, modelName, statusLabels } from '@lacrax/utils/tasks';
import { Changes } from '@lacrax/features/task/code/Changes';
import { Conversation } from '@lacrax/features/task/conversation/Conversation';
import { Decision } from '@lacrax/features/task/decide/Decision';
import { Dock } from '@lacrax/features/task/decide/Dock';
import { useAnswer } from '@lacrax/features/task/decide/useAnswer';
import { Files } from '@lacrax/features/task/code/Files';
import { StatusIcon } from './StatusIcon';
import { TaskTitle } from './TaskTitle';
import { useSeen } from './useSeen';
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
  const editor = editorName(app.settings);
  const openIn = t`Open in ${editor}`;
  const project = app.project(task.project)?.name ?? '';
  const agent = app.agent(task.agent);
  const works = [modelName(t, task), effortNameOf(t, app.ais, task)].filter(Boolean).join(' ');
  const ai = aiNames[task.ai];
  const who = agent
    ? inChat
      ? t`${agent.name}, your agent, with ${works}, with no project`
      : t`${agent.name}, your agent, with ${works}, in ${project}`
    : inChat
      ? t`${ai}, without an agent, with ${works}, with no project`
      : t`${ai}, without an agent, with ${works}, in ${project}`;
  const answer = useAnswer(task);
  useSeen(task);
  // The one that is open in the changes. On coming back to them, the first one again.
  const [file, setFile] = useState('');
  const show = (next: TabName, path = '') => {
    if (next !== tab) setFile(path);
    app.showTab(next);
  };
  const thread = useLoad(task.id, () => api.conversation(task.id), 'conversation');
  const changes = useLoad(
    `${task.id} ${task.since}`,
    async () => (inChat ? [] : api.changes(task.id)),
    'changes',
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

  const openChanges = (path?: string) => {
    show('changes', path);
    // What was pressed leaves with the conversation, and the keyboard goes on from here.
    document.getElementById('task-changes')?.focus();
  };
  // In another part of it, what it waits for is out of sight.
  const isAway = !inChat && tab !== 'conversation' && (isBlocked(task) || task.status === 'review');

  return (
    <main className={classes(styles.task, 'arrives')}>
      <header className={styles.header}>
        <TaskFace task={task} />
        <div className="grow">
          <TaskTitle task={task} />
          <p className={styles.about}>
            <span className={styles.status}>
              <StatusIcon status={task.status} />
              {statusLabels(t)[task.status]}
            </span>
            <span className="truncate muted">{who}</span>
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
        <ItemDots
          item={{ kind: 'task', id: task.id, spot: 'page' }}
          name={inChat ? t`More about this chat` : t`More about this task`}
        />
      </header>
      {!inChat && (
        <Tabs
          id="task"
          name={t`Parts of the task`}
          className={styles.tabs}
          tabs={TABS.map((id) => {
            const many = id === 'changes' && changes.data?.length;
            return [id, `${tabNames[id]}${many ? ` ${many}` : ''}`];
          })}
          chosen={tab}
          onChoose={(next) => show(next)}
        />
      )}
      <div className={styles.part} {...(!inChat && panelOf('task', tab))}>
        {tab === 'conversation' && (
          <Conversation
            task={task}
            messages={thread.data}
            error={thread.error}
            changes={changes.data ?? []}
            openChanges={openChanges}
            takeBack={answer.takeBack}
            decision={
              <Decision
                key={`${task.since} ${task.decision?.id}`}
                task={task}
                answer={answer}
                changes={changes.data ?? (changes.error ? [] : undefined)}
                openChanges={openChanges}
              />
            }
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
      {isAway && (
        <button
          type="button"
          className={styles.back}
          onClick={() => {
            show('conversation');
            document.getElementById('task-conversation')?.focus();
          }}
        >
          <i className="piece" aria-hidden />
          {isBlocked(task) ? t`An answer waits for you` : t`It finished. Say if it is good`}
        </button>
      )}
      <Dock task={task} answer={answer} />
    </main>
  );
}
