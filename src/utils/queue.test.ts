import { expect, test } from 'vitest';
import type { Status } from '@lacrax/lib/api';
import { task } from '@lacrax/test/backend';
import { queue } from './queue';

const NOON = new Date('2026-12-23T12:00:00');
const at = (status: Status, hoursAgo: number, id = `${status} ${hoursAgo}`) =>
  task(status, { id, since: NOON.getTime() - hoursAgo * 3600000 });
const shown = (tasks: ReturnType<typeof at>[], view: 'inbox' | 'history' = 'inbox') =>
  queue(tasks, view, 0, NOON).map((group) => [group.id, group.tasks.map((x) => x.id)]);

test('what waits for the person comes first, and the one that waits longest on top', () => {
  const tasks = [at('running', 1), at('review', 1), at('permission', 5), at('stopped', 2)];
  expect(shown(tasks)).toEqual([
    ['waiting', ['permission 5', 'stopped 2', 'review 1']],
    ['working', ['running 1']],
  ]);
});

test('the inbox keeps what was closed today, and the history everything', () => {
  const tasks = [at('done', 40), at('done', 3), at('cancelled', 1), at('queued', 1)];
  expect(shown(tasks)).toEqual([
    ['working', ['queued 1']],
    ['today', ['cancelled 1', 'done 3']],
  ]);
  expect(shown(tasks, 'history')).toEqual([['closed', ['cancelled 1', 'done 3', 'done 40']]]);
});

test('what was thrown away, or put away, is only in the history', () => {
  const thrown = { ...at('cancelled', 1), discarded: true };
  const tasks = [thrown, at('done', 2), at('done', 4)];
  expect(shown(tasks)).toEqual([['today', ['done 2', 'done 4']]]);
  const cleared = NOON.getTime() - 3 * 3600000;
  const left = queue(tasks, 'inbox', cleared, NOON).flatMap((group) => group.tasks);
  expect(left.map((x) => x.id)).toEqual(['done 2']);
  expect(shown(tasks, 'history')).toEqual([['closed', ['cancelled 1', 'done 2', 'done 4']]]);
});

test('a chat is in the inbox only while it waits for something', () => {
  const chat = (status: Status, id: string) => ({ ...at(status, 1, id), project: '' });
  const tasks = [chat('idle', 'read'), chat('permission', 'asks')];
  expect(shown(tasks)).toEqual([['waiting', ['asks']]]);
  expect(shown(tasks, 'history')).toEqual([['chats', ['read', 'asks']]]);
});

test('with nothing to show there are no empty groups', () => {
  expect(shown([])).toEqual([]);
  expect(shown([at('done', 40)])).toEqual([]);
});
