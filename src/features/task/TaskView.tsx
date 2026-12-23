import { useT } from '@verbaly/react';
import { ChevronLeft } from 'lucide-react';
import { useRef, useState } from 'react';
import { type TabName, useApp } from '../../app/context';
import { StatusIcon } from '../../components/StatusLabel';
import { api, type Prompt, type Task } from '../../lib/api';
import { useBackendEvent, useLoad, useMedia } from '../../lib/hooks';
import { emptyPrompt, isActive, isClosed, statusLabels } from '../../lib/tasks';
import { Changes } from './Changes';
import { Composer } from './Composer';
import { Conversation } from './Conversation';
import { Files } from './Files';

const TABS: TabName[] = ['conversation', 'changes', 'files'];

export function TaskView({
  task,
  tab,
  onChange,
  onBack,
}: {
  task: Task;
  tab: TabName;
  onChange: (p: TabName) => void;
  onBack: () => void;
}) {
  const app = useApp();
  const t = useT();
  const tabNames = { conversation: t`Conversation`, changes: t`Changes`, files: t`Files` };
  const editor = app.settings.editor === 'cursor' ? 'Cursor' : 'VS Code';
  const [prompt, setPrompt] = useState<Prompt>(() => emptyPrompt(task));
  const field = useRef<HTMLTextAreaElement>(null);
  const hasSidePanel = useMedia('(min-width: 1180px)') && tab === 'conversation';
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

  const send = async () => {
    if (!prompt.text.trim()) return;
    if (await app.run(() => api.send(task.id, prompt), t`Message sent.`)) {
      setPrompt(emptyPrompt(prompt));
      onChange('conversation');
    }
  };
  return (
    <main className="main-area">
      <header className="page-header" style={{ borderBottom: 0 }}>
        <button
          className="icon-button"
          aria-label={t`Back to the inbox`}
          title={t`Back`}
          onClick={onBack}
        >
          <ChevronLeft size={18} />
        </button>
        <h1 className="truncate selectable" title={task.title}>
          {task.title}
        </h1>
        <span className="row" style={{ flex: 'none' }}>
          <StatusIcon status={task.status} />
          {statusLabels(t)[task.status]}
        </span>
        <span className="grow muted truncate">
          {app.project(task.project)?.name}, {task.branch}
        </span>
        <button className="button" onClick={() => void app.run(() => api.openEditor(task.id))}>
          {t`Open in ${editor}`}
        </button>
      </header>
      <div
        className="tabs"
        role="tablist"
        aria-label={t`Parts of the task`}
        onKeyDown={(e) => {
          const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
          if (!step) return;
          const i = (TABS.indexOf(tab) + step + 3) % 3;
          onChange(TABS[i]!);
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
            onClick={() => onChange(id)}
          >
            {tabNames[id]}
            {id === 'changes' && changes.data?.length ? ` ${changes.data.length}` : ''}
          </button>
        ))}
      </div>
      <div className="explorer" role="tabpanel" id="task-panel" aria-labelledby={`tab-${tab}`}>
        {tab === 'conversation' && (
          <Conversation
            task={task}
            messages={thread.data}
            error={thread.error}
            onAdjust={() => field.current?.focus()}
          />
        )}
        {tab === 'changes' && <Changes task={task} changes={changes.data} error={changes.error} />}
        {tab === 'files' && <Files task={task} changes={changes.data ?? []} />}
      </div>
      <form
        className="composer"
        style={hasSidePanel ? { paddingRight: 28 + 270 } : undefined}
        onSubmit={(e) => e.preventDefault()}
      >
        <Composer
          field={field}
          prompt={prompt}
          onChange={setPrompt}
          send={() => void send()}
          submitLabel={t`Send`}
          note={t`It applies from your next message.`}
          placeholder={
            isClosed(task)
              ? t`Write to pick this task up again`
              : t`Write an instruction or paste an image`
          }
          blocked={
            isActive(task)
              ? {
                  text: t`You can send when it finishes`,
                  button: t`Stop`,
                  action: () => void app.run(() => api.stop(task.id), t`Task stopped.`),
                }
              : undefined
          }
        />
      </form>
    </main>
  );
}
