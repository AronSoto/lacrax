import type { Decision, Message, Prompt, RequestKind, Status, Task, Verb } from './api';
import type { T } from './i18n';
import { explain, toProblem } from './problems';

export const MODEL_NAMES: Record<string, string> = {
  opus: 'Opus',
  sonnet: 'Sonnet',
  haiku: 'Haiku',
};

export const models = (t: T) => [
  { id: 'opus', name: 'Opus', note: t`For long or difficult work` },
  { id: 'sonnet', name: 'Sonnet', note: t`A balance between quality and usage` },
  { id: 'haiku', name: 'Haiku', note: t`The fastest, for simple tasks` },
];

export const efforts = (t: T) =>
  [
    ['', t`Normal effort`],
    ['low', t`Low effort`],
    ['medium', t`Medium effort`],
    ['high', t`High effort`],
  ] as const;

export const permissionModes = (t: T) =>
  [
    ['default', t`Ask for permission`],
    ['acceptEdits', t`Accept edits`],
    ['plan', t`Plan only`],
  ] as const;

export const statusLabels = (t: T): Record<Status, string> => ({
  queued: t`Queued`,
  running: t`In progress`,
  permission: t`Permission`,
  question: t`Question`,
  review: t`Review`,
  stopped: t`Stopped`,
  done: t`Done`,
  cancelled: t`Cancelled`,
});

export const needsYou = (t: Task) =>
  ['permission', 'question', 'review', 'stopped'].includes(t.status);

export const isActive = (t: Task) => ['queued', 'running', 'permission'].includes(t.status);

export const isClosed = (t: Task) => t.status === 'done' || t.status === 'cancelled';

export const emptyPrompt = (o: Pick<Prompt, 'model' | 'effort' | 'permissions'>): Prompt => ({
  text: '',
  images: [],
  model: o.model,
  effort: o.effort,
  permissions: o.permissions,
});

// "claude-haiku-4-5-20251001" becomes "Haiku 4.5".
export function modelName(t: T, task: Task) {
  const p = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(task.actual_model);
  if (p) return `${p[1]![0]!.toUpperCase()}${p[1]!.slice(1)} ${p[2]}${p[3] ? '.' + p[3] : ''}`;
  return MODEL_NAMES[task.model] ?? (task.actual_model || t`Default`);
}

const requests = (t: T): Record<RequestKind, string> => ({
  command: t`Wants to run a command`,
  edit: t`Wants to edit a file`,
  write: t`Wants to write a file`,
  read: t`Wants to read a file`,
  web_page: t`Wants to open a web page`,
  web_search: t`Wants to search the web`,
  plan: t`Proposes a plan and asks to start`,
  tool: t`Wants to use a tool`,
});
export const requestTitle = (t: T, d: Decision) => requests(t)[d.kind ?? 'tool'];

export const isEdit = (d: Decision) => d.kind === 'edit' || d.kind === 'write';

// Present tense while it runs, past once done.
const verbs = (t: T): Record<Verb, [now: string, done: string]> => ({
  read: [t`Reads`, t`Read`],
  edit: [t`Edits`, t`Edited`],
  write: [t`Writes`, t`Wrote`],
  run: [t`Runs`, t`Ran`],
  search: [t`Searches`, t`Searched`],
  open: [t`Opens`, t`Opened`],
  delegate: [t`Delegates`, t`Delegated`],
  use: [t`Uses`, t`Used`],
  propose: [t`Proposes a plan`, t`Proposed a plan`],
});

// A denied action never happened: it was asked.
export const verbFor = (t: T, x: Message) =>
  x.denied ? t`Asked` : verbs(t)[x.verb ?? 'use'][x.live ? 0 : 1];

// The second line of a task in the queue: what it needs, or what its agent is on.
export function taskLine(t: T, x: Task): string {
  const d = x.decision ?? {};
  const label = statusLabels(t)[x.status];
  switch (x.status) {
    case 'permission':
      return d.subject ? `${label}: ${d.subject}` : label;
    case 'question':
      return d.question ? `${label}: ${d.question}` : label;
    case 'review':
      return x.added + x.removed ? `${label}: +${x.added} −${x.removed}` : label;
    case 'stopped':
      return `${label}: ${explain(t, toProblem(d))}`;
    case 'running':
      return x.doing ? `${verbs(t)[x.doing.verb][0]} ${x.doing.text}`.trim() : t`Thinking…`;
    case 'queued':
      return t`Waiting for a free slot`;
    default:
      return label;
  }
}

// The second part of a Windows notice; the first is the title of the task.
export function noticeText(t: T, status: Status, d: Decision) {
  const lines: Partial<Record<Status, (string | undefined)[]>> = {
    permission: [requestTitle(t, d), d.subject],
    question: [t`Has a question`, d.question],
    review: [t`Finished and waits for your review`],
    stopped: [t`It stopped`, explain(t, toProblem(d))],
  };
  return (lines[status] ?? []).filter(Boolean).join('\n').slice(0, 220);
}
