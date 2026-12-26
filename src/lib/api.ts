import { invoke } from '@tauri-apps/api/core';
import type {
  AgentPage,
  NewAgent,
  Ai,
  AllowedCommand,
  AppState,
  DiffLine,
  FileChange,
  Github,
  Looked,
  Loss,
  MergeCheck,
  Message,
  ModelRecord,
  Pinnable,
  ProgramInfo,
  Project,
  ProjectPage,
  ProjectRepo,
  Prompt,
  PullCheck,
  PullOffer,
  PullState,
  PullTarget,
  Said,
  Settings,
  Task,
  TrayLine,
  TrayWords,
} from './backend';

export type * from './backend';

export const api = {
  loadState: () => invoke<AppState>('load_state'),
  program: (ai: Ai) => invoke<ProgramInfo>('program_info', { ai }),
  refreshAccount: (ai: Ai) => invoke<void>('refresh_account', { ai }),
  updateProgram: (ai: Ai) => invoke<void>('update_program', { ai }),
  signIn: (ai: Ai) => invoke<void>('sign_in', { ai }),
  modelRecords: () => invoke<ModelRecord[]>('model_records'),
  addProject: (path: string) => invoke<Project>('add_project', { path }),
  removeProject: (project: string) => invoke<void>('remove_project', { project }),
  renameProject: (project: string, name: string) =>
    invoke<void>('rename_project', { project, name }),
  pin: (what: Pinnable, id: string, on: boolean) => invoke<void>('pin', { what, id, on }),
  projectPage: (project: string) => invoke<ProjectPage>('project_page', { project }),
  openProjectFile: (project: string, file: string) =>
    invoke<void>('open_project_file', { project, file }),
  buildAgent: (prompt: Prompt, own: NewAgent) => invoke<string>('build_agent', { prompt, own }),
  bringAgent: (path: string) => invoke<string>('bring_agent', { path }),
  agentPage: (agent: string) => invoke<AgentPage>('agent_page', { agent }),
  tellAgent: (agent: string, prompt: Prompt) => invoke<void>('tell_agent', { agent, prompt }),
  // What got no answer, with all that went with it.
  askAgentAgain: (agent: string, prompt: Prompt) =>
    invoke<void>('ask_agent_again', { agent, prompt }),
  stopAgent: (agent: string) => invoke<void>('stop_agent', { agent }),
  approveAgent: (agent: string, proposal: string, seen: string) =>
    invoke<void>('approve_agent', { agent, proposal, seen }),
  discardProposal: (agent: string) => invoke<void>('discard_proposal', { agent }),
  deleteAgent: (agent: string) => invoke<void>('delete_agent', { agent }),
  // The id of the new one.
  duplicateAgent: (agent: string) => invoke<string>('duplicate_agent', { agent }),
  setAgentOptions: (agent: string, ai: Ai, model: string, effort: string, permissions: string) =>
    invoke<void>('set_agent_options', { agent, ai, model, effort, permissions }),
  setAgentLook: (agent: string, name: string, job: string, face: string) =>
    invoke<void>('set_agent_look', { agent, name, job, face }),
  turnHook: (agent: string, hook: string, on: boolean) =>
    invoke<void>('turn_hook', { agent, hook, on }),
  openAgentFile: (agent: string, file: string) => invoke<void>('open_agent_file', { agent, file }),
  saveTask: (project: string, prompt: Prompt) => invoke<void>('save_task', { project, prompt }),
  forgetSaved: (saved: string) => invoke<void>('forget_saved', { saved }),
  lookAt: (paths: string[]) => invoke<Looked>('look_at', { paths }),
  create: (project: string, prompt: Prompt) => invoke<Task>('create_task', { project, prompt }),
  rename: (task: string, title: string) => invoke<void>('rename_task', { task, title }),
  deleteTask: (task: string) => invoke<void>('delete_task', { task }),
  openFolder: (task: string) => invoke<void>('open_folder', { task }),
  // At work, as the person saw it: what it asked for since then is not answered with this.
  send: (task: string, prompt: Prompt, atWork = false) =>
    invoke<void>('send_message', { task, prompt, atWork }),
  // Nothing: its agent had already read it.
  takeBack: (task: string, said: string) => invoke<Said | null>('take_back', { task, said }),
  see: (task: string) => invoke<void>('see_task', { task }),
  answer: (task: string, request: string, allow: boolean, message = '', always = false) =>
    invoke<void>('answer_permission', { task, request, allow, message, always }),
  stop: (task: string) => invoke<void>('stop_task', { task }),
  resume: (task: string, prompt: Prompt, otherwise: string) =>
    invoke<void>('resume_task', { task, prompt, otherwise }),
  waitForLimit: (task: string, prompt: Prompt, otherwise: string) =>
    invoke<void>('wait_for_limit', { task, prompt, otherwise }),
  checkMerge: (task: string) => invoke<MergeCheck>('check_merge', { task }),
  merge: (task: string, into: string) => invoke<void>('merge_task', { task, into }),
  github: () => invoke<Github>('github_info'),
  signInGithub: () => invoke<void>('sign_in_github'),
  projectRepos: () => invoke<ProjectRepo[]>('project_repos'),
  pullOffer: (task: string) => invoke<PullOffer>('pull_offer', { task }),
  checkPull: (task: string) => invoke<PullCheck>('check_pull', { task }),
  pullState: (task: string) => invoke<PullState | null>('pull_state', { task }),
  publish: (task: string, seen: PullTarget, title: string, text: string) =>
    invoke<void>('publish_task', { task, seen, title, text }),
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
  openProjectFolder: (project: string) => invoke<void>('open_project_folder', { project }),
  openLink: (url: string) => invoke<void>('open_link', { url }),
  saveSettings: (settings: Settings) => invoke<void>('save_settings', { settings }),
  revokeCommand: (p: AllowedCommand) => invoke<void>('revoke_command', { ...p }),
  checkUpdate: () => invoke<string | null>('check_update'),
  notify: (words: { task: string; project: string; title: string; body: string }) =>
    invoke<void>('notify', words),
  downloadUpdate: () => invoke<void>('download_update'),
  installUpdate: (task: string) => invoke<void>('install_update', { task }),
  dismissNews: () => invoke<void>('dismiss_news'),
  updateTray: (words: TrayWords) => invoke<void>('update_tray', { words }),
  trayWords: () => invoke<TrayWords | null>('tray_words'),
  fitTrayMenu: (height: number) => invoke<void>('fit_tray_menu', { height }),
  closeTrayMenu: () => invoke<void>('close_tray_menu'),
  pressTray: (line: TrayLine) => invoke<void>('press_tray', { line }),
  stayOpen: () => invoke<void>('stay_open'),
  quit: () => invoke<void>('quit'),
  diagnosis: () => invoke<string>('diagnosis'),
};
