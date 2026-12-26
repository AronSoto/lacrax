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
import { AppContext, type DialogName, useApp } from '@lacrax/state/context';
import { classes } from '@lacrax/utils/classes';
import { RELEASES } from '@lacrax/utils/links';
import { explain, type Problem } from '@lacrax/utils/problems';
import { uncover } from './cover';
import { useAppState } from './useAppState';
import styles from './App.module.css';

export function App() {
  const t = useT();
  const { value, pageKey, dialog, setDialog, notice, error, setError } = useAppState();
  const isReady = !!value || !!error;
  useEffect(() => {
    if (isReady) void uncover();
  }, [isReady]);

  if (!value) {
    return (
      <div className={styles.app}>
        <TitleBar />
        {error ? (
          <NotOpened error={error} />
        ) : (
          <EmptyState role="status">{t`Opening Lacrax…`}</EmptyState>
        )}
      </div>
    );
  }
  const { sidebar_width } = value.settings;
  return (
    <AppContext.Provider value={value}>
      <div className={styles.app}>
        <TitleBar />
        <div className={styles.body}>
          <Sidebar width={sidebar_width} />
          {!value.folded && (
            <ResizeHandle
              name={t`Width of the sidebar`}
              value={sidebar_width}
              min={190}
              max={360}
              onChange={(n) => value.updateSettings({ sidebar_width: n })}
              onFold={value.toggleSidebar}
            />
          )}
          <div className={styles.sheet}>
            {error && <Failure error={error} onClose={() => setError(null)} />}
            <NewsCard />
            <Page pageKey={pageKey} />
          </div>
        </div>
        <Toast className={styles.toast}>{notice}</Toast>
      </div>
      <Tips />
      <ItemMenu />
      <OpenDialog name={dialog} onClose={() => setDialog('')} />
    </AppContext.Provider>
  );
}

// There is no history to work with, and so no app: why, and what can be done about it.
function NotOpened({ error }: { error: Problem }) {
  const t = useT();
  const [isTelling, setIsTelling] = useState(false);
  return (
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
  );
}

// The last thing that failed, over the page, which goes on.
function Failure({ error, onClose }: { error: Problem; onClose: () => void }) {
  const t = useT();
  return (
    <div className={classes(styles.error, 'appears')} role="alert">
      <TriangleAlert size={16} className="red" aria-hidden />
      <span className="grow selectable">{explain(t, error)}</span>
      <IconButton name={t`Close notice`} onClick={onClose}>
        <X size={16} />
      </IconButton>
    </div>
  );
}

// What is on the sheet. Until its agent, its project or its task is found, the start.
function Page({ pageKey }: { pageKey: number }) {
  const app = useApp();
  const { view, place, selected } = app;
  const agent = view === 'agent' && app.agent(place);
  const project = view === 'project' && app.project(place);
  if (view === 'chats') return <Chats />;
  if (view === 'ais') return <AiView />;
  if (view === 'task' && selected) return <TaskView key={selected.id} task={selected} />;
  if (view === 'new-agent') return <NewAgent key={pageKey} />;
  if (agent) return <AgentView key={pageKey} agent={agent} />;
  if (project) return <ProjectView key={pageKey} project={project} />;
  return <Home key={pageKey} />;
}

function OpenDialog({ name, onClose }: { name: DialogName; onClose: () => void }) {
  switch (name) {
    case 'settings':
      return <SettingsDialog first="general" onClose={onClose} />;
    case 'connections':
      return <SettingsDialog first="connections" onClose={onClose} />;
    case 'leaving':
      return <LeaveDialog onClose={onClose} />;
    case 'palette':
      return <CommandPalette onClose={onClose} />;
    default:
      return null;
  }
}
