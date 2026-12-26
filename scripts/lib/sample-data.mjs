// What the backend answers in the screenshots, which are in English like the README
const MINUTE = 60000;
const now = Date.now();

const DOING = {
  d: { verb: 'edit', text: 'src/covers/compress.ts' },
  e: { verb: 'run', text: 'npm test export' },
};

// Who does each task, when it is not an AI as it comes
const CREW = { a: 'bruno', c: 'noa' };

const agent = (id, name, job, about, look) => ({
  id,
  name,
  job,
  about,
  face: `${id} ${look}`,
  ai: 'claude',
  model: 'opus',
  effort: '',
  permissions: 'default',
  is_draft: false,
  is_gone: false,
  is_waiting: false,
  is_pinned: false,
  builder: null,
});

const task = (id, project, title, status, branch, model, minutes, counts, decision = null) => ({
  id,
  project,
  title,
  is_named: true,
  status,
  branch: branch && `lacrax/${branch}`,
  ai: model.startsWith('gpt') ? 'codex' : 'claude',
  agent: CREW[id] ?? '',
  model: model.startsWith('gpt') ? model : model.split('-')[1],
  actual_model: model,
  files: counts[0] ? 2 : 0,
  added: counts[0],
  removed: counts[1],
  tokens: counts[2],
  decision,
  effort: '',
  permissions: 'default',
  folder: '',
  created_at: now - (minutes + 75) * MINUTE,
  since: now - minutes * MINUTE,
  // Of those that ended, only the one of today is news
  is_seen: minutes > 90,
  is_pinned: false,
  starts_at: 0,
  started_from: 'develop',
  merged_into: '',
  discarded: false,
  pull_request: '',
  doing: DOING[id] ?? null,
});
const OPUS = 'claude-opus-5-6';
const SONNET = 'claude-sonnet-5-6';
const HAIKU = 'claude-haiku-5-5';
const LUNA = 'gpt-6-luna';

const permission = {
  id: 's',
  kind: 'command',
  code: 'npm run migrate -- --env local',
  subject: 'npm run migrate -- --env local',
  detail: 'Applies migration 014 to the local database',
  command: 'npm run migrate -- --env local',
};
const question = {
  question: 'Does the buy button go to the cart or straight to checkout?',
  options: ['To the cart', 'Straight to checkout'],
};
const review = {
  summary: 'The filter now remembers the dates when you change pages. I added a test.',
};

const message = (kind, text, verb = null, live = false) => ({
  kind,
  text,
  verb,
  result: '',
  images: 0,
  attached: [],
  denied: null,
  allowed: false,
  waiting: null,
  error: false,
  live,
  unfinished: false,
});

const models = (...all) =>
  all.map(([id, name]) => ({
    id,
    name,
    note: '',
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    default_effort: 'medium',
  }));

export const sampleAnswers = {
  load_state: {
    projects: [
      { id: 'l', name: 'landing', path: '', is_pinned: false },
      { id: 'p', name: 'customer-panel', path: '', is_pinned: false },
      { id: 't', name: 'store-api', path: '', is_pinned: false },
    ],
    tasks: [
      task(
        'a',
        't',
        'Save the shipping status of each order',
        'permission',
        'shipping-status',
        OPUS,
        22,
        [9, 0, 0],
        permission,
      ),
      task(
        'b',
        'l',
        'Rework the pricing section',
        'question',
        'new-pricing',
        SONNET,
        9,
        [41, 27, 96000],
        question,
      ),
      task(
        'c',
        'p',
        'The date filter clears when changing pages',
        'review',
        'date-filter',
        SONNET,
        4,
        [89, 12, 121000],
        review,
      ),
      task('d', 'l', 'Compress the cover photos', 'running', 'cover-photos', LUNA, 12, [0, 0, 0]),
      task('e', 'p', 'Export customers to Excel', 'running', 'export-to-excel', OPUS, 3, [0, 0, 0]),
      task('f', '', 'What an index does in SQL', 'idle', '', HAIKU, 95, [0, 0, 0]),
      task('g', '', 'A note to ask for an invoice', 'idle', '', LUNA, 1500, [0, 0, 0]),
    ],
    agents: [
      agent(
        'bruno',
        'Bruno',
        'Backend',
        'Works on the server, and never on real data.',
        'hair=2 glasses=0 beard=1',
      ),
      agent(
        'noa',
        'Noa',
        'Tests',
        'Fixes nothing without a test that fails first.',
        'hair=14 glasses=0 beard=0',
      ),
    ],
    saved: [],
    settings: {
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
    },
    allowed: [],
    news: null,
    reopen: null,
    version: '0.1.0',
    accounts: [
      {
        ai: 'claude',
        account: {
          signed_in: true,
          email: 'someone@example.com',
          plan: 'Max',
          models: models(
            ['opus', 'Opus 5.6'],
            ['sonnet', 'Sonnet 5.6'],
            ['fable', 'Fable 5.2'],
            ['haiku', 'Haiku 5.5'],
          ),
        },
        limits: [
          { kind: 'session', scope: '', used: 34, resets_at: now + 7200000, days: 0 },
          { kind: 'weekly_all', scope: '', used: 21, resets_at: now + 260000000, days: 0 },
        ],
      },
      {
        ai: 'codex',
        account: {
          signed_in: true,
          email: 'someone@example.com',
          plan: 'plus',
          models: models([LUNA, 'GPT-6-Luna'], ['gpt-5.6-luna', 'GPT-5.6-Luna']),
        },
        limits: [{ kind: 'session', scope: '', used: 82, resets_at: now + 5400000, days: 0 }],
      },
    ],
  },
  program_info: { path: '', version: '2.1.355', days: 0, error: null },
  model_records: [
    { model: OPUS, tasks: 13, first_try: 11 },
    { model: HAIKU, tasks: 9, first_try: 6 },
    { model: LUNA, tasks: 4, first_try: 3 },
  ],
  discard_loss: { files: 2, added: 89, kept_in: '' },
  check_merge: { fit: 'ready', into: 'develop', files: [] },
  pull_offer: { repo: 'acme/customer-panel', is_behind: false },
  check_pull: {
    target: {
      login: 'someone',
      repo: 'acme/customer-panel',
      is_public: false,
      base: 'develop',
      url: '',
    },
    text: review.summary,
    own_commits: 0,
    skips_hook: false,
  },
  agent_page: {
    name: 'Bruno',
    job: 'Database',
    about: '',
    pieces: [
      {
        kind: 'instructions',
        name: '',
        file: 'instructions.md',
        when: '',
        tools: '',
        text: '- Every change of the schema is a new migration, with its test.\n- Say what happens if it has to go back.',
        docs: [],
        hook: '',
        is_on: true,
      },
    ],
    suggestion: null,
    problem: null,
    is_changed: false,
    to_approve: [],
    seen: '',
    talk: [],
  },
  project_page: { pieces: [], branch: 'develop' },
  pull_state: 'open',
  github_info: { state: 'ready', login: 'someone' },
  project_repos: [
    { project: 'l', repo: '' },
    { project: 'p', repo: 'acme/customer-panel' },
    { project: 't', repo: 'acme/store-api' },
  ],
  conversation: [
    message('user', 'I need to save whether an order is pending, shipped or delivered.'),
    message('action', 'db/schema.sql', 'read'),
    message('action', 'db/migrations/014_shipping_status.sql', 'write'),
    message('action', 'src/orders/model.ts', 'edit'),
    message('action', 'npm test', 'run'),
    message('action', 'npm run migrate -- --env local', 'run', true),
  ],
  list_changes: [
    { path: 'db/migrations/014_shipping_status.sql', added: 6, removed: 0 },
    { path: 'src/orders/model.ts', added: 3, removed: 0 },
  ],
  file_diff: [],
  list_files: [],
  read_file: '',
};
