import { useT } from '@verbaly/react';
import { TriangleAlert, X } from 'lucide-react';
import { useEffect } from 'react';
import { ResizeHandle } from '../components/ResizeHandle';
import { AiView } from '../features/ais/AiView';
import { NothingHere } from '../features/inbox/NothingHere';
import { Queue } from '../features/inbox/Queue';
import { SettingsDialog } from '../features/settings/SettingsDialog';
import { CommandPalette } from '../features/shell/CommandPalette';
import { NewsCard } from '../features/shell/NewsCard';
import { Sidebar } from '../features/shell/Sidebar';
import { TitleBar } from '../features/shell/TitleBar';
import { NewTaskDialog } from '../features/task/NewTaskDialog';
import { TaskView } from '../features/task/TaskView';
import { api } from '../lib/api';
import { explain } from '../lib/problems';
import { AppContext } from './context';
import { uncover } from './cover';
import { useAppState } from './useAppState';

const RELEASES = 'https://github.com/AronSoto/lacrax/releases';

export function App() {
  const t = useT();
  const { value, dialog, setDialog, notice, error, setError } = useAppState();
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
  const { groups, selected, settings } = value;
  return (
    <AppContext.Provider value={value}>
      <div className={`app ${settings.density}`}>
        <TitleBar />
        <div className="body">
          <Sidebar width={settings.sidebar_width} />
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
            <NewsCard />
            {value.view === 'ais' ? (
              <AiView />
            ) : groups.length > 0 && selected ? (
              <div className="body">
                <Queue width={settings.queue_width} />
                <ResizeHandle
                  name={t`Width of the list`}
                  value={settings.queue_width}
                  min={240}
                  max={520}
                  onChange={(n) => value.updateSettings({ queue_width: n })}
                />
                <TaskView key={selected.id} task={selected} />
              </div>
            ) : (
              <NothingHere />
            )}
          </div>
        </div>
        <div className="toast" role="status">
          {notice}
        </div>
      </div>
      {dialog === 'new-task' && <NewTaskDialog onClose={() => setDialog('')} />}
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog('')} />}
      {dialog === 'palette' && <CommandPalette onClose={() => setDialog('')} />}
    </AppContext.Provider>
  );
}
