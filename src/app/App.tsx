import { useT } from '@verbaly/react';
import { TriangleAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@lacrax/components/ui/Button';
import { EmptyState } from '@lacrax/components/ui/EmptyState';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { ResizeHandle } from '@lacrax/components/ui/ResizeHandle';
import { Tips } from '@lacrax/components/ui/Tips';
import { Toast } from '@lacrax/components/ui/Toast';
import { AgentView } from '@lacrax/features/agents/page/AgentView';
import { NewAgent } from '@lacrax/features/agents/create/NewAgent';
import { AiView } from '@lacrax/features/ais/AiView';
import { Chats } from '@lacrax/features/chats/Chats';
import { Home } from '@lacrax/features/home/Home';
import { ItemMenu } from '@lacrax/features/menu/ItemMenu';
import { ProjectView } from '@lacrax/features/projects/ProjectView';
import { DiagnosisDialog } from '@lacrax/features/settings/DiagnosisDialog';
import { SettingsDialog } from '@lacrax/features/settings/SettingsDialog';
import { CommandPalette } from '@lacrax/features/shell/CommandPalette';
import { LeaveDialog } from '@lacrax/features/shell/LeaveDialog';
import { NewsCard } from '@lacrax/features/shell/NewsCard';
import { Sidebar } from '@lacrax/features/shell/Sidebar';
import { TitleBar } from '@lacrax/features/shell/TitleBar';
import { TaskView } from '@lacrax/features/task/TaskView';
import { api } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { RELEASES } from '@lacrax/utils/links';
import { explain } from '@lacrax/utils/problems';
import { AppContext } from '@lacrax/state/context';
import { uncover } from './cover';
import { useAppState } from './useAppState';
import styles from './App.module.css';

export function App() {
  const t = useT();
  const { value, pageKey, dialog, setDialog, notice, error, setError } = useAppState();
  const [isTelling, setIsTelling] = useState(false);
  const isReady = !!value || !!error;
  useEffect(() => {
    if (isReady) void uncover();
  }, [isReady]);

  if (!value) {
    return (
      <div className={styles.app}>
        <TitleBar />
        {error ? (
          <EmptyState role="alert" title={t`Lacrax could not open`}>
            <p className="selectable">{explain(t, error)}</p>
            <div className={styles.choices}>
              {(error.reason === 'history_newer' || error.reason === 'history_migration') && (
                <Button variant="primary" onClick={() => void api.openLink(RELEASES)}>
                  {t`See the versions`}
                </Button>
              )}
              <Button onClick={() => setIsTelling(true)}>{t`Copy a diagnosis`}</Button>
            </div>
            {isTelling && <DiagnosisDialog onClose={() => setIsTelling(false)} />}
          </EmptyState>
        ) : (
          <EmptyState role="status">{t`Opening Lacrax…`}</EmptyState>
        )}
      </div>
    );
  }
  const { selected, settings } = value;
  const agent = value.view === 'agent' ? value.agent(value.place) : undefined;
  const project = value.view === 'project' ? value.project(value.place) : undefined;
  return (
    <AppContext.Provider value={value}>
      <div className={styles.app}>
        <TitleBar />
        <div className={styles.body}>
          <Sidebar width={settings.sidebar_width} />
          {!value.folded && (
            <ResizeHandle
              name={t`Width of the sidebar`}
              value={settings.sidebar_width}
              min={190}
              max={360}
              onChange={(n) => value.updateSettings({ sidebar_width: n })}
              onFold={value.toggleSidebar}
            />
          )}
          <div className={styles.sheet}>
            {error && (
              <div className={classes(styles.error, 'appears')} role="alert">
                <TriangleAlert size={16} className="red" aria-hidden />
                <span className="grow selectable">{explain(t, error)}</span>
                <IconButton name={t`Close notice`} onClick={() => setError(null)}>
                  <X size={16} />
                </IconButton>
              </div>
            )}
            <NewsCard />
            {value.view === 'chats' ? (
              <Chats />
            ) : value.view === 'ais' ? (
              <AiView />
            ) : value.view === 'task' && selected ? (
              <TaskView key={selected.id} task={selected} />
            ) : value.view === 'new-agent' ? (
              <NewAgent key={pageKey} />
            ) : agent ? (
              <AgentView key={pageKey} agent={agent} />
            ) : project ? (
              <ProjectView key={pageKey} project={project} />
            ) : (
              <Home key={pageKey} />
            )}
          </div>
        </div>
        <Toast className={styles.toast}>{notice}</Toast>
      </div>
      <Tips />
      <ItemMenu />
      {(dialog === 'settings' || dialog === 'connections') && (
        <SettingsDialog
          first={dialog === 'settings' ? 'general' : 'connections'}
          onClose={() => setDialog('')}
        />
      )}
      {dialog === 'leaving' && <LeaveDialog onClose={() => setDialog('')} />}
      {dialog === 'palette' && <CommandPalette onClose={() => setDialog('')} />}
    </AppContext.Provider>
  );
}
