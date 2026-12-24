import { verbaly } from 'verbaly/app';
import { expect, test } from 'vitest';
import { applyLanguage } from '@lacrax/lib/i18n';
import { explain, type Reason, toProblem } from './problems';

test('a problem of the backend goes through as it is', () => {
  expect(toProblem({ reason: 'git_missing', detail: 'x' })).toEqual({
    reason: 'git_missing',
    detail: 'x',
  });
  expect(toProblem({ reason: 'task_busy' })).toEqual({ reason: 'task_busy', detail: '' });
});

test('anything else is shown as text, and never breaks the window', () => {
  for (const [thrown, detail] of [
    ['command not found', 'command not found'],
    [new Error('no window'), 'Error: no window'],
    [null, 'null'],
    [undefined, 'undefined'],
  ]) {
    const problem = toProblem(thrown);
    expect(problem).toEqual({ reason: 'unknown', detail });
    expect(explain(verbaly.t, problem)).toBe(detail);
  }
});

test('what the system answered is part of the explanation', () => {
  const read = (reason: Reason, detail = '') => explain(verbaly.t, { reason, detail });
  expect(read('history_backup', 'disk full')).toContain('disk full');
  expect(read('claude_error', 'Limit reached')).toBe('Limit reached');
  expect(read('claude_error')).toBe('Claude Code ended with an error.');
});

test('it is said in the language of the person', async () => {
  await applyLanguage('es');
  const said = explain(verbaly.t, { reason: 'stopped_by_person', detail: '' });
  expect(said).toContain('La detuviste');
});
