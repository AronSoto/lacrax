import { verbaly } from 'verbaly/app';
import { expect, test } from 'vitest';
import type { Message, Status } from '@lacrax/lib/api';
import { message, task } from '@lacrax/test/backend';
import { isActive, isClosed, modelName, needsYou, requestTitle, taskLine, verbFor } from './tasks';

const { t } = verbaly;
const STATUSES: Status[] = [
  'queued',
  'running',
  'permission',
  'question',
  'review',
  'stopped',
  'limit',
  'done',
  'cancelled',
];

test('every status needs the person, works or is closed', () => {
  const those = (is: (x: ReturnType<typeof task>) => boolean) =>
    STATUSES.filter((status) => is(task(status)));
  expect(those(needsYou)).toEqual(['permission', 'question', 'review', 'stopped', 'limit']);
  // What only ended stops asking for them once they have opened it.
  expect(needsYou(task('review', { is_seen: true }))).toBe(false);
  expect(needsYou(task('stopped', { is_seen: true }))).toBe(true);
  expect(those(isActive)).toEqual(['queued', 'running', 'permission']);
  expect(those(isClosed)).toEqual(['done', 'cancelled']);
});

test('a model is named as people know it', () => {
  const name = (actual_model: string, model = 'opus') =>
    modelName(t, task('running', { actual_model, model }));
  expect(name('claude-opus-5-6')).toBe('Opus 5.6');
  expect(name('claude-haiku-4-5-20251001')).toBe('Haiku 4.5');
  expect(name('claude-sonnet-6-20270101')).toBe('Sonnet 6');
  expect(name('gpt-5.6-luna')).toBe('GPT-5.6-Luna');
  expect(name('', 'gpt-6-luna')).toBe('GPT-6-Luna');
  expect(name('')).toBe('Opus');
  expect(name('some-other-model')).toBe('some-other-model');
  expect(name('', '')).toBe('Default');
});

test('a request is announced by what it wants to do', () => {
  expect(requestTitle(t, { kind: 'command' }, 'Mara')).toBe('Mara wants to run a command');
  expect(requestTitle(t, { kind: 'web_page' }, 'Claude')).toBe('Claude wants to open a web page');
  expect(requestTitle(t, {}, 'Claude')).toBe('Claude wants to use a tool');
});

test('a task says in its line what it needs and where, or what its agent is on', () => {
  const line = (...of: Parameters<typeof task>) => taskLine(t, task(...of), 'shop');
  expect(line('permission')).toBe('Permission in shop');
  expect(line('question')).toBe('Question in shop');
  expect(line('review')).toBe('To review in shop');
  expect(line('stopped')).toBe('Stopped in shop');
  expect(line('queued')).toBe('Starting…');
  expect(line('running')).toBe('Thinking…');
  // A file is known by its name; a command is told as it is
  expect(line('running', { doing: { verb: 'edit', text: 'src/a/cart.ts' } })).toBe('Edits cart.ts');
  expect(line('running', { doing: { verb: 'run', text: 'node a/b.js' } })).toBe('Runs node a/b.js');
  expect(line('done', { added: 1 })).toBe('In its branch, shop');
  expect(line('done')).toBe('Done in shop');
  expect(line('cancelled', { added: 1 })).toBe('Cancelled in shop');
  expect(line('done', { added: 1, merged_into: 'develop' })).toBe('Already in develop');
  expect(line('cancelled', { discarded: true })).toBe('Discarded in shop');
});

test('an action that was denied is never told as done', () => {
  const action = (change: Partial<Message>) =>
    message({ kind: 'action', text: 'rm all', verb: 'run', ...change });
  expect(verbFor(t, action({ live: true }))).toBe('Runs');
  expect(verbFor(t, action({}))).toBe('Ran');
  expect(verbFor(t, action({ unfinished: true }))).toBe('Runs');
  expect(verbFor(t, action({ denied: 'person', error: true }))).toBe('Asked');
});
