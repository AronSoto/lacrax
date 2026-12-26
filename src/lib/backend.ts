// Written by `pnpm types` from the types that src-tauri/src/desktop/contract.rs lists

export type Ai = 'claude' | 'codex';

export type Project = {
  id: string;
  // The one of its folder, until the person gives it another.
  name: string;
  path: string;
  is_pinned: boolean;
};

export type Pinnable = 'agent' | 'project' | 'task';

export type Status =
  | 'queued'
  | 'running'
  | 'permission'
  | 'question'
  | 'review'
  | 'stopped'
  | 'limit'
  | 'idle'
  | 'done'
  | 'cancelled';

export type Task = {
  id: string;
  // Empty: it is a chat, with no project, no copy and no branch.
  project: string;
  title: string;
  // Its AI or the person gave it its title. Until then, it is what was asked for.
  is_named: boolean;
  status: Status;
  // What the person is asked for, depending on the status.
  decision: Decision | null;
  branch: string;
  folder: string;
  base: string;
  session: string;
  session_started: boolean;
  // Who does it, from its first instruction to the last.
  ai: Ai;
  // The agent of the person that does it, if it is not the AI as it comes.
  agent: string;
  model: string;
  actual_model: string;
  effort: string;
  permissions: string;
  tokens: number;
  // Those that changed. One that is not text counts no lines.
  files: number;
  added: number;
  removed: number;
  created_at: number;
  // When it entered this status.
  since: number;
  // The person had it in front since then.
  is_seen: boolean;
  is_pinned: boolean;
  // In the queue, it does not start before this moment: its AI has no plan left until then.
  starts_at: number;
  // The branch that the person had open when it was created.
  started_from: string;
  // The branch of the person that already has its work, if there is one.
  merged_into: string;
  // The person threw its work away: only what was said is left.
  discarded: boolean;
  // The address of its pull request, open or not. Empty: it never had one.
  pull_request: string;
  // The last thing its agent did, while it works. It is not in the history.
  doing: Doing | null;
};

export type Agent = {
  id: string;
  name: string;
  // In a word or two, what it is for.
  job: string;
  about: string;
  // What its face is drawn from.
  face: string;
  // The one that does its tasks.
  ai: Ai;
  model: string;
  effort: string;
  permissions: string;
  // Nobody has created it yet: it takes no tasks.
  is_draft: boolean;
  // It was deleted. Its name and its face stay in the tasks it did.
  is_gone: boolean;
  // It has something for the person to look at.
  is_waiting: boolean;
  is_pinned: boolean;
  // The AI that is putting it together, or changing it, right now.
  builder: Ai | null;
};

export type SavedTask = {
  id: string;
  name: string;
  instruction: string;
  project: string;
  ai: Ai;
  // Empty: that AI, as it comes.
  agent: string;
};

export type Settings = {
  theme: string;
  language: string;
  density: string;
  // Who does the new tasks. The model and the effort are its own.
  ai: Ai;
  model: string;
  effort: string;
  permissions: string;
  permission_hours: number;
  editor: string;
  claude: string;
  codex: string;
  // GitHub CLI, when it is not where it is looked for.
  gh: string;
  notify_decision: boolean;
  notify_done: boolean;
  notify_error: boolean;
  check_updates: boolean;
  // Closing the window leaves Lacrax next to the clock.
  stay_open: boolean;
  sidebar_width: number;
  // What opens on the right of a page.
  panel_width: number;
  // The parts of the window that are folded. Not an enum: a new one would reset every setting.
  folded: Array<string>;
  // What was explained already, or put away for good. Not an enum either.
  seen: Array<string>;
};

export type AllowedCommand = { project: string; command: string };

export type AppState = {
  projects: Array<Project>;
  tasks: Array<Task>;
  agents: Array<Agent>;
  // What the person keeps to ask for it again.
  saved: Array<SavedTask>;
  settings: Settings;
  allowed: Array<AllowedCommand>;
  accounts: Array<AiAccount>;
  // What this version brings, until the person has seen it.
  news: News | null;
  // The task that was open when an update closed the window.
  reopen: string | null;
  version: string;
};

export type AiAccount = { ai: Ai; account: Account | null; limits: Array<Limit> };

export type SpentLimit = { limit: Limit };

export type ImageAttachment = { mime: string; data: string };

export type Attached = {
  name: string;
  // Where it was. What is read of a file is the copy that went with its message.
  path: string;
  is_folder: boolean;
};

export type Looked = { images: Array<ImageAttachment>; attached: Array<Attached> };

export type Prompt = {
  text: string;
  images: Array<ImageAttachment>;
  // Files and folders of the person. Only their paths count.
  attached: Array<Attached>;
  // Only for a new task: one that goes on keeps its own.
  ai: Ai;
  // The same: who does it, if it is not the AI as it comes.
  agent: string;
  model: string;
  effort: string;
  permissions: string;
};

export type Said = { text: string; images: Array<ImageAttachment>; attached: Array<Attached> };

export type Review = { summary: string };

export type Notice = {
  task: string;
  title: string;
  // The name of its project.
  project: string;
  ai: Ai;
  status: Status;
  decision: Decision | null;
};

export type RequestKind =
  | 'command'
  | 'edit'
  | 'write'
  | 'delete'
  | 'changes'
  | 'read'
  | 'web_page'
  | 'web_search'
  | 'plan'
  | 'tool';

export type PermissionRequest = {
  id: string;
  kind: RequestKind;
  // What is being approved, whole: a command, a change or an address.
  code: string;
  detail: string;
  // The same in a few words, for a notice.
  subject: string;
  // An edit that changes every match in the file, and not only the one it shows.
  everywhere: boolean;
  // The folder where a command would run, when it is not the copy of the task.
  outside: string;
  // Only for commands: lets this exact one be remembered.
  command: string | null;
};

export type Denier = 'person' | 'time';

export type Question = { question: string; options: Array<string> };

export type Account = {
  signed_in: boolean;
  email: string;
  // "Max", "Team"... Empty when it pays by use.
  plan: string;
  models: Array<Model>;
};

export type Model = {
  // What it is asked for by: "opus".
  id: string;
  name: string;
  // What its AI says of it, in English.
  note: string;
  efforts: Array<string>;
  // The one it works with when nobody chooses. Empty: it takes none, or nobody knows.
  default_effort: string;
};

export type Limit = {
  // "session", "weekly_all" or whatever an AI adds.
  kind: string;
  // When it is only of one model, which.
  scope: string;
  // From 0 to 100.
  used: number;
  // In milliseconds, or 0 if it was not said.
  resets_at: number;
  // How many days it lasts, when neither its kind nor its name say it.
  days: number;
};

export type ModelRecord = {
  // As it names itself: "claude-opus-5-6".
  model: string;
  tasks: number;
  first_try: number;
};

export type MessageKind = 'user' | 'text' | 'action' | 'said';

export type Verb =
  'read' | 'edit' | 'write' | 'delete' | 'run' | 'search' | 'open' | 'delegate' | 'use' | 'propose';

export type Doing = { verb: Verb; text: string };

export type News = {
  version: string;
  // The Highlights of its release, in English.
  notes: string;
};

export type Message = {
  kind: MessageKind;
  text: string;
  // Only for an action.
  verb: Verb | null;
  result: string;
  // How many images the person attached.
  images: number;
  // The files and the folders that went with them.
  attached: Array<Attached>;
  // Who did not allow it. What the person asked for is in `result`.
  denied: Denier | null;
  // The person was asked for it, and let it through.
  allowed: boolean;
  // Its agent has not read it yet: with this, the person can take it back.
  waiting: string | null;
  error: boolean;
  live: boolean;
  // Its turn ended before it did.
  unfinished: boolean;
};

export type FileChange = { path: string; added: number; removed: number };

export type DiffLine = {
  // "+", "-", " " or "@" where another part of the file starts.
  sign: '+' | '-' | ' ' | '@';
  n: number | null;
  text: string;
};

export type Fit = 'ready' | 'merged' | 'placed' | 'clash' | 'changed' | 'in_the_way' | 'no_branch';

export type MergeCheck = {
  fit: Fit;
  // The branch that the person has open.
  into: string;
  // Those that stop it.
  files: Array<string>;
};

export type Loss = {
  files: number;
  added: number;
  // The branch of the person that has all of it right now, if there is one.
  kept_in: string;
};

export type Connection = 'ready' | 'signed_out' | 'missing';

export type Github = {
  state: Connection;
  // Whose account it is.
  login: string;
};

export type PullTarget = {
  // The account that signs it.
  login: string;
  // "owner/name", as it is called today.
  repo: string;
  // Anybody can read what goes there.
  is_public: boolean;
  // The branch it asks to enter.
  base: string;
  // The one that is already open for this branch. Empty: there is none.
  url: string;
};

export type PullState = 'open' | 'closed' | 'merged';

export type PullOffer = {
  // "owner/name", where it would go. Empty: its project is not on GitHub.
  repo: string;
  // It has one, and its branch has something that was not uploaded.
  is_behind: boolean;
};

export type PullCheck = {
  target: PullTarget;
  // What its agent said at the end: the text it starts with.
  text: string;
  // The commits of the person that go with it, since GitHub does not have them yet.
  own_commits: number;
  // The project checks something before each push, and Lacrax does not run it.
  skips_hook: boolean;
};

export type ProjectRepo = {
  project: string;
  // "owner/name", or empty when it is not on GitHub.
  repo: string;
};

export type Reason =
  | 'unexpected'
  | 'home_unavailable'
  | 'history_error'
  | 'history_unreadable'
  | 'history_damaged'
  | 'history_newer'
  | 'history_backup'
  | 'history_migration'
  | 'project_missing'
  | 'project_not_saved'
  | 'project_in_use'
  | 'task_missing'
  | 'task_empty'
  | 'task_busy'
  | 'task_open'
  | 'task_not_prepared'
  | 'task_not_deleted'
  | 'prompt_empty'
  | 'prompt_not_saved'
  | 'image_type'
  | 'image_damaged'
  | 'attached_too_big'
  | 'attached_not_text'
  | 'attached_too_long'
  | 'permission_mode'
  | 'request_gone'
  | 'file_not_saved'
  | 'file_unreadable'
  | 'file_outside'
  | 'file_too_big'
  | 'file_binary'
  | 'git_missing'
  | 'git_failed'
  | 'not_a_repo'
  | 'repo_without_commits'
  | 'worktree_failed'
  | 'work_not_saved'
  | 'branch_missing'
  | 'branch_in_use'
  | 'git_too_old'
  | 'no_branch_open'
  | 'other_branch_open'
  | 'merge_clash'
  | 'folder_changed'
  | 'files_in_the_way'
  | 'merge_failed'
  | 'work_discarded'
  | 'github_missing'
  | 'github_signed_out'
  | 'github_silent'
  | 'github_failed'
  | 'not_on_github'
  | 'repo_hidden'
  | 'repo_read_only'
  | 'keys_in_branch'
  | 'pull_changed'
  | 'branch_taken'
  | 'push_failed'
  | 'pull_failed'
  | 'claude_missing'
  | 'claude_moved'
  | 'claude_not_opened'
  | 'claude_silent'
  | 'claude_error'
  | 'claude_signed_out'
  | 'claude_not_updated'
  | 'codex_missing'
  | 'codex_moved'
  | 'codex_not_opened'
  | 'codex_silent'
  | 'codex_error'
  | 'codex_signed_out'
  | 'codex_unguarded'
  | 'agent_missing'
  | 'agent_busy'
  | 'agent_draft'
  | 'agent_unclear'
  | 'agent_invalid'
  | 'agent_unsafe'
  | 'agent_changed'
  | 'process_closed'
  | 'stopped_by_person'
  | 'editor_missing'
  | 'link_invalid'
  | 'link_failed'
  | 'notice_failed'
  | 'update_unknown'
  | 'update_gone'
  | 'update_offline'
  | 'update_unsigned'
  | 'update_failed';

export type Problem = {
  reason: Reason;
  // What the system or an AI answered, as it came.
  detail: string;
};

export type ProgramInfo = {
  path: string;
  version: string;
  // How many days ago it brought this version, when that is up to it and not to its app.
  days: number | null;
  error: Problem | null;
};

export type PieceKind = 'instructions' | 'rule' | 'skill' | 'helper' | 'hook' | 'server';

export type Doc = { path: string; text: string };

export type Piece = {
  kind: PieceKind;
  // As its file calls it. Empty for the instructions, which need no name.
  name: string;
  file: string;
  // When it is read, the files that a rule is for, or the event of a hook.
  when: string;
  // Only for a hook: the tools it looks at. Empty: all of them.
  tools: string;
  // What it says or, if it acts by itself, what it runs.
  text: string;
  // What it brings to be read when it is needed.
  docs: Array<Doc>;
  // Only a hook of an agent can be off, and by this it is known.
  hook: string;
  is_on: boolean;
};

export type FileEdit = {
  // Empty when what changes is its name, or what is said of it.
  file: string;
  // Each line behind its sign, as in the changes of a task.
  lines: string;
};

export type Suggestion = { id: string; edits: Array<FileEdit> };

export type Made = {
  kind: PieceKind | null;
  // Empty for the instructions, which need no name.
  name: string;
  is_gone: boolean;
};

export type NewAgent = {
  name: string;
  job: string;
  face: string;
  // The one that will do its tasks. Who builds it is chosen apart.
  ai: Ai;
  model: string;
  effort: string;
  permissions: string;
};

export type Stage = 'thinking' | { writing: PieceKind } | 'checking';

export type Talk = {
  asked: string;
  // How many images went with it, and the files and folders.
  images: number;
  attached: Array<Attached>;
  answer: string;
  by: Ai;
  // What it wrote for this, in its order.
  made: Array<Made>;
  // What it is with. Nothing: it is over.
  stage: Stage | null;
  asked_at: number;
};

export type AgentPage = {
  // How it would be called, also while its AI is still writing the rest.
  name: string;
  job: string;
  about: string;
  pieces: Array<Piece>;
  suggestion: Suggestion | null;
  problem: Problem | null;
  // Somebody changed by hand what acts by itself: until it is approved, it takes no tasks.
  is_changed: boolean;
  // All that would act by itself after saying yes, if it is not what was approved already.
  to_approve: Array<Piece>;
  // The same, word by word: a yes is only for this.
  seen: string;
  talk: Array<Talk>;
};

export type ProjectPage = {
  pieces: Array<Piece>;
  // The branch that the person has open.
  branch: string;
};

export type TrayPlan = {
  ai: Ai;
  name: string;
  // From 0 to 1.
  used: number | null;
  words: string;
  // "muted", "amber" or "red".
  tone: string;
};

export type TrayWords = {
  // With the mouse on the icon.
  tip: string;
  // "dark" or "light": that of Lacrax, which may not be the one of Windows.
  theme: string;
  // The one they are written in, for a screen reader to choose its voice.
  language: string;
  // How many tasks wait for the person. Empty with none, and then the icon has no piece.
  waiting: string;
  open: string;
  new_task: string;
  plans: Array<TrayPlan>;
  // Empty: there is no new version ready to go in.
  update: string;
  quit: string;
};

export type TrayLine = 'open' | 'new_task' | 'ais' | 'update' | 'quit';

export type Cue = 'open' | 'new_task' | 'ais' | 'update' | 'leaving' | 'stays';
// What the person is asked for: which fields come depends on the status of the task
export type Decision = Partial<PermissionRequest & Question & Review & SpentLimit & Problem>;
