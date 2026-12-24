import { emit } from '@tauri-apps/api/event';
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { act } from '@testing-library/react';
import type {
  Account,
  AppState,
  Message,
  Prompt,
  PullCheck,
  PullTarget,
  Settings,
  Status,
  Task,
} from '@lacrax/lib/api';

export const settings: Settings = {
  theme: 'dark',
  language: 'en',
  density: 'comfortable',
  model: 'opus',
  effort: '',
  permissions: 'default',
  max_running: 4,
  permission_hours: 24,
  editor: 'code',
  claude: '',
  gh: '',
  notify_decision: true,
  notify_done: true,
  notify_error: true,
  check_updates: true,
  stay_open: true,
  sidebar_width: 236,
  queue_width: 340,
  folded: ['elsewhere'],
};

export const task = (status: Status, change: Partial<Task> = {}): Task => ({
  id: status,
  project: 'shop',
  title: `A task in ${status}`,
  status,
  decision: null,
  branch: `lacrax/${status}`,
  folder: 'C:/copies/shop',
  base: 'a1b2c3d',
  session: 'a-session',
  session_started: true,
  model: 'opus',
  actual_model: 'claude-opus-5-6',
  effort: '',
  permissions: 'default',
  tokens: 1200,
  files: 0,
  added: 0,
  removed: 0,
  created_at: Date.now() - 3600000,
  since: Date.now() - 120000,
  started_from: 'develop',
  merged_into: '',
  discarded: false,
  pull_request: '',
  doing: null,
  ...change,
});

export const permission = (change: Partial<Task> = {}) =>
  task('permission', {
    decision: {
      id: 'request-1',
      kind: 'command',
      code: 'npm run migrate',
      detail: 'Applies the migration',
      command: 'npm run migrate',
    },
    ...change,
  });

export const state = (tasks: Task[] = [], change: Partial<AppState> = {}): AppState => ({
  projects: [{ id: 'shop', name: 'shop', path: 'C:/repos/shop' }],
  tasks,
  settings,
  allowed: [],
  account: null,
  limits: [],
  news: null,
  reopen: null,
  version: '0.1.0',
  ...change,
});

export const account = (change: Partial<Account> = {}): Account => ({
  signed_in: true,
  email: 'ana@example.com',
  plan: 'Max',
  models: [
    { id: 'opus', name: 'Opus 5.5', note: 'Best', efforts: ['low', 'high', 'max', 'unheard'] },
    { id: 'haiku', name: 'Haiku 4.5', note: 'Fast', efforts: [] },
    { id: 'nova', name: 'Nova 1', note: 'A new one', efforts: [] },
  ],
  ...change,
});

export const pullCheck = (
  change: Partial<PullCheck> = {},
  target: Partial<PullTarget> = {},
): PullCheck => ({
  target: {
    login: 'ana',
    repo: 'ana/shop',
    is_public: false,
    base: 'develop',
    url: '',
    ...target,
  },
  text: 'The cart keeps its prices.',
  own_commits: 0,
  skips_hook: false,
  ...change,
});

export const message = (change: Partial<Message> = {}): Message => ({
  kind: 'text',
  text: '',
  verb: null,
  result: '',
  images: 0,
  denied: null,
  error: false,
  live: false,
  unfinished: false,
  ...change,
});

export const emptyPrompt: Prompt = {
  text: '',
  images: [],
  model: 'opus',
  effort: '',
  permissions: 'default',
};

type Args = Record<string, unknown>;

// Stands in for Rust: what each command answers, and a record of what the window asked for
export function backend(answers: Record<string, unknown> = {}) {
  const calls: [command: string, args: Args][] = [];
  const known: Record<string, unknown> = {
    load_state: state(),
    claude_info: { path: 'C:/bin/claude.exe', version: '2.1.288', error: null },
    model_records: [],
    conversation: [],
    list_changes: [],
    external_sessions: [],
    discard_loss: { files: 1, added: 12, kept_in: '' },
    check_merge: { fit: 'ready', into: 'develop', files: [] },
    pull_offer: { repo: '', is_behind: false },
    check_pull: pullCheck(),
    pull_state: 'open',
    github_info: { state: 'ready', login: 'ana' },
    project_repos: [],
    ...answers,
  };
  mockWindows('main');
  mockIPC(
    (command, args) => {
      calls.push([command, (args ?? {}) as Args]);
      const answer = known[command] ?? null;
      return typeof answer === 'function' ? answer(args) : answer;
    },
    { shouldMockEvents: true },
  );
  return {
    answer: (command: string, value: unknown) => void (known[command] = value),
    asked: (command: string) => calls.filter(([name]) => name === command).map(([, args]) => args),
    tell: (event: string, payload?: unknown) => act(() => emit(event, payload)),
  };
}

// What a failed command rejects with
export const failure =
  (reason: string, detail = '') =>
  () => {
    throw { reason, detail };
  };
