import { invoke } from '@tauri-apps/api/core';
import type { Problem, Reason } from './problems';

export type Status =
  'queued' | 'running' | 'permission' | 'question' | 'review' | 'stopped' | 'done' | 'cancelled';
export interface Project {
  id: string;
  name: string;
  path: string;
}
export interface Decision {
  id?: string;
  kind?: string;
  code?: string;
  detail?: string;
  subject?: string;
  command?: string | null;
  question?: string;
  options?: string[];
  summary?: string;
  reason?: Reason;
}
export interface Task {
  id: string;
  project: string;
  title: string;
  status: Status;
  decision: Decision | null;
  branch: string;
  folder: string;
  model: string;
  actual_model: string;
  effort: string;
  permissions: string;
  tokens: number;
  added: number;
  removed: number;
  created_at: number;
  since: number;
}
export interface Settings {
  theme: string;
  language: string;
  density: string;
  model: string;
  effort: string;
  permissions: string;
  max_running: number;
  permission_hours: number;
  editor: string;
  claude: string;
  notify_decision: boolean;
  notify_done: boolean;
  notify_error: boolean;
  check_updates: boolean;
  sidebar_width: number;
  details_width: number;
}
export interface Usage {
  five_hour: number;
  five_hour_resets_at: number;
  weekly: number;
  weekly_resets_at: number;
}
export interface AllowedCommand {
  project: string;
  command: string;
}
export interface AppState {
  projects: Project[];
  tasks: Task[];
  settings: Settings;
  allowed: AllowedCommand[];
  usage: Usage | null;
  version: string;
}
export interface Message {
  kind: 'user' | 'text' | 'action';
  text: string;
  verb: string;
  result: string;
  images: number;
  denied: '' | 'person' | 'time';
  error: boolean;
  live: boolean;
}
export interface FileChange {
  path: string;
  added: number;
  removed: number;
}
export interface DiffLine {
  sign: '+' | '-' | ' ' | '@';
  n: number | null;
  text: string;
}
export interface ImageAttachment {
  mime: string;
  data: string;
}
export interface Prompt {
  text: string;
  images: ImageAttachment[];
  model: string;
  effort: string;
  permissions: string;
}
export interface ClaudeInfo {
  path: string;
  version: string;
  error: Problem | null;
}
export interface Notice {
  task: string;
  title: string;
  status: Status;
  decision: Decision | null;
}
export interface ExternalSession {
  folder: string;
  status: string;
}

export const api = {
  loadState: () => invoke<AppState>('load_state'),
  claude: () => invoke<ClaudeInfo>('claude_info'),
  addProject: (path: string) => invoke<Project>('add_project', { path }),
  create: (project: string, prompt: Prompt) => invoke<Task>('create_task', { project, prompt }),
  send: (task: string, prompt: Prompt) => invoke<void>('send_message', { task, prompt }),
  answer: (task: string, request: string, allow: boolean, message = '', always = false) =>
    invoke<void>('answer_permission', { task, request, allow, message, always }),
  stop: (task: string) => invoke<void>('stop_task', { task }),
  resume: (task: string, text: string) => invoke<void>('resume_task', { task, text }),
  close: (task: string, done: boolean) => invoke<void>('close_task', { task, done }),
  conversation: (task: string) => invoke<Message[]>('conversation', { task }),
  changes: (task: string) => invoke<FileChange[]>('list_changes', { task }),
  diff: (task: string, path: string) => invoke<DiffLine[]>('file_diff', { task, path }),
  files: (task: string) => invoke<string[]>('list_files', { task }),
  read: (task: string, path: string) => invoke<string>('read_file', { task, path }),
  openEditor: (task: string) => invoke<void>('open_editor', { task }),
  openLink: (url: string) => invoke<void>('open_link', { url }),
  saveSettings: (settings: Settings) => invoke<void>('save_settings', { settings }),
  revokeCommand: (p: AllowedCommand) => invoke<void>('revoke_command', { ...p }),
  externalSessions: () => invoke<ExternalSession[]>('external_sessions'),
  checkUpdate: () => invoke<string | null>('check_update'),
  notify: (task: string, title: string, body: string) =>
    invoke<void>('notify', { task, title, body }),
  installUpdate: () => invoke<void>('install_update'),
};
