import { createContext, useContext } from 'react';
import type { AppState, ClaudeInfo, ExternalSession, Project, Settings, Task } from '../lib/api';

export type ViewName = 'inbox' | 'running' | 'history';

export type TabName = 'conversation' | 'changes' | 'files';

export interface AppValue extends AppState {
  claude: ClaudeInfo | null;
  externalSessions: ExternalSession[];
  theme: 'dark' | 'light';
  view: ViewName;
  projectFilter: string;
  selected: Task | undefined;
  showView: (view: ViewName) => void;
  filterByProject: (project: string) => void;
  select: (id: string) => void;
  openTask: (id: string, tab?: TabName) => void;
  project: (id: string) => Project | undefined;
  updateSettings: (change: Partial<Settings>) => void;
  // Runs a backend action. If it fails, shows why and returns false.
  run: (action: () => Promise<unknown>, notice?: string) => Promise<boolean>;
  addProject: () => Promise<void>;
  openDialog: (dialog: DialogName) => void;
  reload: () => Promise<void>;
  reloadClaude: () => void;
}

export type DialogName = '' | 'new-task' | 'settings' | 'palette';

export const AppContext = createContext<AppValue | null>(null);

export const useApp = () => useContext(AppContext)!;
