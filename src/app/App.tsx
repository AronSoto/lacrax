import { useT } from '@verbaly/react';
import { TriangleAlert, X } from 'lucide-react';
import { useEffect } from 'react';
import { ResizeHandle } from '../components/ResizeHandle';
import { InboxView } from '../features/inbox/InboxView';
import { TaskDetails } from '../features/inbox/TaskDetails';
import { SettingsDialog } from '../features/settings/SettingsDialog';
import { CommandPalette } from '../features/shell/CommandPalette';
import { Sidebar } from '../features/shell/Sidebar';
import { TitleBar } from '../features/shell/TitleBar';
import { NewTaskDialog } from '../features/task/NewTaskDialog';
import { TaskView } from '../features/task/TaskView';
import { api } from '../lib/api';
import { useMedia } from '../lib/hooks';
import { explain } from '../lib/problems';
import { isActive } from '../lib/tasks';
import { AppContext } from './context';
import { uncover } from './cover';
import { useAppState } from './useAppState';

const RELEASES = 'https://github.com/AronSoto/lacrax/releases';

export function App() {
  const t = useT();
  const { value, openTab, setOpenTab, dialog, setDialog, notice, error, setError } = useAppState();
  const isWide = useMedia('(min-width: 1001px)');
  const isReady = !!value || !!error;
  useEffect(() => {
    if (isReady) void uncover();
  }, [isReady]);

  if (!value) {
    return (
      <div className="app">
        <TitleBar />
        <div className="empty" role={error ? 'alert' : 'status'}>
          {error ? (
            <>
              <h2>{t`Lacrax could not open`}</h2>
              <p className="selectable">{explain(t, error)}</p>
              {(error.reason === 'history_newer' || error.reason === 'history_migration') && (
                <button className="button primary" onClick={() => void api.openLink(RELEASES)}>
                  {t`See the versions`}
                </button>
              )}
            </>
          ) : (
            t`Opening Lacrax…`
          )}
        </div>
      </div>
    );
  }
  const { claude, settings, tasks } = value;
  const task = openTab && tasks.find((x) => x.id === openTab.id);
  const active = tasks.filter((x) => isActive(x) && x.status !== 'queued').length;
  return (
    <AppContext.Provider value={value}>
      <div className={`app ${settings.density}`}>
        <TitleBar />
        <div className="body">
          <Sidebar width={settings.sidebar_width} inTask={!!task} />
          <ResizeHandle
            name={t`Width of the sidebar`}
            value={settings.sidebar_width}
            min={190}
            max={360}
            onChange={(n) => value.updateSettings({ sidebar_width: n })}
          />
          <div className="main-area">
            {error && (
              <div className="error-banner" role="alert">
                <TriangleAlert size={16} className="red" aria-hidden />
                <span className="grow selectable">{explain(t, error)}</span>
                <button
                  className="icon-button"
                  aria-label={t`Close notice`}
                  onClick={() => setError(null)}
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
                name={t`Width of the details`}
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
                : t`Claude Code is not available`
              : t`Looking for Claude Code…`}
          </span>
          <span>{t`${active} of ${settings.max_running} agents running`}</span>
          <span role="status">{notice}</span>
        </footer>
      </div>
      {dialog === 'new-task' && <NewTaskDialog onClose={() => setDialog('')} />}
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog('')} />}
      {dialog === 'palette' && <CommandPalette onClose={() => setDialog('')} />}
    </AppContext.Provider>
  );
}
