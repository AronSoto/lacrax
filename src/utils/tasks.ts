import type { Decision, Message, Prompt, RequestKind, Status, Task, Verb } from '@lacrax/lib/api';
import type { T } from '@lacrax/lib/i18n';
import { aiNames } from './ais';
import { formatMoment } from './format';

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
  limit: t`Limit reached`,
  done: t`Done`,
  cancelled: t`Cancelled`,
});

export const needsYou = (t: Task) =>
  ['permission', 'question', 'review', 'stopped', 'limit'].includes(t.status);

export const isActive = (t: Task) => ['queued', 'running', 'permission'].includes(t.status);

// In the queue until its AI has plan left again.
export const waitsForLimit = (t: Task) => t.status === 'queued' && t.starts_at > 0;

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

export const emptyPrompt = (
  o: Pick<Prompt, 'ai' | 'model' | 'effort' | 'permissions'>,
): Prompt => ({
  text: '',
  images: [],
  ai: o.ai,
  agent: '',
  model: o.model,
  effort: o.effort,
  permissions: o.permissions,
});

export const joinPrompts = (before: Prompt, after: Prompt): Prompt => ({
  ...before,
  text: [before.text, after.text].filter((text) => text.trim()).join('\n\n'),
  images: [...before.images, ...after.images],
});

// "claude-haiku-4-5-20251001" becomes "Haiku 4.5", and "gpt-6-luna", "GPT-6-Luna".
export function modelLabel(model: string) {
  if (model.startsWith('gpt-'))
    return `GPT${model.slice(3).replace(/-[a-z]/g, (x) => x.toUpperCase())}`;
  const p = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(model);
  return p ? `${p[1]![0]!.toUpperCase()}${p[1]!.slice(1)} ${p[2]}${p[3] ? '.' + p[3] : ''}` : model;
}

// What answered or, before it does, what it was asked for: "opus" becomes "Opus".
export function modelName(t: T, { model, actual_model }: Task) {
  const asked = modelLabel(model);
  return (
    modelLabel(actual_model) || `${asked.slice(0, 1).toUpperCase()}${asked.slice(1)}` || t`Default`
  );
}

const requests = (t: T, who: string): Record<RequestKind, string> => ({
  command: t`${who} wants to run a command`,
  edit: t`${who} wants to edit a file`,
  write: t`${who} wants to write a file`,
  delete: t`${who} wants to delete a file`,
  changes: t`${who} wants to change several files`,
  read: t`${who} wants to read a file`,
  web_page: t`${who} wants to open a web page`,
  web_search: t`${who} wants to search the web`,
  plan: t`${who} proposes a plan and asks to start`,
  tool: t`${who} wants to use a tool`,
});
export const requestTitle = (t: T, d: Decision, who: string) => requests(t, who)[d.kind ?? 'tool'];

const EDITS: (RequestKind | undefined)[] = ['edit', 'write', 'delete', 'changes'];
export const isEdit = (d: Decision) => EDITS.includes(d.kind);

// Present tense while it runs, past once done.
export const verbs = (t: T): Record<Verb, [now: string, done: string]> => ({
  read: [t`Reads`, t`Read`],
  edit: [t`Edits`, t`Edited`],
  write: [t`Writes`, t`Wrote`],
  delete: [t`Deletes`, t`Deleted`],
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

export const OF_A_FILE: Verb[] = ['read', 'edit', 'write', 'delete'];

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
    case 'limit': {
      const name = aiNames[x.ai];
      return t`Limit reached on ${name}`;
    }
    case 'running':
      return x.doing ? doingLine(t, x.doing) : t`Thinking…`;
    case 'queued': {
      const [name, moment] = [aiNames[x.ai], formatMoment(x.starts_at)];
      return waitsForLimit(x)
        ? t`Waits for ${name} until ${moment}`
        : t`Waits its turn in ${project}`;
    }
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
