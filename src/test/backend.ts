import { emit } from '@tauri-apps/api/event';
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { act, fireEvent, screen, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import type {
  Account,
  Agent,
  AgentPage,
  Talk,
  AiAccount,
  AppState,
  Message,
  Piece,
  Project,
  Prompt,
  PullCheck,
  PullTarget,
  Settings,
  Status,
  Task,
} from '@lacrax/lib/api';
import type { AiInfo } from '@lacrax/utils/ais';

export const settings: Settings = {
  theme: 'dark',
  language: 'en',
  density: 'comfortable',
  ai: 'claude',
  model: 'opus',
  effort: '',
  permissions: 'default',
  permission_hours: 24,
  editor: 'code',
  claude: '',
  codex: '',
  gh: '',
  notify_decision: true,
  notify_done: true,
  notify_error: true,
  check_updates: true,
  stay_open: true,
  sidebar_width: 236,
  panel_width: 324,
  folded: [],
  seen: [],
};

export const project = (change: Partial<Project> = {}): Project => ({
  id: 'shop',
  name: 'shop',
  path: 'C:/repos/shop',
  is_pinned: false,
  ...change,
});

export const task = (status: Status, change: Partial<Task> = {}): Task => ({
  id: status,
  project: 'shop',
  title: `A task in ${status}`,
  is_named: true,
  status,
  decision: null,
  branch: `lacrax/${status}`,
  folder: 'C:/copies/shop',
  base: 'a1b2c3d',
  session: 'a-session',
  session_started: true,
  ai: 'claude',
  agent: '',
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
  is_seen: false,
  is_pinned: false,
  starts_at: 0,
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
  projects: [project()],
  tasks,
  agents: [],
  saved: [],
  settings,
  allowed: [],
  accounts: [],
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
    {
      id: 'opus',
      name: 'Opus 5.5',
      note: 'Best',
      efforts: ['low', 'high', 'max', 'unheard'],
      default_effort: 'high',
    },
    { id: 'haiku', name: 'Haiku 4.5', note: 'Fast', efforts: [], default_effort: '' },
    { id: 'nova', name: 'Nova 1', note: 'A new one', efforts: [], default_effort: '' },
  ],
  ...change,
});

// What each AI said the last time, as `load_state` brings it.
export const claude = (change: Partial<Account> = {}, limits: AiAccount['limits'] = []) => ({
  ai: 'claude' as const,
  account: account(change),
  limits,
});
export const codex = (change: Partial<Account> = {}, limits: AiAccount['limits'] = []) => ({
  ai: 'codex' as const,
  account: account({
    email: 'ana@example.org',
    plan: 'free',
    models: [
      {
        id: 'gpt-6-luna',
        name: 'GPT-6-Luna',
        note: 'Fast',
        efforts: ['low', 'high'],
        default_effort: 'low',
      },
      { id: 'gpt-7', name: 'GPT-7', note: 'A new one', efforts: [], default_effort: '' },
    ],
    ...change,
  }),
  limits,
});

// What is used of a plan: of the window that ends first, more than of the week
export const limits = [
  { kind: 'session', scope: '', used: 62, resets_at: Date.now() + 3600000, days: 0 },
  { kind: 'weekly_all', scope: '', used: 20, resets_at: Date.now() + 90000000, days: 0 },
];

// The programs of this PC. Without Codex, unless the test says so: the most common.
type Program = { path: string; version: string; days: number | null; error: unknown };
export const program = (version: string): Program => ({
  path: 'C:/bin/ai.exe',
  version,
  days: 0,
  error: null,
});
export const missing = (reason: string): Program => ({
  path: '',
  version: '',
  days: null,
  error: { reason, detail: '' },
});
export const programs =
  ({ claude = program('2.1.288'), codex = missing('codex_missing') } = {}) =>
  ({ ai }: { ai: 'claude' | 'codex' }) =>
    ({ claude, codex })[ai];

// One of them as the window has it, for a piece that is tested alone.
export const aiInfo = (change: Partial<AiInfo> = {}): AiInfo => ({
  id: 'claude',
  program: program('2.1.288') as AiInfo['program'],
  account: account(),
  limits: [],
  checking: false,
  updating: false,
  isOld: false,
  error: null,
  refresh: () => Promise.resolve(),
  update: () => Promise.resolve(),
  find: () => {},
  ...change,
});

export const agent = (change: Partial<Agent> = {}): Agent => ({
  id: 'mara',
  name: 'Mara',
  job: 'Texts',
  about: 'She writes the texts of the shop.',
  face: 'mara',
  ai: 'claude',
  model: 'opus',
  effort: '',
  permissions: 'default',
  is_draft: false,
  is_gone: false,
  is_waiting: false,
  is_pinned: false,
  builder: null,
  ...change,
});

export const piece = (change: Partial<Piece> = {}): Piece => ({
  kind: 'instructions',
  name: '',
  file: 'instructions.md',
  when: '',
  tools: '',
  text: 'One idea per text.',
  docs: [],
  hook: '',
  is_on: true,
  ...change,
});

export const talk = (change: Partial<Talk> = {}): Talk => ({
  asked: 'No exclamation marks',
  images: 0,
  attached: [],
  answer: 'Like this.',
  by: 'claude',
  made: [],
  stage: null,
  asked_at: 0,
  ...change,
});

export const agentPage = (change: Partial<AgentPage> = {}): AgentPage => ({
  name: 'Mara',
  job: 'Texts',
  about: 'Writes for the shop.',
  pieces: [piece()],
  suggestion: null,
  problem: null,
  is_changed: false,
  to_approve: [],
  seen: '',
  talk: [],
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
  attached: [],
  denied: null,
  allowed: false,
  waiting: null,
  error: false,
  live: false,
  unfinished: false,
  ...change,
});

export const emptyPrompt: Prompt = {
  text: '',
  images: [],
  attached: [],
  ai: 'claude',
  agent: '',
  model: 'opus',
  effort: '',
  permissions: 'default',
};

// The page of the project of every test, and from it the first of its tasks, if it has any
export function goToTasks() {
  const shop = screen.queryByRole('button', { name: /^shop/ });
  if (!shop) return;
  fireEvent.click(shop);
  const list = screen.queryByRole('region', { name: /^(Tasks|Tareas)$/ });
  if (list) fireEvent.click(within(list).getAllByRole('button')[0]!);
}

// Something of the menu that the page on screen has in its header
export async function fromHeader(person: UserEvent, line: string) {
  const header = within(screen.getByRole('main'));
  await person.click(header.getByRole('button', { name: /^More about this/ }));
  await person.click(screen.getByRole('menuitem', { name: line }));
}

type Args = Record<string, unknown>;

// Stands in for Rust: what each command answers, and a record of what the window asked for
export function backend(answers: Record<string, unknown> = {}) {
  const calls: [command: string, args: Args][] = [];
  const known: Record<string, unknown> = {
    load_state: state(),
    program_info: programs(),
    model_records: [],
    conversation: [],
    list_changes: [],
    discard_loss: { files: 1, added: 12, kept_in: '' },
    check_merge: { fit: 'ready', into: 'develop', files: [] },
    pull_offer: { repo: '', is_behind: false },
    check_pull: pullCheck(),
    pull_state: 'open',
    github_info: { state: 'ready', login: 'ana' },
    project_repos: [],
    agent_page: agentPage(),
    project_page: { pieces: [], branch: 'develop' },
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
