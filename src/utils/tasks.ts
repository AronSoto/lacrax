import type { Decision, Message, Prompt, RequestKind, Status, Task, Verb } from '@lacrax/lib/api';
import type { T } from '@lacrax/lib/i18n';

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

// Its agent is alive: at work, or waiting for a permission.
export const hasAgent = (t: Task) => t.status === 'running' || t.status === 'permission';

export const isClosed = (t: Task) => t.status === 'done' || t.status === 'cancelled';

// By its files: an image adds no lines. The tasks of before only have those.
export const hasChanges = (t: Task) => t.files + t.added + t.removed > 0;

// Closed, with changes that are in its branch.
export const hasWork = (t: Task) => isClosed(t) && !t.discarded && hasChanges(t);

// "https://github.com/ana/shop/pull/12" is "ana/shop#12".
export const pullName = (url: string) =>
  url.replace(/^https:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\/(\d+).*$/, '$1#$2');

const NAMED = 3;
export function fileList(t: T, files: string[]) {
  const named = files.slice(0, NAMED).join(', ');
  const more = files.length - NAMED;
  return more > 0 ? t`${named} and ${more} more` : named;
}

export const emptyPrompt = (o: Pick<Prompt, 'model' | 'effort' | 'permissions'>): Prompt => ({
  text: '',
  images: [],
  model: o.model,
  effort: o.effort,
  permissions: o.permissions,
});

export const joinPrompts = (before: Prompt, after: Prompt): Prompt => ({
  ...before,
  text: [before.text, after.text].filter((text) => text.trim()).join('\n\n'),
  images: [...before.images, ...after.images],
});

// "claude-haiku-4-5-20251001" becomes "Haiku 4.5".
export function modelLabel(model: string) {
  const p = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(model);
  return p ? `${p[1]![0]!.toUpperCase()}${p[1]!.slice(1)} ${p[2]}${p[3] ? '.' + p[3] : ''}` : model;
}

// What answered or, before it does, what it was asked for: "opus" becomes "Opus".
export const modelName = (t: T, { model, actual_model }: Task) =>
  modelLabel(actual_model) || `${model.slice(0, 1).toUpperCase()}${model.slice(1)}` || t`Default`;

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
export const verbs = (t: T): Record<Verb, [now: string, done: string]> => ({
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

// A denied action never happened: it was asked. And of one that was cut short nobody knows.
export const verbFor = (t: T, x: Message) =>
  x.denied ? t`Asked` : verbs(t)[x.verb ?? 'use'][x.live || x.unfinished ? 0 : 1];

const OF_A_FILE: Verb[] = ['read', 'edit', 'write'];

function doingLine(t: T, { verb, text }: NonNullable<Task['doing']>) {
  const what = OF_A_FILE.includes(verb) ? text.split(/[\\/]/).pop() : text;
  return `${verbs(t)[verb][0]} ${what}`.trim();
}

// The second line of a task in the queue: what it needs and where, or what its agent is on.
export function taskLine(t: T, x: Task, project: string): string {
  switch (x.status) {
    case 'permission':
      return t`Permission in ${project}`;
    case 'question':
      return t`Question in ${project}`;
    case 'review':
      return t`To review in ${project}`;
    case 'stopped':
      return t`Stopped in ${project}`;
    case 'running':
      return x.doing ? doingLine(t, x.doing) : t`Thinking…`;
    case 'queued':
      return t`Waits its turn in ${project}`;
    case 'done':
    case 'cancelled': {
      const { merged_into } = x;
      if (x.discarded) return t`Discarded in ${project}`;
      if (merged_into) return t`Already in ${merged_into}`;
      if (x.pull_request) return t`Its PR is on GitHub`;
      if (x.status === 'cancelled') return t`Cancelled in ${project}`;
      return hasWork(x) ? t`In its branch, ${project}` : t`Done in ${project}`;
    }
  }
}
