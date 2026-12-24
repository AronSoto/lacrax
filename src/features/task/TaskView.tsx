import { useT } from '@verbaly/react';
import { Info } from 'lucide-react';
import { useRef } from 'react';
import { type TabName, useApp } from '../../app/context';
import { StatusIcon } from '../../components/StatusIcon';
import { api, type Task } from '../../lib/api';
import { useBackendEvent, useLoad } from '../../lib/hooks';
import { isClosed, modelName, statusLabels } from '../../lib/tasks';
import { Changes } from './Changes';
import { Conversation } from './Conversation';
import { Dock } from './Dock';
import { Files } from './Files';
import { TaskFacts } from './TaskFacts';

const TABS: TabName[] = ['conversation', 'changes', 'files'];

export function TaskView({ task }: { task: Task }) {
  const app = useApp();
  const t = useT();
  const { tab } = app;
  const tabNames = { conversation: t`Conversation`, changes: t`Changes`, files: t`Files` };
  // A closed one has no copy to open: its work is in its branch.
  const hasCopy = !isClosed(task);
  const editor = app.settings.editor === 'cursor' ? 'Cursor' : 'VS Code';
  const thread = useLoad(task.id, () => api.conversation(task.id));
  const changes = useLoad(`${task.id} ${task.since}`, () => api.changes(task.id));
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
    <main className="task">
      <header>
        <div className="row">
          <h1 className="grow truncate selectable" title={task.title}>
            {task.title}
          </h1>
          <button
            className="icon-button"
            aria-label={t`Task facts`}
            title={t`Task facts`}
            popoverTarget="task-facts"
          >
            <Info size={16} />
          </button>
          <div id="task-facts" popover="auto" className="popover">
            <TaskFacts task={task} />
          </div>
          {hasCopy && (
            <button className="button" onClick={() => void app.run(() => api.openEditor(task.id))}>
              {t`Open in ${editor}`}
            </button>
          )}
        </div>
        <p className="about muted">
          <span className="row">
            <StatusIcon status={task.status} />
            <b>{statusLabels(t)[task.status]}</b>
          </span>
          <span>{modelName(t, task)}</span>
          <span className="truncate">
            {app.project(task.project)?.name}, {task.branch}
          </span>
        </p>
      </header>
      <div
        className="tabs"
        role="tablist"
        aria-label={t`Parts of the task`}
        onKeyDown={(e) => {
          const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
          if (!step) return;
          const i = (TABS.indexOf(tab) + step + 3) % 3;
          app.openTask(task.id, TABS[i]);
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
            onClick={() => app.openTask(task.id, id)}
          >
            {tabNames[id]}
            {id === 'changes' && changes.data?.length ? ` ${changes.data.length}` : ''}
          </button>
        ))}
      </div>
      <div className="explorer" role="tabpanel" id="task-panel" aria-labelledby={`tab-${tab}`}>
        {tab === 'conversation' && (
          <Conversation task={task} messages={thread.data} error={thread.error} />
        )}
        {tab === 'changes' && <Changes task={task} changes={changes.data} error={changes.error} />}
        {tab === 'files' && <Files task={task} changes={changes.data ?? []} />}
      </div>
      <Dock task={task} />
    </main>
  );
}
