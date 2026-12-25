import { createContext, useContext } from 'react';
import type { Agent, AppState, Github, Project, Settings, Task } from '@lacrax/lib/api';
import type { AiInfo } from '@lacrax/utils/ais';
import type { Problem } from '@lacrax/utils/problems';
import type { Group, ViewName } from '@lacrax/utils/queue';

export type TabName = 'conversation' | 'changes' | 'files';
// The parts of the sidebar that fold on their own, and each project in it.
export type SectionName = 'agents' | 'projects' | 'chats' | `project ${string}`;

// The program of GitHub on this PC, asked only when something needs it.
export interface GithubCheck {
  info: Github | null;
  error: Problem | null;
  running: boolean;
  refresh: () => Promise<void>;
}

export interface AppValue extends AppState {
  ais: AiInfo[];
  github: GithubCheck;
  theme: 'dark' | 'light';
  // The sidebar is only its icons: the person chose it, or the window is narrow.
  folded: boolean;
  toggleSidebar: () => void;
  toggleSection: (section: SectionName) => void;
  view: ViewName;
  // Whose page it is, when it is the one of an agent or of a project.
  place: string;
  // The list on the left, and the one of its tasks that is open.
  groups: Group[];
  selected: Task | undefined;
  tab: TabName;
  showView: (view: ViewName) => void;
  // Where a chat or a task begins, with its box ready to write.
  goHome: () => void;
  openPlace: (view: 'agent' | 'project', id: string) => void;
  // From anywhere: the task, or the chat, with the whole sheet.
  openTask: (id: string) => void;
  // In the page that is open, next to its list. With a tab, that part of it.
  showTask: (id: string, tab?: TabName) => void;
  // This one is settled: opens the next one that waits, unless the person already left it.
  goOn: (from: string) => void;
  // The task that has just been done, whose work can go to the folder of the person. Empty: none.
  offerMerge: (task: string) => void;
  // The version of Lacrax that is here, ready to go in. Empty: none.
  newVersion: string;
  offerVersion: (version: string) => void;
  project: (id: string) => Project | undefined;
  // Also one that was deleted: its tasks still say who did them.
  agent: (id: string) => Agent | undefined;
  updateSettings: (change: Partial<Settings>) => void;
  // Runs a backend action. If it fails, shows why and returns false.
  run: (action: () => Promise<unknown>, notice?: string) => Promise<boolean>;
  // Nothing: the person changed their mind, or it could not be added.
  addProject: () => Promise<Project | undefined>;
  openDialog: (dialog: DialogName) => void;
  reload: () => Promise<void>;
}

// "connections" is the settings, open in that section, and "leaving", what quitting asks.
export type DialogName = '' | 'new-agent' | 'settings' | 'connections' | 'palette' | 'leaving';

export const AppContext = createContext<AppValue | null>(null);

export const useApp = () => useContext(AppContext)!;
