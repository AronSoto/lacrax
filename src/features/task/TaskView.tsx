import { ChevronLeft } from 'lucide-react';
import { useRef, useState } from 'react';
import { type TabName, useApp } from '../../app/context';
import { StatusIcon } from '../../components/StatusLabel';
import { api, type Prompt, type Task } from '../../lib/api';
import { useBackendEvent, useLoad, useMedia } from '../../lib/hooks';
import { emptyPrompt, isActive, isClosed, STATUS_LABELS } from '../../lib/tasks';
import { Changes } from './Changes';
import { Composer } from './Composer';
import { Conversation } from './Conversation';
import { Files } from './Files';

const TABS: [TabName, string][] = [
  ['conversation', 'Conversación'],
  ['changes', 'Cambios'],
  ['files', 'Archivos'],
];

export function TaskView({
  task: t,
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
  const [prompt, setPrompt] = useState<Prompt>(() => emptyPrompt(t));
  const field = useRef<HTMLTextAreaElement>(null);
  const hasSidePanel = useMedia('(min-width: 1180px)') && tab === 'conversation';
  const thread = useLoad(t.id, () => api.conversation(t.id));
  const changes = useLoad(`${t.id} ${t.since}`, () => api.changes(t.id));
  const lastRefresh = useRef(0);
  useBackendEvent<string>('conversation', (id) => {
    if (id !== t.id) return;
    void thread.refresh();
    // Changes come from git: once every couple of seconds is enough.
    if (Date.now() - lastRefresh.current > 2000) {
      lastRefresh.current = Date.now();
      void changes.refresh();
    }
  });

  const send = async () => {
    if (!prompt.text.trim()) return;
    if (await app.run(() => api.send(t.id, prompt), 'Mensaje enviado.')) {
      setPrompt(emptyPrompt(prompt));
      onChange('conversation');
    }
  };
  return (
    <main className="main-area">
      <header className="page-header" style={{ borderBottom: 0 }}>
        <button
          className="icon-button"
          aria-label="Volver a la bandeja"
          title="Volver"
          onClick={onBack}
        >
          <ChevronLeft size={18} />
        </button>
        <h1 className="truncate selectable" title={t.title}>
          {t.title}
        </h1>
        <span className="row" style={{ flex: 'none' }}>
          <StatusIcon status={t.status} />
          {STATUS_LABELS[t.status]}
        </span>
        <span className="grow muted truncate">
          {app.project(t.project)?.name}, {t.branch}
        </span>
        <button className="button" onClick={() => void app.run(() => api.openEditor(t.id))}>
          Abrir en {app.settings.editor === 'cursor' ? 'Cursor' : 'VS Code'}
        </button>
      </header>
      <div
        className="tabs"
        role="tablist"
        aria-label="Partes de la tarea"
        onKeyDown={(e) => {
          const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
          if (!step) return;
          const i = (TABS.findIndex(([p]) => p === tab) + step + 3) % 3;
          onChange(TABS[i]![0]);
          (e.currentTarget.children[i] as HTMLElement).focus();
        }}
      >
        {TABS.map(([id, name]) => (
          <button
            key={id}
            role="tab"
            id={`tab-${id}`}
            aria-controls="task-panel"
            aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => onChange(id)}
          >
            {name}
            {id === 'changes' && changes.data?.length ? ` ${changes.data.length}` : ''}
          </button>
        ))}
      </div>
      <div className="explorer" role="tabpanel" id="task-panel" aria-labelledby={`tab-${tab}`}>
        {tab === 'conversation' && (
          <Conversation
            task={t}
            messages={thread.data}
            error={thread.error}
            onAdjust={() => field.current?.focus()}
          />
        )}
        {tab === 'changes' && <Changes task={t} changes={changes.data} error={changes.error} />}
        {tab === 'files' && <Files task={t} changes={changes.data ?? []} />}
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
          submitLabel="Enviar"
          note="Se aplica desde tu próximo mensaje."
          placeholder={
            isClosed(t)
              ? 'Escribe para retomar esta tarea'
              : 'Escribe una instrucción o pega una imagen'
          }
          blocked={
            isActive(t)
              ? {
                  text: 'Podrás enviar cuando termine',
                  button: 'Detener',
                  action: () => void app.run(() => api.stop(t.id), 'Tarea detenida.'),
                }
              : undefined
          }
        />
      </form>
    </main>
  );
}
