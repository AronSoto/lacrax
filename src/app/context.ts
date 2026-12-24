import { createContext, useContext } from 'react';
import type {
  AppState,
  ClaudeInfo,
  ExternalSession,
  Github,
  Project,
  Settings,
  Task,
} from '@lacrax/lib/api';
import type { Problem } from '@lacrax/utils/problems';
import type { Group, ViewName } from '@lacrax/utils/queue';

export type TabName = 'conversation' | 'changes' | 'files';
// The parts of the sidebar that fold on their own.
export type SectionName = 'projects' | 'elsewhere';

// The program of GitHub on this PC, asked only when something needs it.
export interface GithubCheck {
  info: Github | null;
  error: Problem | null;
  running: boolean;
  refresh: () => Promise<void>;
}

export interface AppValue extends AppState {
  claude: ClaudeInfo | null;
  // Asking Claude for its account: it takes a few seconds.
  checkingAccount: boolean;
  accountError: Problem | null;
  refreshAccount: () => Promise<void>;
  github: GithubCheck;
  externalSessions: ExternalSession[];
  theme: 'dark' | 'light';
  // The sidebar is only its icons: the person chose it, or the window is narrow.
  folded: boolean;
  toggleSidebar: () => void;
  toggleSection: (section: SectionName) => void;
  view: ViewName;
  projectFilter: string;
  // The list on the left, and the one of its tasks that is open.
  groups: Group[];
  selected: Task | undefined;
  tab: TabName;
  showView: (view: ViewName) => void;
  filterByProject: (project: string) => void;
  // From anywhere: it changes the list if the task is not in it.
  openTask: (id: string, tab?: TabName) => void;
  // This one is settled: opens the next one that waits, unless the person already left it.
  goOn: (from: string) => void;
  // The task that has just been done, whose work can go to the folder of the person. Empty: none.
  offerMerge: (task: string) => void;
  // The version of Lacrax that is here, ready to go in. Empty: none.
  newVersion: string;
  offerVersion: (version: string) => void;
  project: (id: string) => Project | undefined;
  updateSettings: (change: Partial<Settings>) => void;
  // Runs a backend action. If it fails, shows why and returns false.
  run: (action: () => Promise<unknown>, notice?: string) => Promise<boolean>;
  addProject: () => Promise<void>;
  openDialog: (dialog: DialogName) => void;
  reload: () => Promise<void>;
  reloadClaude: () => void;
}

// "connections" is the settings, open in that section, and "leaving", what quitting asks.
export type DialogName = '' | 'new-task' | 'settings' | 'connections' | 'palette' | 'leaving';

export const AppContext = createContext<AppValue | null>(null);

export const useApp = () => useContext(AppContext)!;
