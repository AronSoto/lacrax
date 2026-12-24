import { invoke } from '@tauri-apps/api/core';
import type {
  AllowedCommand,
  AppState,
  ClaudeInfo,
  DiffLine,
  ExternalSession,
  FileChange,
  Loss,
  MergeCheck,
  Message,
  ModelRecord,
  Project,
  Prompt,
  Settings,
  Task,
} from './backend';

export type * from './backend';

export const api = {
  loadState: () => invoke<AppState>('load_state'),
  claude: () => invoke<ClaudeInfo>('claude_info'),
  refreshAccount: () => invoke<void>('refresh_account'),
  signIn: () => invoke<void>('sign_in'),
  modelRecords: () => invoke<ModelRecord[]>('model_records'),
  addProject: (path: string) => invoke<Project>('add_project', { path }),
  create: (project: string, prompt: Prompt) => invoke<Task>('create_task', { project, prompt }),
  send: (task: string, prompt: Prompt) => invoke<void>('send_message', { task, prompt }),
  answer: (task: string, request: string, allow: boolean, message = '', always = false) =>
    invoke<void>('answer_permission', { task, request, allow, message, always }),
  stop: (task: string) => invoke<void>('stop_task', { task }),
  resume: (task: string, prompt: Prompt, otherwise: string) =>
    invoke<void>('resume_task', { task, prompt, otherwise }),
  checkMerge: (task: string) => invoke<MergeCheck>('check_merge', { task }),
  merge: (task: string, into: string) => invoke<void>('merge_task', { task, into }),
  loss: (task: string) => invoke<Loss>('discard_loss', { task }),
  discard: (task: string) => invoke<void>('discard_task', { task }),
  close: (task: string, done: boolean) => invoke<void>('close_task', { task, done }),
  conversation: (task: string) => invoke<Message[]>('conversation', { task }),
  changes: (task: string) => invoke<FileChange[]>('list_changes', { task }),
  diff: (task: string, path: string) => invoke<DiffLine[]>('file_diff', { task, path }),
  files: (task: string) => invoke<string[]>('list_files', { task }),
  read: (task: string, path: string) => invoke<string>('read_file', { task, path }),
  openEditor: (task: string) => invoke<void>('open_editor', { task }),
  openProject: (project: string) => invoke<void>('open_project', { project }),
  openLink: (url: string) => invoke<void>('open_link', { url }),
  saveSettings: (settings: Settings) => invoke<void>('save_settings', { settings }),
  revokeCommand: (p: AllowedCommand) => invoke<void>('revoke_command', { ...p }),
  externalSessions: () => invoke<ExternalSession[]>('external_sessions'),
  checkUpdate: () => invoke<string | null>('check_update'),
  notify: (words: { task: string; project: string; title: string; body: string }) =>
    invoke<void>('notify', words),
  downloadUpdate: () => invoke<void>('download_update'),
  installUpdate: (task: string) => invoke<void>('install_update', { task }),
  dismissNews: () => invoke<void>('dismiss_news'),
};
