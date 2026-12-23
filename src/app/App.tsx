import { TriangleAlert, X } from 'lucide-react';
import { ResizeHandle } from '../components/ResizeHandle';
import { InboxView } from '../features/inbox/InboxView';
import { TaskDetails } from '../features/inbox/TaskDetails';
import { SettingsDialog } from '../features/settings/SettingsDialog';
import { CommandPalette } from '../features/shell/CommandPalette';
import { Sidebar } from '../features/shell/Sidebar';
import { TitleBar } from '../features/shell/TitleBar';
import { NewTaskDialog } from '../features/task/NewTaskDialog';
import { TaskView } from '../features/task/TaskView';
import { useMedia } from '../lib/hooks';
import { isActive } from '../lib/tasks';
import { AppContext } from './context';
import { useAppState } from './useAppState';

export function App() {
  const { value, openTab, setOpenTab, dialog, setDialog, notice, error, setError } = useAppState();
  const isWide = useMedia('(min-width: 1001px)');

  if (!value) {
    return (
      <div className="app">
        <TitleBar />
        <div className="empty" role={error ? 'alert' : 'status'}>
          {error ? (
            <>
              <h2>Lacrax no pudo abrir tu historial</h2>
              <p>{error}</p>
            </>
          ) : (
            'Abriendo Lacrax…'
          )}
        </div>
      </div>
    );
  }
  const { claude, settings, tasks } = value;
  const task = openTab && tasks.find((t) => t.id === openTab.id);
  const active = tasks.filter((t) => isActive(t) && t.status !== 'queued').length;
  return (
    <AppContext.Provider value={value}>
      <div className={`app ${settings.density}`}>
        <TitleBar />
        <div className="body">
          <Sidebar width={settings.sidebar_width} inTask={!!task} />
          <ResizeHandle
            name="Ancho de la barra lateral"
            value={settings.sidebar_width}
            min={190}
            max={360}
            onChange={(n) => value.updateSettings({ sidebar_width: n })}
          />
          <div className="main-area">
            {error && (
              <div className="error-banner" role="alert">
                <TriangleAlert size={16} className="red" aria-hidden />
                <span className="grow selectable">{error}</span>
                <button
                  className="icon-button"
                  aria-label="Cerrar aviso"
                  onClick={() => setError('')}
                >
                  <X size={16} />
                </button>
              </div>
            )}
            {task ? (
              <TaskView
                key={task.id}
                task={task}
                tab={openTab.tab}
                onChange={(tab) => setOpenTab({ id: task.id, tab })}
                onBack={() => setOpenTab(null)}
              />
            ) : (
              <InboxView withDetails={isWide} />
            )}
          </div>
          {!task && isWide && value.selected && (
            <>
              <ResizeHandle
                name="Ancho del detalle"
                value={settings.details_width}
                min={320}
                max={620}
                reversed
                onChange={(n) => value.updateSettings({ details_width: n })}
              />
              <TaskDetails
                key={value.selected.id}
                task={value.selected}
                width={settings.details_width}
              />
            </>
          )}
        </div>
        <footer className="footer">
          <span>
            {claude
              ? claude.version
                ? `Claude Code ${claude.version}`
                : 'Claude Code no disponible'
              : 'Buscando Claude Code…'}
          </span>
          <span>
            {active} de {settings.max_running} agentes en curso
          </span>
          <span role="status">{notice}</span>
        </footer>
      </div>
      {dialog === 'new-task' && <NewTaskDialog onClose={() => setDialog('')} />}
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog('')} />}
      {dialog === 'palette' && <CommandPalette onClose={() => setDialog('')} />}
    </AppContext.Provider>
  );
}
