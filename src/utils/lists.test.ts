import { expect, test } from 'vitest';
import type { Status } from '@lacrax/lib/api';
import { task } from '@lacrax/test/backend';
import { leavesOf, listOf } from './lists';

const NOON = new Date('2026-12-23T12:00:00').getTime();
const at = (status: Status, hoursAgo: number, id = `${status} ${hoursAgo}`) => {
  const since = NOON - hoursAgo * 3600000;
  return task(status, { id, since, created_at: since });
};
const names = (tasks: ReturnType<typeof at>[]) => tasks.map((x) => x.id);

test('whoever cannot go on comes first, then what ended, what works and what is closed', () => {
  const seen = { ...at('review', 9), id: 'seen', is_seen: true };
  const tasks = [at('done', 1), seen, at('running', 1), at('review', 6), at('permission', 5)];
  expect(names(listOf([...tasks, at('stopped', 2), at('cancelled', 40)]))).toEqual([
    'permission 5',
    'stopped 2',
    'review 6',
    'running 1',
    'seen',
    'done 1',
    'cancelled 40',
  ]);
});

test('under a project is all that is alive, and the last ones that were closed', () => {
  const tasks = [at('done', 1), at('done', 2), at('done', 3), at('running', 9), at('review', 4)];
  const under = (open?: string, most = 3) => names(leavesOf(tasks, open, most));
  expect(under()).toEqual(['done 1', 'review 4', 'running 9']);
  expect(under(undefined, 1), 'never hides one that is alive').toEqual(['review 4', 'running 9']);
  expect(under('done 3'), 'nor the open one').toEqual(['done 3', 'review 4', 'running 9']);
});
