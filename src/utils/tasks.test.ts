import { verbaly } from 'verbaly/app';
import { expect, test } from 'vitest';
import type { Message, Status } from '@lacrax/lib/api';
import { task } from '@lacrax/test/backend';
import { isActive, isClosed, modelName, needsYou, requestTitle, verbFor } from './tasks';

const { t } = verbaly;
const STATUSES: Status[] = [
  'queued',
  'running',
  'permission',
  'question',
  'review',
  'stopped',
  'done',
  'cancelled',
];

test('every status needs the person, works or is closed', () => {
  const those = (is: (x: ReturnType<typeof task>) => boolean) =>
    STATUSES.filter((status) => is(task(status)));
  expect(those(needsYou)).toEqual(['permission', 'question', 'review', 'stopped']);
  expect(those(isActive)).toEqual(['queued', 'running', 'permission']);
  expect(those(isClosed)).toEqual(['done', 'cancelled']);
});

test('a model is named as people know it', () => {
  const name = (actual_model: string, model = 'opus') =>
    modelName(t, task('running', { actual_model, model }));
  expect(name('claude-opus-5-6')).toBe('Opus 5.6');
  expect(name('claude-haiku-4-5-20251001')).toBe('Haiku 4.5');
  expect(name('claude-sonnet-6-20270101')).toBe('Sonnet 6');
  expect(name('')).toBe('Opus');
  expect(name('some-other-model')).toBe('some-other-model');
  expect(name('', '')).toBe('Default');
});

test('a request is announced by what it wants to do', () => {
  expect(requestTitle(t, { kind: 'command' })).toBe('Wants to run a command');
  expect(requestTitle(t, { kind: 'web_page' })).toBe('Wants to open a web page');
  expect(requestTitle(t, {})).toBe('Wants to use a tool');
});

test('an action that was denied is never told as done', () => {
  const action = (change: Partial<Message>): Message => ({
    kind: 'action',
    text: 'rm all',
    verb: 'run',
    result: '',
    images: 0,
    denied: null,
    error: false,
    live: false,
    ...change,
  });
  expect(verbFor(t, action({ live: true }))).toBe('Runs');
  expect(verbFor(t, action({}))).toBe('Ran');
  expect(verbFor(t, action({ denied: 'person', error: true }))).toBe('Asked');
});
